#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "FightFx.generated.h"

class UAudioComponent;
class UStaticMeshComponent;

/** A short-lived coloured piece: waits, flies, shrinks and disappears. */
UCLASS()
class AFxPiece : public AActor
{
	GENERATED_BODY()

public:
	AFxPiece();
	virtual void Tick(float DeltaSeconds) override;
	void Start(const FLinearColor& Color, const FVector& InScale, const FVector& InFly, float InDelay, float InTime);

private:
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Mesh;
	FVector Scale = FVector::OneVector;
	FVector Fly = FVector::ZeroVector;
	float Delay = 0, Time = 0.2f, Age = 0;
};

/** Effects and sounds. A sound that has not been imported is skipped silently. */
namespace FightFx
{
	/** Teal arc following one of Lyra's attacks (0-2 light, 3 heavy). */
	void Slash(const AActor* Lyra, int32 Attack, float Windup);
	void Dust(UWorld* World, const FVector& Center, float Radius);
	void Sound(const UObject* Context, const TCHAR* Name);
	UAudioComponent* Music(const UObject* Context);
}
