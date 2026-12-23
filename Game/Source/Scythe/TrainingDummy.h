#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "TrainingDummy.generated.h"

class UStaticMeshComponent;

/** Target for testing attacks. Falls over at zero health and stands up again. */
UCLASS()
class ATrainingDummy : public AActor
{
	GENERATED_BODY()

public:
	ATrainingDummy();
	virtual float TakeDamage(float Damage, const FDamageEvent& Event, AController* EventInstigator, AActor* Causer) override;

	static constexpr float MaxHealth = 200.f;
	float Health = MaxHealth;

protected:
	virtual void BeginPlay() override;

private:
	void SetColor(const FLinearColor& Color);
	void ShowNormalColor();
	void StandUp();

	FTimerHandle FlashTimer, StandUpTimer;

	UPROPERTY() TObjectPtr<UStaticMeshComponent> Body;
};
