#include "ScytheGameMode.h"
#include "FightDirector.h"
#include "FightFx.h"
#include "ScytheCharacter.h"
#include "ScythePlayerController.h"
#include "StoneMaw.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/PostProcessComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Engine.h"
#include "Engine/StaticMesh.h"
#include "HAL/IConsoleManager.h"
#include "Engine/StaticMeshActor.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "UObject/ConstructorHelpers.h"

// Engine basic shapes are 100 units wide and tall, centred on their origin.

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
	SaveHeat();
	BuildCourtyard();
	BuildSunset();
	AStoneMaw* Maw = GetWorld()->SpawnActor<AStoneMaw>(FVector(1000, 0, 256), FRotator(0, 180, 0));
	TArray<AActor*> Bars;
	for (AActor* Bar : GateBars) Bars.Add(Bar);
	GetWorld()->SpawnActor<AFightDirector>()->Setup(Maw, Bars);
	Super::StartPlay();
}

/** Keeps a laptop cool: no more frames than the eye needs, and a picture drawn smaller and scaled up. The rest is in DefaultEngine.ini. */
void AScytheGameMode::SaveHeat()
{
	if (GEngine) GEngine->SetMaxFPS(60);
	static IConsoleVariable* Scale = IConsoleManager::Get().FindConsoleVariable(TEXT("r.ScreenPercentage"));
	if (Scale && Scale->GetFloat() <= 0) Scale->Set(67.f, ECVF_SetByCode);
}

void AScytheGameMode::RestartPlayer(AController* NewPlayer)
{
	// The level is empty, so there is no PlayerStart: spawn opposite the gate, facing it.
	RestartPlayerAtTransform(NewPlayer, FTransform(FRotator::ZeroRotator, FVector(-1500.f, 0.f, 120.f)));
}

AActor* AScytheGameMode::Shape(UStaticMesh* Mesh, const FVector& Location, const FRotator& Rotation, const FVector& Scale, const FLinearColor& Color)
{
	AStaticMeshActor* Actor = GetWorld()->SpawnActor<AStaticMeshActor>(Location, Rotation);
	UStaticMeshComponent* Component = Actor->GetStaticMeshComponent();
	Component->SetMobility(EComponentMobility::Movable);
	Component->SetStaticMesh(Mesh);
	Actor->SetActorScale3D(Scale);
	// Real stone once the art has been imported; dark iron keeps the plain material. The tint evens out the darker texture.
	const bool bIron = Color.GetMax() < 0.1f, bFloor = Scale.X > 20;
	UMaterialInterface* Stone = bIron ? nullptr : LoadObject<UMaterialInterface>(nullptr, bFloor ? TEXT("/Game/Characters/Materials/M_Floor.M_Floor") : TEXT("/Game/Characters/Materials/M_Wall.M_Wall"), nullptr, LOAD_NoWarn | LOAD_Quiet);
	if (Stone) Component->SetMaterial(0, Stone);
	// Pieces of one colour share a material, so the whole ruin is drawn in a few calls.
	TObjectPtr<UMaterialInstanceDynamic>& Shared = Materials.FindOrAdd(Color.ToString() + (bFloor ? TEXT("floor") : TEXT("")));
	if (!Shared)
	{
		Shared = UMaterialInstanceDynamic::Create(Component->GetMaterial(0), this);
		Shared->SetVectorParameterValue(TEXT("Color"), Stone ? Color * 2.6f : Color);
	}
	Component->SetMaterial(0, Shared);
	return Actor;
}

void AScytheGameMode::BuildCourtyard()
{
	const FLinearColor Floor(0.16f, 0.13f, 0.11f), Stone(0.30f, 0.26f, 0.22f), Iron(0.03f, 0.03f, 0.04f);

	Shape(Cylinder, FVector(0, 0, -50), FRotator::ZeroRotator, FVector(CourtyardRadius / 50, CourtyardRadius / 50, 1), Floor);

	// Ruined outer wall: a closed ring of uneven segments. Segment 0 is left out for the gate.
	constexpr int32 Segments = 46;
	const float Width = 2 * PI * CourtyardRadius / Segments + 20;
	for (int32 i = 1; i < Segments; ++i)
	{
		const FRotator Yaw(0, i * 360.f / Segments, 0);
		const float Height = 190 + (i * 73 % 5) * 60;
		Shape(Cube, Yaw.Vector() * CourtyardRadius + FVector(0, 0, Height / 2), Yaw, FVector(0.8f, Width / 100, Height / 100), Stone);
	}

	// Broken columns and fallen pieces around the edge.
	for (int32 i = 0; i < 15; ++i)
	{
		const FRotator Yaw(0, 12.f + i * 24.f, 0);
		const float Height = 180 + (i * 137 % 7) * 75;
		const FVector Base = Yaw.Vector() * (CourtyardRadius - 220);
		Shape(Cylinder, Base + FVector(0, 0, Height / 2), Yaw, FVector(1.1f, 1.1f, Height / 100), Stone);
		if (i % 3 == 0)
		{
			const FRotator Side(0, Yaw.Yaw + 70, 90);
			Shape(Cylinder, (Yaw + FRotator(0, 11, 0)).Vector() * (CourtyardRadius - 260) + FVector(0, 0, 45), Side, FVector(0.9f, 0.9f, 2.2f), Stone);
		}
	}

	// Fire bowls between the columns.
	for (int32 i = 0; i < 8; ++i)
	{
		const FVector Base = FRotator(0, 24.f + i * 48.f - (i % 2) * 24.f, 0).Vector() * (CourtyardRadius - 200);
		Shape(Cylinder, Base + FVector(0, 0, 50), FRotator::ZeroRotator, FVector(0.18f, 0.18f, 1.f), Iron);
		Shape(Cylinder, Base + FVector(0, 0, 104), FRotator::ZeroRotator, FVector(0.75f, 0.75f, 0.16f), Iron);
		FFxSpec Flame;
		Flame.Look = EFx::Flame;
		Flame.StartSize = 260;
		Flame.EndSize = 260;
		Flame.Location = Base + FVector(0, 0, 108 + 0.36f * 260); // the flame starts near the bottom of its picture
		Flame.Color = FLinearColor(5, 4.2f, 3.6f);
		Flame.Life = 2.1f + i * 0.13f;
		Flame.bLoop = true;
		Flame.Light = 9000;
		FightFx::Sprite(GetWorld(), Flame);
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
	Sun->SetDynamicShadowDistanceMovableLight(CourtyardRadius * 2);
	Sun->SetDynamicShadowCascades(2);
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
