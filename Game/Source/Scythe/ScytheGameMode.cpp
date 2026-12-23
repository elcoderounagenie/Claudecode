#include "ScytheGameMode.h"
#include "FightDirector.h"
#include "ScytheCharacter.h"
#include "ScythePlayerController.h"
#include "StoneMaw.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/PostProcessComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "UObject/ConstructorHelpers.h"

// Engine basic shapes are 100 units wide and tall, centred on their origin.
static constexpr float CourtyardRadius = 1800.f;

AScytheGameMode::AScytheGameMode()
{
	DefaultPawnClass = AScytheCharacter::StaticClass();
	PlayerControllerClass = AScythePlayerController::StaticClass();

	static ConstructorHelpers::FObjectFinder<UStaticMesh> CubeAsset(TEXT("/Engine/BasicShapes/Cube.Cube"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> CylinderAsset(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	Cube = CubeAsset.Object;
	Cylinder = CylinderAsset.Object;
}

void AScytheGameMode::StartPlay()
{
	BuildCourtyard();
	BuildSunset();
	AStoneMaw* Maw = GetWorld()->SpawnActor<AStoneMaw>(FVector(700, 0, 256), FRotator(0, 180, 0));
	TArray<AActor*> Bars;
	for (AActor* Bar : GateBars) Bars.Add(Bar);
	GetWorld()->SpawnActor<AFightDirector>()->Setup(Maw, Bars);
	Super::StartPlay();
}

void AScytheGameMode::RestartPlayer(AController* NewPlayer)
{
	// The level is empty, so there is no PlayerStart: spawn opposite the gate, facing it.
	RestartPlayerAtTransform(NewPlayer, FTransform(FRotator::ZeroRotator, FVector(-1200.f, 0.f, 120.f)));
}

AActor* AScytheGameMode::Shape(UStaticMesh* Mesh, const FVector& Location, const FRotator& Rotation, const FVector& Scale, const FLinearColor& Color)
{
	AStaticMeshActor* Actor = GetWorld()->SpawnActor<AStaticMeshActor>(Location, Rotation);
	UStaticMeshComponent* Component = Actor->GetStaticMeshComponent();
	Component->SetMobility(EComponentMobility::Movable);
	Component->SetStaticMesh(Mesh);
	Actor->SetActorScale3D(Scale);
	Component->CreateAndSetMaterialInstanceDynamic(0)->SetVectorParameterValue(TEXT("Color"), Color);
	return Actor;
}

void AScytheGameMode::BuildCourtyard()
{
	const FLinearColor Floor(0.16f, 0.13f, 0.11f), Stone(0.30f, 0.26f, 0.22f), Iron(0.03f, 0.03f, 0.04f);

	Shape(Cylinder, FVector(0, 0, -50), FRotator::ZeroRotator, FVector(CourtyardRadius / 50, CourtyardRadius / 50, 1), Floor);

	// Ruined outer wall: a closed ring of uneven segments. Segment 0 is left out for the gate.
	constexpr int32 Segments = 32;
	const float Width = 2 * PI * CourtyardRadius / Segments + 20;
	for (int32 i = 1; i < Segments; ++i)
	{
		const FRotator Yaw(0, i * 360.f / Segments, 0);
		const float Height = 160 + (i * 73 % 5) * 45;
		Shape(Cube, Yaw.Vector() * CourtyardRadius + FVector(0, 0, Height / 2), Yaw, FVector(0.8f, Width / 100, Height / 100), Stone);
	}

	// Broken columns and fallen pieces around the edge.
	for (int32 i = 0; i < 10; ++i)
	{
		const FRotator Yaw(0, 18.f + i * 36.f, 0);
		const float Height = 150 + (i * 137 % 7) * 60;
		const FVector Base = Yaw.Vector() * (CourtyardRadius - 220);
		Shape(Cylinder, Base + FVector(0, 0, Height / 2), Yaw, FVector(1.1f, 1.1f, Height / 100), Stone);
		if (i % 3 == 0)
		{
			const FRotator Side(0, Yaw.Yaw + 70, 90);
			Shape(Cylinder, (Yaw + FRotator(0, 11, 0)).Vector() * (CourtyardRadius - 260) + FVector(0, 0, 45), Side, FVector(0.9f, 0.9f, 2.2f), Stone);
		}
	}

	// Gate at +X: two towers, a lintel and iron bars. The fight director opens and closes the bars.
	const float X = CourtyardRadius;
	for (const float Y : { -230.f, 230.f })
	{
		Shape(Cube, FVector(X, Y, 280), FRotator::ZeroRotator, FVector(1.4f, 1.2f, 5.6f), Stone);
	}
	Shape(Cube, FVector(X, 0, 530), FRotator::ZeroRotator, FVector(1.2f, 4.0f, 0.8f), Stone);
	for (int32 i = -3; i <= 3; ++i)
	{
		GateBars.Add(Shape(Cylinder, FVector(X, i * 50.f, 245), FRotator::ZeroRotator, FVector(0.14f, 0.14f, 4.9f), Iron));
	}
}

void AScytheGameMode::BuildSunset()
{
	AActor* Sky = GetWorld()->SpawnActor<AActor>();
	USceneComponent* Root = NewObject<USceneComponent>(Sky);
	Sky->SetRootComponent(Root);
	Root->RegisterComponent();

	UDirectionalLightComponent* Sun = NewObject<UDirectionalLightComponent>(Sky);
	Sun->SetMobility(EComponentMobility::Movable);
	Sun->SetupAttachment(Root);
	Sun->SetRelativeRotation(FRotator(-12, -35, 0));
	Sun->SetLightColor(FLinearColor(1.f, 0.55f, 0.28f));
	Sun->SetIntensity(5.f);
	Sun->SetAtmosphereSunLight(true);
	Sun->RegisterComponent();

	USkyAtmosphereComponent* Atmosphere = NewObject<USkyAtmosphereComponent>(Sky);
	Atmosphere->SetupAttachment(Root);
	Atmosphere->RegisterComponent();

	USkyLightComponent* Ambient = NewObject<USkyLightComponent>(Sky);
	Ambient->SetMobility(EComponentMobility::Movable);
	Ambient->SetupAttachment(Root);
	Ambient->bRealTimeCapture = true;
	Ambient->RegisterComponent();

	UExponentialHeightFogComponent* Fog = NewObject<UExponentialHeightFogComponent>(Sky);
	Fog->SetupAttachment(Root);
	Fog->SetFogDensity(0.01f);
	Fog->RegisterComponent();

	// The camera adapts to the light, so dimming the sun alone would be evened out again: darken the exposure too.
	UPostProcessComponent* Grade = NewObject<UPostProcessComponent>(Sky);
	Grade->SetupAttachment(Root);
	Grade->bUnbound = true;
	Grade->Settings.bOverride_AutoExposureBias = true;
	Grade->Settings.AutoExposureBias = -1.5f; // lower is darker
	Grade->Settings.bOverride_BloomIntensity = true;
	Grade->Settings.BloomIntensity = 0.3f;
	Grade->RegisterComponent();
}
