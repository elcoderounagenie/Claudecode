#include "FightFx.h"
#include "Components/AudioComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Sound/SoundBase.h"
#include "UObject/ConstructorHelpers.h"

AFxPiece::AFxPiece()
{
	PrimaryActorTick.bCanEverTick = true;
	Mesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Mesh"));
	RootComponent = Mesh;
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
	Mesh->SetStaticMesh(Cube.Object);
	Mesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Mesh->SetCastShadow(false);
}

void AFxPiece::Start(const FLinearColor& Color, const FVector& InScale, const FVector& InFly, float InDelay, float InTime)
{
	Scale = InScale;
	Fly = InFly;
	Delay = InDelay;
	Time = InTime;
	if (UMaterialInstanceDynamic* Material = Mesh->CreateAndSetMaterialInstanceDynamic(0))
	{
		Material->SetVectorParameterValue(TEXT("Color"), Color);
	}
	SetActorScale3D(Scale);
	SetActorHiddenInGame(Delay > 0);
}

void AFxPiece::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (Delay > 0)
	{
		Delay -= DeltaSeconds;
		if (Delay <= 0) SetActorHiddenInGame(false);
		return;
	}
	Age += DeltaSeconds;
	if (Age >= Time)
	{
		Destroy();
		return;
	}
	AddActorWorldOffset(Fly * DeltaSeconds);
	SetActorScale3D(Scale * (1 - Age / Time));
}

void FightFx::Slash(const AActor* Lyra, int32 Attack, float Windup)
{
	// Same sweep as the attack table in LyraCombatComponent.cpp.
	static const float From[] = { 90, -90, 90, 120 }, To[] = { -90, 90, -270, -100 }, Active[] = { 0.18f, 0.18f, 0.30f, 0.20f };
	if (!Lyra || Attack < 0 || Attack > 3) return;

	constexpr int32 Pieces = 12;
	const FVector Forward = Lyra->GetActorForwardVector().GetSafeNormal2D();
	const FVector Center = Lyra->GetActorLocation() + FVector(0, 0, 20);
	for (int32 i = 0; i < Pieces; ++i)
	{
		const float Alpha = static_cast<float>(i) / (Pieces - 1);
		const FVector Out = Forward.RotateAngleAxis(FMath::Lerp(From[Attack], To[Attack], Alpha), FVector::UpVector);
		if (AFxPiece* Piece = Lyra->GetWorld()->SpawnActor<AFxPiece>(Center + Out * 170, Out.Rotation()))
		{
			Piece->Start(FLinearColor(0.1f, 2.f, 1.8f), FVector(0.5f, 0.2f, 0.05f), FVector::ZeroVector, Windup + Alpha * Active[Attack], 0.18f);
		}
	}
}

void FightFx::Dust(UWorld* World, const FVector& Center, float Radius)
{
	if (!World) return;
	for (int32 i = 0; i < 24; ++i)
	{
		const FVector Out = FRotator(0, i * 15.f, 0).Vector();
		const FVector At(Center.X + Out.X * Radius * 0.4f, Center.Y + Out.Y * Radius * 0.4f, 25);
		if (AFxPiece* Piece = World->SpawnActor<AFxPiece>(At, FRotator(i * 37.f, i * 53.f, 0)))
		{
			Piece->Start(FLinearColor(0.35f, 0.27f, 0.2f), FVector(0.45f), Out * Radius + FVector(0, 0, 120), 0, 0.6f);
		}
	}
}

static USoundBase* FindSound(const TCHAR* Name)
{
	const FString Path = FString::Printf(TEXT("/Game/Characters/Audio/%s.%s"), Name, Name);
	return LoadObject<USoundBase>(nullptr, *Path, nullptr, LOAD_NoWarn | LOAD_Quiet);
}

void FightFx::Sound(const UObject* Context, const TCHAR* Name)
{
	if (USoundBase* Asset = FindSound(Name)) UGameplayStatics::PlaySound2D(Context, Asset);
}

UAudioComponent* FightFx::Music(const UObject* Context)
{
	USoundBase* Asset = FindSound(TEXT("S_Music"));
	return Asset ? UGameplayStatics::SpawnSound2D(Context, Asset, 0.5f) : nullptr;
}
