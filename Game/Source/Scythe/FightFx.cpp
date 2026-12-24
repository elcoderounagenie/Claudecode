#include "FightFx.h"
#include "Camera/CameraComponent.h"
#include "Camera/PlayerCameraManager.h"
#include "Components/AudioComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Containers/Ticker.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Sound/SoundAttenuation.h"
#include "Sound/SoundBase.h"
#include "UObject/ConstructorHelpers.h"

namespace
{
	constexpr float FloorZ = 3; // just above the floor, so flat effects do not flicker
	const FLinearColor Lava(6.f, 1.5f, 0.25f), Ash(0.16f, 0.13f, 0.11f), Sand(0.30f, 0.23f, 0.17f);

	/** Loads an imported asset; null when it is missing. */
	template <typename T>
	T* Find(const FString& Folder, const FString& Name)
	{
		T* Asset = LoadObject<T>(nullptr, *FString::Printf(TEXT("/Game/Characters/%s/%s.%s"), *Folder, *Name, *Name), nullptr, LOAD_NoWarn | LOAD_Quiet);
		// Stays loaded between uses, or the first blow after a pause would stutter.
		if (Asset && !GIsEditor && !Asset->IsRooted()) Asset->AddToRoot();
		return Asset;
	}

	struct FLook { const TCHAR* Texture; bool bSoft; bool bFrames; int32 Order; };
	const FLook Looks[] = // in the order of EFx
	{
		{ TEXT("Glow"), false, false, 3 }, { TEXT("Fire"), false, true, 2 }, { TEXT("Smoke"), true, true, 1 }, { TEXT("Dust"), true, true, 1 }, { TEXT("Spark"), false, false, 4 },
		{ TEXT("Ring"), false, false, 0 }, { TEXT("Slash"), false, false, 3 }, { TEXT("Crack"), true, false, -2 }, { TEXT("Warn"), false, false, -1 }, { TEXT("Moon"), false, false, 3 }, { TEXT("Flame"), false, true, 2 },
	};
	constexpr int32 Frames = 64, Columns = 8;

	float Rand(float Low, float High) { return FMath::FRandRange(Low, High); }
	FVector OnFloor(const FVector& At) { return FVector(At.X, At.Y, FloorZ); }

	TWeakObjectPtr<UCameraComponent> ShakenCamera;
	float ShakePower = 0, ShakeClock = 0;
	bool bShaking = false, bStopped = false;

	TArray<TWeakObjectPtr<AFxSprite>> Idle; // finished sprites, ready to be used again
}

// ---------------------------------------------------------------- sprites

AFxSprite::AFxSprite()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PostUpdateWork; // after the camera has moved
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	Mesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Mesh"));
	Mesh->SetupAttachment(RootComponent);
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Plane(TEXT("/Engine/BasicShapes/Plane.Plane"));
	Mesh->SetStaticMesh(Plane.Object);
	Mesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Mesh->SetCastShadow(false);
}

void AFxSprite::Start(const FFxSpec& InSpec)
{
	Spec = InSpec;
	Age = Angle = NextSpark = 0;
	Mirror = 1;
	SetActorTickEnabled(true);
	const FLook& Look = Looks[static_cast<int32>(Spec.Look)];
	UMaterialInterface* Base = Find<UMaterialInterface>(TEXT("Fx"), Look.bSoft ? TEXT("M_FxSoft") : TEXT("M_FxAdd"));
	UTexture2D* Texture = Find<UTexture2D>(TEXT("Fx"), FString(TEXT("T_Fx_")) + Look.Texture);
	if (!Base || !Texture)
	{
		Destroy();
		return;
	}
	if (!Material || Material->Parent != Base) Material = UMaterialInstanceDynamic::Create(Base, this);
	Material->SetScalarParameterValue(TEXT("Arc"), 0);
	Material->SetTextureParameterValue(TEXT("Tex"), Texture);
	Material->SetScalarParameterValue(TEXT("Soft"), Spec.bFaceCamera ? 35.f : 0.5f);
	Material->SetVectorParameterValue(TEXT("Cell"), FLinearColor(0, 0, Look.bFrames ? 1.f / Columns : 1.f, 0));
	Material->SetScalarParameterValue(TEXT("Fade"), 0);
	Mesh->SetMaterial(0, Material);
	Mesh->SetTranslucentSortPriority(Look.Order);
	if (Spec.Light > 0)
	{
		if (!Lamp)
		{
			Lamp = NewObject<UPointLightComponent>(this);
			Lamp->SetupAttachment(RootComponent);
			Lamp->SetCastShadows(false);
			Lamp->RegisterComponent();
		}
		Lamp->SetVisibility(true);
		Lamp->SetIntensity(0);
		Lamp->SetAttenuationRadius(FMath::Clamp(Spec.EndSize * 3, 500.f, 1600.f));
		const float Peak = FMath::Max(Spec.Color.GetMax(), 0.01f);
		Lamp->SetLightColor(Spec.Look == EFx::Fire || Spec.Look == EFx::Flame ? FLinearColor(1, 0.42f, 0.12f) : Spec.Color / Peak);
	}
	if (Look.bFrames && !Spec.bLoop) // the same clouds never look alike twice
	{
		Angle = Rand(-25, 25);
		Mirror = FMath::RandBool() ? 1 : -1;
	}
	SetActorHiddenInGame(true);
}

void AFxSprite::Rest()
{
	DetachFromActor(FDetachmentTransformRules::KeepWorldTransform);
	SetActorHiddenInGame(true);
	SetActorTickEnabled(false);
	if (Lamp) Lamp->SetVisibility(false);
	Idle.Add(this);
}

void AFxSprite::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (Spec.Delay > 0)
	{
		Spec.Delay -= DeltaSeconds;
		return;
	}
	SetActorHiddenInGame(false);
	Age += DeltaSeconds;
	if (!Material || (!Spec.bLoop && Age >= Spec.Life))
	{
		Rest();
		return;
	}
	const FLook& Look = Looks[static_cast<int32>(Spec.Look)];
	const float T = Spec.bLoop ? FMath::Frac(Age / Spec.Life) : Age / Spec.Life;

	if (!Spec.Velocity.IsZero() || Spec.Gravity != 0)
	{
		Spec.Velocity.Z -= Spec.Gravity * DeltaSeconds;
		Spec.Velocity *= FMath::Exp(-Spec.Drag * DeltaSeconds);
		FVector At = GetActorLocation() + Spec.Velocity * DeltaSeconds;
		if (Spec.Look == EFx::Spark && At.Z < FloorZ) // sparks skip over the stone
		{
			At.Z = FloorZ;
			Spec.Velocity = FVector(Spec.Velocity.X * 0.6f, Spec.Velocity.Y * 0.6f, FMath::Abs(Spec.Velocity.Z) * 0.35f);
		}
		SetActorLocation(At);
	}

	// Grows fast, then slower, like anything thrown out by a blow.
	const float Size = FMath::Lerp(Spec.StartSize, Spec.EndSize, Spec.bLoop ? 0.f : 1 - FMath::Square(1 - T)) / 100;
	if (Spec.SpinTime <= 0 || Age <= Spec.SpinTime) Angle += Spec.Spin * DeltaSeconds;
	else if (Age - DeltaSeconds < Spec.SpinTime) Angle += Spec.Spin * (Spec.SpinTime - (Age - DeltaSeconds));

	if (Spec.bFaceCamera)
	{
		const APlayerCameraManager* Camera = UGameplayStatics::GetPlayerCameraManager(this, 0);
		FVector ToCamera = Camera ? (Camera->GetCameraLocation() - GetActorLocation()).GetSafeNormal() : FVector::ForwardVector;
		if (Spec.bLoop) ToCamera = ToCamera.GetSafeNormal2D(); // flames stand upright
		if (Spec.Stretch > 1 && !Spec.Velocity.IsNearlyZero())
		{
			// Lies along its flight, longer the faster it is.
			const float Long = FMath::Clamp(Spec.Velocity.Size() / 600, 0.35f, 1.f) * Spec.Stretch;
			SetActorRotation(FRotationMatrix::MakeFromXZ(Spec.Velocity, ToCamera).ToQuat());
			SetActorScale3D(FVector(Size * Long, Size, 1));
		}
		else
		{
			const FVector Up = Camera && !Spec.bLoop ? Camera->GetCameraRotation().Quaternion().GetUpVector() : FVector::UpVector;
			SetActorRotation(FRotationMatrix::MakeFromZY(ToCamera, -Up).ToQuat() * FQuat(FVector::UpVector, FMath::DegreesToRadians(Angle)));
			SetActorScale3D(FVector(Size * Mirror, Size, 1));
		}
	}
	else
	{
		SetActorRelativeRotation(Spec.Rotation.Quaternion() * FQuat(FVector::UpVector, FMath::DegreesToRadians(Angle)));
		SetActorRelativeScale3D(FVector(Size, Size * (Spec.Look == EFx::Slash && Spec.Spin < 0 ? -1 : 1), 1));
	}

	if (Look.bFrames)
	{
		const int32 Frame = FMath::Clamp(FMath::FloorToInt(T * Frames), 0, Frames - 1);
		Material->SetVectorParameterValue(TEXT("Cell"), FLinearColor(static_cast<float>(Frame % Columns) / Columns, static_cast<float>(Frame / Columns) / Columns, 1.f / Columns, 0));
	}
	const float In = Spec.FadeIn > 0 ? FMath::Clamp(T / Spec.FadeIn, 0.f, 1.f) : 1;
	const float Cooling = FMath::Square(1 - T);
	float Fade = In * (Look.bFrames ? FMath::Clamp((1 - T) / 0.4f, 0.f, 1.f) : 1 - T * T);
	FLinearColor Color = Spec.Color;
	if (Spec.Look == EFx::Crack) // the glow dies first, the crack itself stays a little longer
	{
		Color *= Cooling;
		Fade = In * FMath::Clamp((1 - T) / 0.3f, 0.f, 1.f);
	}
	if (Spec.Look == EFx::Fire) Color *= FMath::Lerp(1.f, 0.1f, FMath::Pow(T, 0.8f)); // burns out into its smoke
	if (Spec.Look == EFx::Warn) Fade = In * (0.7f + 0.3f * FMath::Sin(Age * 18));
	float Shine = Cooling;
	if (Spec.bLoop)
	{
		Fade = 1;
		Shine = 0.85f + 0.10f * FMath::Sin(Age * 11) + 0.08f * FMath::Sin(Age * 23.7f);
		if (Age > NextSpark)
		{
			NextSpark = Age + Rand(0.5f, 1.4f);
			FightFx::Embers(GetWorld(), GetActorLocation(), 20, 1);
		}
	}
	if (Spec.Look == EFx::Slash) // the trail grows behind the blade, then dies away from its tail
	{
		const float Swept = FMath::DegreesToRadians(FMath::Abs(Angle)) / 4.6f;
		const float Dying = Spec.SpinTime > 0 && Spec.Life > Spec.SpinTime ? FMath::Clamp((Age - Spec.SpinTime) / (Spec.Life - Spec.SpinTime), 0.f, 1.f) : 0;
		Material->SetScalarParameterValue(TEXT("Arc"), 1);
		Material->SetScalarParameterValue(TEXT("Cut"), FMath::Lerp(FMath::Clamp(1 - Swept, 0.f, 1.f), 1.f, FMath::Pow(Dying, 1.4f)));
		Material->SetVectorParameterValue(TEXT("Rim"), Spec.Rim * (1 - 0.6f * Dying));
		Fade = In * (1 - Dying * Dying);
	}
	Material->SetVectorParameterValue(TEXT("Color"), Color);
	Material->SetScalarParameterValue(TEXT("Fade"), Fade);
	if (Lamp) Lamp->SetIntensity(Spec.Light * Shine);
}

AFxSprite* FightFx::Sprite(UWorld* World, const FFxSpec& Spec)
{
	if (!World) return nullptr;
	AFxSprite* Piece = nullptr;
	while (!Piece && !Idle.IsEmpty())
	{
		Piece = Idle.Pop(EAllowShrinking::No).Get();
		if (Piece && Piece->GetWorld() != World) Piece = nullptr; // left over from before a restart
	}
	if (Piece) Piece->SetActorTransform(FTransform(Spec.Location));
	else Piece = World->SpawnActor<AFxSprite>(Spec.Location, FRotator::ZeroRotator);
	if (Piece) Piece->Start(Spec);
	return IsValid(Piece) ? Piece : nullptr;
}

// ---------------------------------------------------------------- flying rock

AFxChunk::AFxChunk()
{
	PrimaryActorTick.bCanEverTick = true;
	Mesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Mesh"));
	RootComponent = Mesh;
	Mesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
}

void AFxChunk::Start(const FVector& InVelocity, float InSize, float InLife)
{
	Velocity = InVelocity;
	Size = InSize / 100;
	Life = InLife;
	Turn = FRotator(Rand(-400, 400), Rand(-400, 400), Rand(-400, 400));
	Mesh->SetStaticMesh(FightFx::Prop(TEXT("SM_Rock")));
	SetActorScale3D(FVector(Size * Rand(0.7f, 1.2f), Size, Size * Rand(0.6f, 1.f)));
}

void AFxChunk::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	Age += DeltaSeconds;
	if (Age >= Life)
	{
		Destroy();
		return;
	}
	Velocity.Z -= 1400 * DeltaSeconds;
	FVector At = GetActorLocation() + Velocity * DeltaSeconds;
	const float Rest = Size * 30;
	if (At.Z < Rest)
	{
		At.Z = Rest;
		Velocity = FVector(Velocity.X * 0.45f, Velocity.Y * 0.45f, Velocity.Z < -150 ? -Velocity.Z * 0.3f : 0);
		Turn *= 0.4f;
	}
	SetActorLocation(At);
	AddActorLocalRotation(Turn * DeltaSeconds);
	const float Left = (Life - Age) / 0.4f;
	if (Left < 1) SetActorScale3D(FVector(Size * Left));
}

// ---------------------------------------------------------------- effects

void FightFx::Slash(const AActor* Lyra, float FromYaw, float ToYaw, float Delay, float Active, float Radius, const FLinearColor& Color, bool bOverhead)
{
	if (!Lyra || Active <= 0) return;
	const FRotator Base = bOverhead ? FRotationMatrix::MakeFromXY(FVector::ForwardVector, -FVector::UpVector).Rotator() : FRotator(4, 0, -7);
	// The sweep with its white-hot rim, and two fainter, slower ones at a slight tilt that give it depth.
	const struct { float Size, Glow, Late, Life, Tilt; } Layers[] = { { 1.f, 1.f, 0, 0.26f, 0 }, { 1.07f, 0.35f, 0.03f, 0.40f, 5 }, { 0.84f, 0.28f, 0.05f, 0.34f, -6 } };
	for (const auto& Layer : Layers)
	{
		FFxSpec Spec;
		Spec.Look = EFx::Slash;
		Spec.Color = Color * Layer.Glow;
		Spec.Rim = (Color * 0.8f + FLinearColor(2.4f, 2.f, 1.3f)) * Layer.Glow;
		Spec.Location = Lyra->GetActorLocation() + FVector(0, 0, 20);
		Spec.StartSize = Radius * 2 * Layer.Size;
		Spec.EndSize = Spec.StartSize * 1.06f;
		Spec.Delay = Delay + Layer.Late;
		Spec.Life = Active + Layer.Life;
		Spec.FadeIn = 0;
		Spec.Spin = (ToYaw - FromYaw) / Active;
		Spec.SpinTime = Active;
		Spec.Rotation = (Base.Quaternion() * FRotator(Layer.Tilt, 0, Layer.Tilt * 0.6f).Quaternion() * FQuat(FVector::UpVector, FMath::DegreesToRadians(FromYaw))).Rotator();
		Spec.bFaceCamera = false;
		if (Layer.Late == 0) Spec.Light = 7000;
		if (AFxSprite* Piece = Sprite(Lyra->GetWorld(), Spec))
		{
			Piece->AttachToActor(const_cast<AActor*>(Lyra), FAttachmentTransformRules::KeepWorldTransform);
		}
	}
	// Sparks thrown off the tip along its path.
	const FQuat Plane = Lyra->GetActorQuat() * Base.Quaternion();
	for (int32 i = 0; i < 10; ++i)
	{
		const float At = (i + Rand(0, 1)) / 10;
		const FVector Out = Plane.RotateVector(FRotator(0, FMath::Lerp(FromYaw, ToYaw, At), 0).Vector());
		const FVector Along = Plane.RotateVector(FRotator(0, FMath::Lerp(FromYaw, ToYaw, At) + (ToYaw > FromYaw ? 90 : -90), 0).Vector());
		FFxSpec Spark;
		Spark.Look = EFx::Spark;
		Spark.Location = Lyra->GetActorLocation() + FVector(0, 0, 20) + Out * Radius * Rand(0.75f, 0.95f);
		Spark.Velocity = Along * Rand(250, 800) + Out * Rand(50, 300) + FVector(0, 0, Rand(0, 160));
		Spark.Gravity = 500;
		Spark.Drag = 2.5f;
		Spark.Color = Color * 1.2f;
		Spark.StartSize = Rand(9, 18);
		Spark.EndSize = 3;
		Spark.Stretch = 4;
		Spark.Delay = Delay + Active * At;
		Spark.Life = Rand(0.25f, 0.55f);
		Spark.FadeIn = 0;
		Sprite(Lyra->GetWorld(), Spark);
	}
}

void FightFx::Impact(UWorld* World, const FVector& At, const FVector& Direction, const FLinearColor& Color, float Size)
{
	FFxSpec Flash;
	Flash.Location = At;
	Flash.Color = Color * 1.5f;
	Flash.StartSize = 60 * Size;
	Flash.EndSize = 190 * Size;
	Flash.Life = 0.14f;
	Flash.FadeIn = 0;
	Flash.Light = 6000 * Size;
	Sprite(World, Flash);
	Flash.Look = EFx::Ring;
	Flash.Color = Color * 0.6f;
	Flash.StartSize = 30 * Size;
	Flash.EndSize = 230 * Size;
	Flash.Life = 0.2f;
	Flash.Light = 0;
	Sprite(World, Flash);

	const FVector Out = Direction.GetSafeNormal();
	const int32 Count = FMath::Clamp(FMath::RoundToInt(11 * Size), 5, 18);
	for (int32 i = 0; i < Count; ++i)
	{
		FFxSpec Spark;
		Spark.Look = EFx::Spark;
		Spark.Location = At;
		Spark.Velocity = FMath::VRandCone(Out, 0.95f) * Rand(350, 1300) * FMath::Sqrt(Size) + FVector(0, 0, 150);
		Spark.Gravity = 1300;
		Spark.Drag = 1.6f;
		Spark.Color = FMath::Lerp(Color, FLinearColor(5, 3, 1.4f), Rand(0, 0.7f)) * 2;
		Spark.StartSize = Rand(10, 20) * FMath::Sqrt(Size);
		Spark.EndSize = 3;
		Spark.Stretch = 6;
		Spark.Life = Rand(0.25f, 0.65f);
		Spark.FadeIn = 0;
		Sprite(World, Spark);
	}
	FFxSpec Dusty;
	Dusty.Look = EFx::Dust;
	Dusty.Location = At;
	Dusty.Velocity = Out * 90;
	Dusty.Color = Sand;
	Dusty.StartSize = 90 * Size;
	Dusty.EndSize = 210 * Size;
	Dusty.Life = 0.7f;
	Sprite(World, Dusty);
}

void FightFx::Explosion(UWorld* World, const FVector& At, float Size)
{
	FFxSpec Flash;
	Flash.Location = At + FVector(0, 0, 60 * Size);
	Flash.Color = FLinearColor(7, 3.4f, 1.1f);
	Flash.StartSize = 260 * Size;
	Flash.EndSize = 620 * Size;
	Flash.Life = 0.16f;
	Flash.FadeIn = 0;
	Sprite(World, Flash);

	for (int32 i = 0; i < 3; ++i) // smoke that outlives the fire
	{
		FFxSpec Smoke;
		Smoke.Look = EFx::Smoke;
		Smoke.Location = At + FVector(Rand(-60, 60), Rand(-60, 60), 70 + i * 45) * Size;
		Smoke.Velocity = FVector(Rand(-40, 40), Rand(-40, 40), 70 + i * 40);
		Smoke.Color = Ash;
		Smoke.StartSize = 330 * Size;
		Smoke.EndSize = (560 + i * 70) * Size;
		Smoke.Delay = 0.03f * i;
		Smoke.Life = Rand(1.5f, 2.3f);
		Sprite(World, Smoke);
	}
	for (int32 i = 0; i < 3; ++i)
	{
		FFxSpec Fire;
		Fire.Look = EFx::Fire;
		Fire.Location = At + (i ? FVector(Rand(-90, 90), Rand(-90, 90), Rand(40, 150)) : FVector(0, 0, 80)) * Size;
		Fire.Velocity = FVector(0, 0, 90);
		Fire.Color = FLinearColor(5, 4.4f, 4);
		Fire.StartSize = (i ? 260 : 400) * Size;
		Fire.EndSize = (i ? 380 : 560) * Size;
		Fire.Delay = i * 0.05f;
		Fire.Life = Rand(0.75f, 1.f);
		Fire.FadeIn = 0.02f;
		Fire.Light = i ? 0 : 30000 * Size;
		Sprite(World, Fire);
	}
	Embers(World, At + FVector(0, 0, 60), 80 * Size, FMath::RoundToInt(9 * Size));
	Debris(World, At, FMath::RoundToInt(6 * Size), 26 * Size, 620);
	Wave(World, At, 330 * Size, 0.35f, FLinearColor(2.4f, 1.1f, 0.4f));
}

void FightFx::Dust(UWorld* World, const FVector& Center, float Radius)
{
	const int32 Count = FMath::Clamp(FMath::RoundToInt(Radius / 38), 5, 12);
	for (int32 i = 0; i < Count; ++i)
	{
		const FVector Out = FRotator(0, i * 360.f / Count + Rand(-10, 10), 0).Vector();
		FFxSpec Spec;
		Spec.Look = EFx::Dust;
		Spec.Location = OnFloor(Center) + Out * Radius * 0.35f + FVector(0, 0, Radius * 0.16f);
		Spec.Velocity = Out * Radius * 1.7f;
		Spec.Drag = 2.6f;
		Spec.Gravity = -30;
		Spec.Color = Sand * Rand(0.8f, 1.1f);
		Spec.StartSize = Radius * 0.55f;
		Spec.EndSize = Radius * 1.05f;
		Spec.Life = Rand(1.1f, 1.7f);
		Sprite(World, Spec);
	}
	Debris(World, Center, FMath::RoundToInt(Radius / 60), Radius * 0.06f, 520);
}

void FightFx::Puff(UWorld* World, const FVector& At, float Size)
{
	for (int32 i = 0; i < 2; ++i)
	{
		FFxSpec Spec;
		Spec.Look = EFx::Dust;
		Spec.Location = At + FVector(Rand(-0.2f, 0.2f), Rand(-0.2f, 0.2f), 0.18f) * Size;
		Spec.Velocity = FVector(Rand(-0.5f, 0.5f), Rand(-0.5f, 0.5f), 0.25f) * Size;
		Spec.Color = Sand * 0.9f;
		Spec.StartSize = Size * 0.6f;
		Spec.EndSize = Size * 1.4f;
		Spec.Life = Rand(0.5f, 0.8f);
		Sprite(World, Spec);
	}
}

void FightFx::Embers(UWorld* World, const FVector& At, float Spread, int32 Count)
{
	for (int32 i = 0; i < Count; ++i)
	{
		FFxSpec Spec;
		Spec.Look = i % 3 ? EFx::Spark : EFx::Glow;
		Spec.Location = At + FMath::VRand() * Rand(0, Spread);
		Spec.Velocity = FVector(Rand(-1, 1), Rand(-1, 1), Rand(0.6f, 2)) * (60 + Spread);
		Spec.Drag = 0.9f;
		Spec.Gravity = -40; // hot air carries them up
		Spec.Color = Lava * Rand(0.8f, 1.6f);
		Spec.StartSize = Rand(7, 14);
		Spec.EndSize = 2;
		Spec.Stretch = i % 3 ? 3 : 1;
		Spec.Life = Rand(0.8f, 1.9f);
		Sprite(World, Spec);
	}
}

void FightFx::Debris(UWorld* World, const FVector& At, int32 Count, float Size, float Speed)
{
	if (!World || !Prop(TEXT("SM_Rock"))) return;
	for (int32 i = 0; i < Count; ++i)
	{
		const FVector Out = FRotator(Rand(35, 75), Rand(0, 360), 0).Vector();
		if (AFxChunk* Chunk = World->SpawnActor<AFxChunk>(At + Out * Size + FVector(0, 0, 15), FRotator(Rand(0, 360), Rand(0, 360), 0)))
		{
			Chunk->Start(Out * Speed * Rand(0.6f, 1.3f), Size * Rand(0.4f, 1.3f), Rand(1.1f, 2.f));
		}
	}
}

void FightFx::Cracks(UWorld* World, const FVector& At, float Radius, float Life)
{
	FFxSpec Spec;
	Spec.Look = EFx::Crack;
	Spec.Location = OnFloor(At);
	Spec.bFaceCamera = false;
	Spec.Rotation = FRotator(0, Rand(0, 360), 0);
	Spec.Color = FLinearColor(9, 5, 3.5f);
	Spec.StartSize = Radius * 1.7f;
	Spec.EndSize = Radius * 2;
	Spec.Life = Life;
	Spec.FadeIn = 0.02f;
	Spec.Light = 7000;
	Sprite(World, Spec);
}

void FightFx::Wave(UWorld* World, const FVector& At, float Radius, float Time, const FLinearColor& Color)
{
	FFxSpec Spec;
	Spec.Look = EFx::Ring;
	Spec.Location = OnFloor(At) + FVector(0, 0, 4);
	Spec.bFaceCamera = false;
	Spec.Rotation = FRotator(0, Rand(0, 360), 0);
	Spec.Color = Color;
	Spec.StartSize = Radius * 0.15f;
	Spec.EndSize = Radius * 2.1f;
	Spec.Life = Time;
	Spec.FadeIn = 0;
	Sprite(World, Spec);
}

void FightFx::Warn(UWorld* World, const FVector& At, float Radius, float Time)
{
	FFxSpec Rim;
	Rim.Look = EFx::Warn;
	Rim.Location = OnFloor(At);
	Rim.bFaceCamera = false;
	Rim.Spin = 25;
	Rim.Color = FLinearColor(2.6f, 0.42f, 0.08f);
	Rim.StartSize = Rim.EndSize = Radius * 2.1f; // the rim is drawn just inside the picture
	Rim.Life = Time;
	Sprite(World, Rim);
	FFxSpec Fill = Rim; // reaches the rim when the blow lands
	Fill.Look = EFx::Ring;
	Fill.Color = FLinearColor(1.5f, 0.2f, 0.03f);
	Fill.StartSize = Radius * 0.1f;
	Fill.EndSize = Radius * 2.2f;
	Fill.FadeIn = 0.3f;
	Sprite(World, Fill);
}

// ---------------------------------------------------------------- weight

void FightFx::Shake(UWorld* World, const FVector& At, float Strength)
{
	const APawn* Player = World ? UGameplayStatics::GetPlayerPawn(World, 0) : nullptr;
	UCameraComponent* Camera = Player ? Player->FindComponentByClass<UCameraComponent>() : nullptr;
	if (!Camera) return;
	const float Near = FMath::Clamp(1.2f - FVector::Dist(Player->GetActorLocation(), At) / 2200, 0.15f, 1.f);
	ShakenCamera = Camera;
	ShakePower = FMath::Clamp(FMath::Max(ShakePower, Strength * Near), 0.f, 1.5f);
	if (bShaking) return;
	bShaking = true;
	FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([](float DeltaSeconds)
	{
		UCameraComponent* Shaken = ShakenCamera.Get();
		ShakeClock += DeltaSeconds;
		ShakePower = Shaken ? ShakePower - DeltaSeconds * 2.2f : 0;
		bShaking = ShakePower > 0;
		if (!Shaken) return false;
		const float Power = bShaking ? ShakePower * ShakePower : 0;
		auto Wobble = [](float Seed) { return FMath::PerlinNoise1D(ShakeClock * 17 + Seed); };
		Shaken->SetRelativeLocationAndRotation(FVector(0, Wobble(3), Wobble(40)) * 24 * Power, FRotator(Wobble(77) * 2, Wobble(120) * 2, Wobble(160) * 3.5f) * Power);
		return bShaking;
	}));
}

void FightFx::HitStop(UWorld* World, float Seconds)
{
	if (!World || bStopped) return;
	const float Before = UGameplayStatics::GetGlobalTimeDilation(World);
	bStopped = true;
	UGameplayStatics::SetGlobalTimeDilation(World, Before * 0.05f);
	// The core ticker runs on real time, which the slowed game clock does not affect.
	FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([Held = TWeakObjectPtr<UWorld>(World), Before](float)
	{
		bStopped = false;
		if (Held.IsValid()) UGameplayStatics::SetGlobalTimeDilation(Held.Get(), Before);
		return false;
	}), Seconds);
}

UStaticMesh* FightFx::Prop(const TCHAR* Name)
{
	return Find<UStaticMesh>(TEXT("Props"), Name);
}

// ---------------------------------------------------------------- sound

static USoundBase* PickSound(const TCHAR* Name)
{
	USoundBase* Found[3];
	int32 Count = 0;
	if (USoundBase* First = Find<USoundBase>(TEXT("Audio"), Name)) Found[Count++] = First;
	for (int32 i = 2; i <= 3 && Count > 0; ++i)
	{
		if (USoundBase* More = Find<USoundBase>(TEXT("Audio"), FString::Printf(TEXT("%s_%d"), Name, i))) Found[Count++] = More;
	}
	return Count ? Found[FMath::RandHelper(Count)] : nullptr;
}

void FightFx::Sound(const UObject* Context, const TCHAR* Name, float Volume)
{
	if (USoundBase* Asset = PickSound(Name)) UGameplayStatics::PlaySound2D(Context, Asset, Volume, Rand(0.95f, 1.05f));
}

void FightFx::SoundAt(const UObject* Context, const TCHAR* Name, const FVector& At, float Volume)
{
	static USoundAttenuation* Falloff = nullptr;
	if (!Falloff)
	{
		Falloff = NewObject<USoundAttenuation>();
		Falloff->AddToRoot();
		Falloff->Attenuation.AttenuationShapeExtents = FVector(700);
		Falloff->Attenuation.FalloffDistance = 4000;
	}
	if (USoundBase* Asset = PickSound(Name)) UGameplayStatics::PlaySoundAtLocation(Context, Asset, At, FRotator::ZeroRotator, Volume, Rand(0.95f, 1.05f), 0, Falloff);
}

UAudioComponent* FightFx::Music(const UObject* Context)
{
	USoundBase* Asset = Find<USoundBase>(TEXT("Audio"), TEXT("S_Music"));
	return Asset ? UGameplayStatics::SpawnSound2D(Context, Asset, 0.4f) : nullptr;
}
