#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ScytheAnimSet.h"
#include "ScytheCharacter.generated.h"

class UStaticMeshComponent;

/** Lyra: over-the-shoulder camera, WASD and mouse. */
UCLASS()
class AScytheCharacter : public ACharacter
{
	GENERATED_BODY()

public:
	AScytheCharacter();
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* Input) override;

private:
	/** Plays an action clip once. Part 3 adds damage, dodge movement and combo timing. */
	void Act(FName Clip);
	void Attack();
	void Heavy() { Act(TEXT("Heavy")); }
	void Dodge() { Act(TEXT("Dodge")); }
	void Animate(const FVector& MoveDirection, float DeltaSeconds);

	UPROPERTY() FScytheAnimSet Anims;
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Placeholder;
	double ActionEnds = 0;  // world time when the current action clip is over
	double CombatEnds = 0;  // until then the scythe stays in her hands
	int32 Combo = 0;

	void Turn(float Value) { AddControllerYawInput(Value); }
	void LookUp(float Value) { AddControllerPitchInput(Value); }
};
