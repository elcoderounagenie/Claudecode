#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "LyraTrainingDummy.generated.h"

class UStaticMeshComponent;
class UTextRenderComponent;

/** Target for testing attacks. Shows its health and refills 2 seconds after reaching zero. */
UCLASS()
class LYRACOMBAT_API ALyraTrainingDummy : public AActor
{
	GENERATED_BODY()

public:
	ALyraTrainingDummy();

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Lyra")
	float MaxHealth = 200.f;

	UPROPERTY(BlueprintReadOnly, Category = "Lyra")
	float Health = 200.f;

	virtual void Tick(float DeltaTime) override;
	virtual float TakeDamage(float DamageAmount, const FDamageEvent& DamageEvent, AController* EventInstigator, AActor* DamageCauser) override;

protected:
	virtual void BeginPlay() override;

private:
	void ResetHealth();
	void UpdateLabel();

	UPROPERTY(VisibleAnywhere, Category = "Lyra")
	TObjectPtr<UStaticMeshComponent> Body;

	UPROPERTY(VisibleAnywhere, Category = "Lyra")
	TObjectPtr<UTextRenderComponent> Label;

	FTimerHandle ResetTimer;
};
