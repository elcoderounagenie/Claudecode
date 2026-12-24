#include "ScytheCharacter.h"
#include "LyraCombatComponent.h"
#include "FightFx.h"
#include "ScytheGameMode.h"
#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/InputComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "UObject/ConstructorHelpers.h"

namespace
{
	// Clips for the attacks of the LyraCombat plugin, and the clip second at which each swing begins (art/build_models.py).
	const TCHAR* const AttackClips[] = { TEXT("Attack1"), TEXT("Attack2"), TEXT("Attack3"), TEXT("Heavy"), TEXT("Crescent"), TEXT("Harvest") };
	constexpr float ClipWindup[] = { 7 / 30.f, 7 / 30.f, 8 / 30.f, 22 / 30.f, 9 / 30.f, 12 / 30.f };

	constexpr double LyraMaxRadius = CourtyardRadius - 85;  // for her centre: just inside the outer wall
	constexpr double LyraCeiling = 530;  // for her centre: too low to land on Stone Maw
	constexpr float LyraHalfHeight = 90.f;
	constexpr float LyraTrailReach = 1.3f;    // the light of a swing goes beyond the blade

	// Blows burn gold, her own magic (dash, jumps) is teal.
	const FLinearColor BladeGold(2.8f, 1.25f, 0.16f), BladePale(3.f, 2.2f, 1.1f), LyraTeal(0.1f, 2.f, 1.8f), LyraSilver(1.8f, 2.2f, 2.3f);

	FFxSpec LyraSprite(EFx Look, const FVector& At, float StartSize, float EndSize, float Life, const FLinearColor& Color)
	{
		FFxSpec Spec;
		Spec.Look = Look;
		Spec.Location = At;
		Spec.StartSize = StartSize;
		Spec.EndSize = EndSize;
		Spec.Life = Life;
		Spec.Color = Color;
		return Spec;
	}
}

AScytheCharacter::AScytheCharacter()
{
	PrimaryActorTick.bCanEverTick = true;
	GetCapsuleComponent()->InitCapsuleSize(35.f, LyraHalfHeight);
	bUseControllerRotationYaw = true; // she always faces where the camera looks
	GetCharacterMovement()->MaxWalkSpeed = 600.f;

	Arm = CreateDefaultSubobject<USpringArmComponent>(TEXT("CameraArm"));
	Arm->SetupAttachment(RootComponent);
	Arm->TargetArmLength = Zoom;
	Arm->SocketOffset = FVector(0, 60, 70); // above the right shoulder
	Arm->bUsePawnControlRotation = true;

	UCameraComponent* Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
	Camera->SetupAttachment(Arm, USpringArmComponent::SocketName);

	Combat = CreateDefaultSubobject<ULyraCombatComponent>(TEXT("Combat"));

	GetMesh()->SetRelativeLocation(FVector(0, 0, -90)); // the model faces +X with its feet at 0
	GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);

	// Placeholder shapes, hidden as soon as the Blender model has been imported.
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Sphere(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	auto AddPart = [this](const TCHAR* Name, UStaticMesh* Mesh, const FVector& Location, const FVector& Scale)
	{
		UStaticMeshComponent* Part = CreateDefaultSubobject<UStaticMeshComponent>(Name);
		Part->SetupAttachment(RootComponent);
		Part->SetStaticMesh(Mesh);
		Part->SetRelativeLocation(Location);
		Part->SetRelativeScale3D(Scale);
		Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Placeholder.Add(Part);
	};
	AddPart(TEXT("Body"), Cylinder.Object, FVector(0, 0, -20), FVector(0.5f, 0.5f, 1.4f));
	AddPart(TEXT("Head"), Sphere.Object, FVector(0, 0, 68), FVector(0.4f));
}

void AScytheCharacter::BeginPlay()
{
	Super::BeginPlay();
	Combat->OnAttackStarted.AddUObject(this, &AScytheCharacter::PlayAttack);
	Combat->OnDodgeStarted.AddUObject(this, &AScytheCharacter::PlayDodge);
	Combat->OnSwing.AddUObject(this, &AScytheCharacter::SwingFx);
	Combat->OnStrike.AddUObject(this, &AScytheCharacter::StrikeFx);
	Combat->OnSkillReady.AddUObject(this, &AScytheCharacter::SkillReadyFx);
	Combat->OnWaveLaunched.AddUObject(this, &AScytheCharacter::WaveFx);
	Combat->OnWaveEnded.AddUObject(this, &AScytheCharacter::WaveEndFx);
	OnCharacterMovementUpdated.AddDynamic(this, &AScytheCharacter::KeepInside);
	BodyYaw = GetActorRotation().Yaw;

	const bool bLoaded = Anims.Load(GetMesh(), TEXT("Lyra"), { TEXT("Idle"), TEXT("Run"), TEXT("CombatIdle"), TEXT("CombatRun"),
		TEXT("Attack1"), TEXT("Attack2"), TEXT("Attack3"), TEXT("Heavy"), TEXT("Dodge"),
		TEXT("Crescent"), TEXT("Harvest"), TEXT("Jump"), TEXT("Fall"), TEXT("Land"), TEXT("DoubleJump"),
		TEXT("Hurt"), TEXT("Death"), TEXT("Victory") });
	for (UStaticMeshComponent* Part : Placeholder)
	{
		Part->SetVisibility(!bLoaded);
	}
	Combat->SetScytheVisible(!bLoaded); // the model holds its own scythe
}

void AScytheCharacter::SetupPlayerInputComponent(UInputComponent* Input)
{
	Super::SetupPlayerInputComponent(Input);
	Input->BindAxisKey(EKeys::MouseX, this, &AScytheCharacter::Turn);
	Input->BindAxisKey(EKeys::MouseY, this, &AScytheCharacter::LookUp);
	Input->BindKey(EKeys::MouseScrollUp, IE_Pressed, this, &AScytheCharacter::ZoomIn);
	Input->BindKey(EKeys::MouseScrollDown, IE_Pressed, this, &AScytheCharacter::ZoomOut);
}

float AScytheCharacter::GetHealth() const
{
	return Combat->Health;
}

FVector AScytheCharacter::MoveInput() const
{
	const APlayerController* PC = Cast<APlayerController>(Controller);
	if (!PC || GetHealth() <= 0.f) return FVector::ZeroVector;

	auto Key = [PC](const FKey& K) { return PC->IsInputKeyDown(K) ? 1.f : 0.f; };
	const FVector Local(Key(EKeys::W) - Key(EKeys::S), Key(EKeys::D) - Key(EKeys::A), 0);
	return FRotator(0, PC->GetControlRotation().Yaw, 0).RotateVector(Local).GetSafeNormal();
}

void AScytheCharacter::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	const FVector Move = MoveInput();
	Combat->SetMoveInput(Move);
	if (!Combat->IsRooted()) AddMovementInput(Move);
	Animate(Move, DeltaSeconds);
	TickTrails(Move, DeltaSeconds);
	Arm->TargetArmLength = FMath::FInterpTo(Arm->TargetArmLength, Zoom, DeltaSeconds, 10.f);
}

// The mouse wheel: each notch is a share of the distance, so it feels the same near and far.
void AScytheCharacter::ZoomIn() { Zoom = FMath::Max(Zoom / 1.15f, 170.f); }
void AScytheCharacter::ZoomOut() { Zoom = FMath::Min(Zoom * 1.15f, 900.f); }

void AScytheCharacter::KeepInside(float DeltaSeconds, FVector OldLocation, FVector OldVelocity)
{
	const FVector At = GetActorLocation();
	FVector& Velocity = GetCharacterMovement()->Velocity;
	if (At.Z > LyraCeiling && Velocity.Z > 0) Velocity.Z = 0;
	if (At.SizeSquared2D() <= FMath::Square(LyraMaxRadius)) return;

	const FVector Out = At.GetSafeNormal2D();
	SetActorLocation(FVector(Out.X * LyraMaxRadius, Out.Y * LyraMaxRadius, At.Z));
	const double Outwards = FVector::DotProduct(Velocity, Out);
	if (Outwards > 0) Velocity -= Out * Outwards;
}

FVector AScytheCharacter::Feet() const
{
	return GetActorLocation() - FVector(0, 0, LyraHalfHeight);
}

void AScytheCharacter::OnJumped_Implementation()
{
	Super::OnJumped_Implementation();
	const bool bSecond = JumpCurrentCount > 1;
	bVictorious = false;
	HurtEnds = LandEnds = 0;

	if (bSecond)
	{
		// The second jump may change direction at once.
		const FVector Move = MoveInput();
		UCharacterMovementComponent* Movement = GetCharacterMovement();
		if (!Move.IsNearlyZero()) Movement->Velocity = FVector(Move.X * Movement->MaxWalkSpeed, Move.Y * Movement->MaxWalkSpeed, Movement->Velocity.Z);

		// A glowing ring that she kicks off from.
		FFxSpec Ring = LyraSprite(EFx::Ring, Feet(), 50, 260, 0.4f, LyraTeal * 1.4f);
		Ring.bFaceCamera = false;
		Ring.FadeIn = 0;
		Ring.Spin = 120;
		Ring.Light = 3000;
		FightFx::Sprite(GetWorld(), Ring);
		Ring.EndSize = 150;
		Ring.Life = 0.25f;
		Ring.Color = LyraSilver;
		Ring.Light = 0;
		FightFx::Sprite(GetWorld(), Ring);
		Sparks(Feet(), FVector::DownVector, 1.2f, 10, 420, LyraTeal);
	}
	else
	{
		FightFx::Puff(GetWorld(), Feet(), 110);
	}
	FightFx::Sound(this, bSecond ? TEXT("S_DoubleJump") : TEXT("S_Jump"), 0.8f);
	if (!Combat->IsAttacking()) AirEnds = GetWorld()->GetTimeSeconds() + PlayOnce(bSecond ? TEXT("DoubleJump") : TEXT("Jump"));
}

void AScytheCharacter::Landed(const FHitResult& Hit)
{
	const float Fall = -GetCharacterMovement()->Velocity.Z;
	Super::Landed(Hit);
	AirEnds = 0;
	// The last blow of Harvest Moon has its own landing.
	if (Fall < 500 || Combat->GetAttackIndex() == ULyraCombatComponent::HarvestIndex) return;

	const float Weight = FMath::Clamp(Fall / 1300, 0.5f, 1.2f);
	FightFx::Puff(GetWorld(), Feet() + GetActorRightVector() * 25, 120 * Weight);
	FightFx::Puff(GetWorld(), Feet() - GetActorRightVector() * 25, 120 * Weight);
	FightFx::Shake(GetWorld(), Feet(), 0.22f * Weight);
	FightFx::Sound(this, TEXT("S_Land"), 0.7f * Weight);
	if (GetHealth() > 0 && !bVictorious && !Combat->IsAttacking() && !Combat->IsDodging() && MoveInput().IsNearlyZero())
	{
		LandEnds = GetWorld()->GetTimeSeconds() + PlayOnce(TEXT("Land"));
	}
}

float AScytheCharacter::PlayOnce(const TCHAR* Clip)
{
	const float Length = Anims.Play(Clip, false);
	GetMesh()->SetPlayRate(1.f);
	return Length;
}

void AScytheCharacter::PlayAttack(int32 Index)
{
	HurtEnds = AirEnds = LandEnds = 0;
	if (Index == ULyraCombatComponent::HarvestIndex)
	{
		FightFx::Sound(this, TEXT("S_Harvest"));
		const FLyraAttack& Attack = ULyraCombatComponent::GetAttack(Index);
		const FVector Floor(GetActorLocation().X, GetActorLocation().Y, 6);

		// The moon rises in front of her, a second one lies on the floor and shows how far she reaches.
		FFxSpec Moon = LyraSprite(EFx::Moon, GetActorLocation() + GetActorForwardVector() * 260 + FVector(0, 0, 170), 240, 430, 1.6f, BladeGold * 0.45f);
		Moon.FadeIn = 0.2f;
		Moon.Velocity = FVector(0, 0, 45);
		Moon.Light = 9000;
		FightFx::Sprite(GetWorld(), Moon);
		Moon = LyraSprite(EFx::Moon, Floor, Attack.Range, Attack.Range * 2, 1.5f, BladeGold * 0.5f);
		Moon.bFaceCamera = false;
		Moon.Spin = -200;
		FightFx::Sprite(GetWorld(), Moon);
		FightFx::Puff(GetWorld(), Feet(), 160);
	}
	Anims.Play(AttackClips[Index], false);
	GetMesh()->SetPlayRate(ClipWindup[Index] / ULyraCombatComponent::GetWindup(Index)); // the clip swings when the hit does
}

void AScytheCharacter::PlayDodge()
{
	HurtEnds = AirEnds = LandEnds = 0;
	GetMesh()->SetPlayRate(FMath::Max(Anims.Play(TEXT("Dodge"), false), 0.1f) / Combat->DodgeDuration);

	TrailTime = 0;
	FightFx::Sound(this, TEXT("S_Dash"));
	if (!GetCharacterMovement()->IsFalling()) FightFx::Puff(GetWorld(), Feet(), 170);
	FFxSpec Flash = LyraSprite(EFx::Glow, GetActorLocation(), 220, 60, 0.18f, LyraTeal);
	Flash.FadeIn = 0;
	Flash.Light = 3500;
	FightFx::Sprite(GetWorld(), Flash);
	Sparks(GetActorLocation(), -Combat->GetDodgeDirection(), 0.4f, 8, 700, LyraTeal);
}

void AScytheCharacter::Sparks(const FVector& At, const FVector& Direction, float Spread, int32 Count, float Speed, const FLinearColor& Color)
{
	for (int32 i = 0; i < Count; ++i)
	{
		FFxSpec Spark = LyraSprite(EFx::Spark, At, FMath::FRandRange(9.f, 18.f), 3, FMath::FRandRange(0.25f, 0.55f), (i % 3 ? Color : LyraSilver) * 1.7f);
		Spark.Velocity = FMath::VRandCone(Direction, Spread) * Speed * FMath::FRandRange(0.4f, 1.2f);
		Spark.Gravity = 900;
		Spark.Drag = 1.5f;
		Spark.Stretch = 6;
		Spark.FadeIn = 0;
		FightFx::Sprite(GetWorld(), Spark);
	}
}

void AScytheCharacter::SwingFx(int32 Index)
{
	const FLyraAttack& Attack = ULyraCombatComponent::GetAttack(Index);
	const float Reach = Attack.Range * LyraTrailReach;
	if (Index == ULyraCombatComponent::HeavyIndex)
	{
		FightFx::Sound(this, TEXT("S_SwingHeavy"));
		// The table describes a level sweep; the chop goes from behind her head down to the floor.
		FightFx::Slash(this, -110, 50, 0, Attack.Active, Reach, BladeGold, true);
	}
	else if (Index == ULyraCombatComponent::HarvestIndex)
	{
		FightFx::Slash(this, Attack.FromYaw, Attack.FromYaw - 360, 0, Attack.Active / Attack.Hits, Attack.Range * 0.9f, BladeGold);
	}
	else
	{
		if (Index < ULyraCombatComponent::HeavyIndex) FightFx::Sound(this, TEXT("S_Swing"));
		FightFx::Slash(this, Attack.FromYaw, Attack.ToYaw, 0, Attack.Active, Reach, BladeGold);
		// Her front foot lands with the blow.
		if (!GetCharacterMovement()->IsFalling()) FightFx::Puff(GetWorld(), Feet() + GetActorForwardVector() * 50, 80);
	}
}

void AScytheCharacter::StrikeFx(int32 Index, int32 Hit, bool bLanded)
{
	const FLyraAttack& Attack = ULyraCombatComponent::GetAttack(Index);
	const FVector Here = GetActorLocation();
	if (Index == ULyraCombatComponent::HarvestIndex)
	{
		if (Hit + 1 < Attack.Hits)
		{
			// The next turn, wider and from another side each time; after the last one she falls.
			const float From = Attack.FromYaw + 120 * (Hit + 1);
			if (Hit + 2 < Attack.Hits) FightFx::Slash(this, From, From - 360, 0, Attack.Active / Attack.Hits, Attack.Range * (1.f + 0.1f * Hit), Hit % 2 ? BladeGold : BladePale * 0.8f);
			FightFx::Wave(GetWorld(), Here, Attack.Range, 0.35f, BladeGold * 0.5f);
			if (bLanded)
			{
				FightFx::HitStop(GetWorld(), 0.04f);
				FightFx::Shake(GetWorld(), Here, 0.3f);
			}
			return;
		}
		const FVector Floor(Here.X, Here.Y, 5);
		FightFx::Cracks(GetWorld(), Floor, 260);
		FightFx::Dust(GetWorld(), Floor, Attack.Range);
		FightFx::Wave(GetWorld(), Floor, Attack.Range * 1.2f, 0.5f, BladeGold);
		FightFx::Wave(GetWorld(), Floor, Attack.Range * 0.8f, 0.35f, BladePale * 0.7f);
		FFxSpec Flash = LyraSprite(EFx::Glow, Floor + FVector(0, 0, 60), 250, 620, 0.3f, BladeGold);
		Flash.FadeIn = 0;
		Flash.Light = 20000;
		FightFx::Sprite(GetWorld(), Flash);
		Sparks(Floor + FVector(0, 0, 20), FVector::UpVector, 1.1f, 16, 1100, BladeGold);
		FightFx::Sound(this, TEXT("S_Land"));
		FightFx::Shake(GetWorld(), Here, 1.f);
		if (bLanded) FightFx::HitStop(GetWorld(), 0.1f);
		return;
	}
	if (Index == ULyraCombatComponent::HeavyIndex)
	{
		if (Feet().Z < 60) // not when she chops in the air
		{
			const FVector Floor = Feet() + GetActorForwardVector() * 170;
			FightFx::Cracks(GetWorld(), Floor, 150, 2.5f);
			FightFx::Puff(GetWorld(), Floor, 190);
			FightFx::Debris(GetWorld(), Floor, 5, 14, 420);
			Sparks(Floor + FVector(0, 0, 10), FVector::UpVector, 0.9f, 10, 800, BladeGold);
			FightFx::Shake(GetWorld(), Floor, 0.5f);
		}
		if (bLanded)
		{
			FightFx::HitStop(GetWorld(), 0.09f);
			FightFx::Shake(GetWorld(), Here, 0.7f);
		}
		return;
	}
	if (bLanded)
	{
		FightFx::HitStop(GetWorld(), Index == 2 ? 0.06f : 0.04f);
		FightFx::Shake(GetWorld(), Here, Index == 2 ? 0.4f : 0.25f);
	}
}

void AScytheCharacter::SkillReadyFx(int32 Index)
{
	FightFx::Sound(this, TEXT("S_Ready"), 0.6f);
}

void AScytheCharacter::WaveFx(const FVector& Start, const FVector& Velocity, float Seconds)
{
	FightFx::Sound(this, TEXT("S_Crescent"));
	FightFx::Shake(GetWorld(), Start, 0.25f);
	const FVector Ahead = Velocity.GetSafeNormal();
	Sparks(Start + Ahead * 90, Ahead, 0.6f, 6, 1200, BladeGold);

	// The thick side of the painted moon is at -X, so it is turned round to fly first. It leans back towards the camera.
	WaveSprites.Reset();
	const struct { float Size, Lean, Roll, Light; FLinearColor Color; } Layers[] =
	{
		{ 310, 0.45f, -0.25f, 9000, BladeGold }, { 275, 0.45f, -0.25f, 0, BladePale * 0.8f }, { 360, 0.f, 0.f, 0, BladeGold * 0.4f },
	};
	for (const auto& Layer : Layers)
	{
		const FVector Side = FVector::CrossProduct(FVector::UpVector, Ahead) + FVector::UpVector * Layer.Roll;
		FFxSpec Blade = LyraSprite(EFx::Moon, Start + Ahead * 40, Layer.Size * 0.7f, Layer.Size, Seconds * 1.25f, Layer.Color);
		Blade.Velocity = Velocity;
		Blade.bFaceCamera = false;
		Blade.Rotation = FRotationMatrix::MakeFromXY(-(Ahead + FVector::UpVector * Layer.Lean), -Side).Rotator();
		Blade.FadeIn = 0.05f;
		Blade.Light = Layer.Light;
		WaveSprites.Add(FightFx::Sprite(GetWorld(), Blade));
	}
}

void AScytheCharacter::WaveEndFx(const FVector& At, bool bLanded)
{
	for (const TWeakObjectPtr<AFxSprite>& Piece : WaveSprites)
	{
		if (Piece.IsValid()) Piece->Destroy();
	}
	WaveSprites.Reset();

	FFxSpec Flash = LyraSprite(EFx::Glow, At, 140, bLanded ? 480 : 260, 0.22f, BladeGold);
	Flash.FadeIn = 0;
	Flash.Light = 9000;
	FightFx::Sprite(GetWorld(), Flash);
	Sparks(At, (GetActorLocation() - At).GetSafeNormal(), 1.1f, bLanded ? 14 : 8, 900, BladeGold);
	if (bLanded)
	{
		FightFx::HitStop(GetWorld(), 0.06f);
		FightFx::Shake(GetWorld(), GetActorLocation(), 0.45f);
	}
}

void AScytheCharacter::HurtFx()
{
	const FVector Forward = GetActorForwardVector();
	FightFx::Impact(GetWorld(), GetActorLocation() + Forward * 35 + FVector(0, 0, 25), Forward, FLinearColor(2.2f, 0.5f, 0.25f), 0.7f);
	FightFx::Shake(GetWorld(), GetActorLocation(), 0.6f);
	FightFx::Sound(this, TEXT("S_LyraHurt"));
}

void AScytheCharacter::TickTrails(const FVector& Move, float DeltaSeconds)
{
	const bool bGrounded = GetCharacterMovement()->IsMovingOnGround();
	const bool bDodging = Combat->IsDodging();
	FVector WaveAt;
	const bool bWave = Combat->GetWave(WaveAt);

	// Two feet for every 0.6 s of the running clip.
	StepTime = bGrounded && !bDodging && !Combat->IsAttacking() && !Move.IsNearlyZero() ? StepTime + DeltaSeconds : 0.15f;
	if (StepTime >= 0.3f)
	{
		StepTime = 0;
		const float Side = ++Steps % 2 ? 12 : -12;
		FightFx::Puff(GetWorld(), Feet() + FVector::CrossProduct(FVector::UpVector, Move) * Side - Move * 15, 42);
		FightFx::Sound(this, TEXT("S_Step"), 0.35f);
	}

	if (!bDodging && !bWave) return;
	TrailTime -= DeltaSeconds;
	if (TrailTime > 0) return;
	TrailTime = 0.03f;
	++Trails;
	if (bDodging)
	{
		const FVector Ahead = Combat->GetDodgeDirection();
		FightFx::Sprite(GetWorld(), LyraSprite(EFx::Glow, GetActorLocation() - Ahead * 30, 130, 40, 0.28f, LyraTeal * 0.45f));
		FFxSpec Streak = LyraSprite(EFx::Spark, GetActorLocation() - Ahead * 40 + FMath::VRand() * 45, 22, 8, 0.3f, (Trails % 2 ? LyraTeal : LyraSilver) * 1.3f);
		Streak.Velocity = Ahead * 450;
		Streak.Stretch = 12;
		FightFx::Sprite(GetWorld(), Streak);
		if (bGrounded && Trails % 3 == 0) FightFx::Puff(GetWorld(), Feet(), 90);
	}
	if (bWave)
	{
		FightFx::Sprite(GetWorld(), LyraSprite(EFx::Glow, WaveAt, 170, 60, 0.25f, BladeGold * 0.4f));
		Sparks(WaveAt + FMath::VRand() * 60, FVector::UpVector, 1.4f, 1, 350, BladePale);
		if (WaveAt.Z < 160 && Trails % 3 == 0) FightFx::Puff(GetWorld(), FVector(WaveAt.X, WaveAt.Y, 5), 130);
	}
}

void AScytheCharacter::Celebrate()
{
	bVictorious = true; // the pose starts as soon as the last blow is finished and she is on the ground
	bPosing = false;
}

void AScytheCharacter::Animate(const FVector& Move, float DeltaSeconds)
{
	const double Now = GetWorld()->GetTimeSeconds();
	const bool bMoving = !Move.IsNearlyZero();
	const bool bActing = Combat->IsAttacking() || Combat->IsDodging();
	const float Health = GetHealth();
	const bool bAir = GetCharacterMovement()->IsFalling();
	const bool bHurt = Health < LastHealth;
	LastHealth = Health;
	if (bHurt) HurtFx();

	if (Health <= 0.f)
	{
		if (!bFallen) PlayOnce(TEXT("Death"));
		bFallen = true;
		return;
	}
	if (bVictorious && bPosing)
	{
		if (!bMoving && !bActing) return; // holds the last pose
		bVictorious = false;
	}
	else if (bVictorious && !bActing && !bAir && !bMoving)
	{
		bPosing = true;
		PlayOnce(TEXT("Victory"));
		return;
	}

	// One clip at a time: attacks and dodges first, then the air, then a hit, then the landing, then running and standing.
	if (bHurt && !bActing && !bMoving && !bAir)
	{
		LandEnds = 0;
		HurtEnds = Now + PlayOnce(TEXT("Hurt"));
	}
	if (bHurt) CombatEnds = Now + 4;
	if (bMoving || bActing || bAir) HurtEnds = LandEnds = 0;
	if (bActing)
	{
		CombatEnds = Now + 4;
	}
	else if (bAir)
	{
		if (Now >= AirEnds)
		{
			Anims.Play(TEXT("Fall"), true);
			GetMesh()->SetPlayRate(1.f);
		}
	}
	else if (Now >= HurtEnds && Now >= LandEnds)
	{
		const bool bInCombat = Now < CombatEnds;
		Anims.Play(bMoving ? (bInCombat ? TEXT("CombatRun") : TEXT("Run")) : (bInCombat ? TEXT("CombatIdle") : TEXT("Idle")), true);
		GetMesh()->SetPlayRate(1.f);
	}

	// Her body turns towards where she runs or dodges; in an attack the capsule itself is turned to the target.
	float Yaw = GetActorRotation().Yaw;
	if (Combat->IsDodging()) Yaw = Combat->GetDodgeDirection().Rotation().Yaw;
	else if (!bActing && bMoving) Yaw = Move.Rotation().Yaw;
	BodyYaw = FMath::RInterpTo(FRotator(0, BodyYaw, 0), FRotator(0, Yaw, 0), DeltaSeconds, bActing ? 24.f : 14.f).Yaw;
	GetMesh()->SetRelativeRotation(FRotator(0, BodyYaw - GetActorRotation().Yaw, 0));
}
