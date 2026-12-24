#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "ScytheGameMode.generated.h"

class UMaterialInstanceDynamic;
class UStaticMesh;

/** Inside of the outer wall. Everything that must stay in the arena is measured from it. */
static constexpr float CourtyardRadius = 2800.f;

/** Builds the sunset courtyard from engine shapes and places the player. */
UCLASS()
class AScytheGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	AScytheGameMode();
	virtual void StartPlay() override;
	virtual void RestartPlayer(AController* NewPlayer) override;

private:
	AActor* Shape(UStaticMesh* Mesh, const FVector& Location, const FRotator& Rotation, const FVector& Scale, const FLinearColor& Color);
	void SaveHeat();
	void BuildCourtyard();
	void BuildSunset();

	UPROPERTY() TArray<TObjectPtr<AActor>> GateBars;
	UPROPERTY() TMap<FString, TObjectPtr<UMaterialInstanceDynamic>> Materials; // one for each colour

	UPROPERTY() TObjectPtr<UStaticMesh> Cube;
	UPROPERTY() TObjectPtr<UStaticMesh> Cylinder;
};
