#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ScytheAnimSet.h"
#include "ScytheCharacter.generated.h"

class ULyraCombatComponent;
class UStaticMeshComponent;

/** Lyra: over-the-shoulder camera, WASD, mouse and animations. Fighting and health live in the LyraCombat plugin. */
UCLASS()
class AScytheCharacter : public ACharacter
{
	GENERATED_BODY()

public:
	AScytheCharacter();
	virtual void Tick(float DeltaSeconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* Input) override;

	float GetHealth() const;

	/** Strikes the victory pose; moving or attacking ends it. */
	void Celebrate();

	UPROPERTY() TObjectPtr<ULyraCombatComponent> Combat;

protected:
	virtual void BeginPlay() override;

private:
	void Turn(float Value) { AddControllerYawInput(Value); }
	void LookUp(float Value) { AddControllerPitchInput(Value); }

	FVector MoveInput() const;
	void PlayAttack(int32 Index);
	void PlayDodge();
	void Animate(const FVector& Move, float DeltaSeconds);

	double CombatEnds = 0;
	double HurtEnds = 0;
	float LastHealth = 0;
	bool bFallen = false;
	bool bVictorious = false; // until then the scythe stays in her hands

	UPROPERTY() FScytheAnimSet Anims;
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Placeholder; // simple shapes, hidden once the model is imported
};
