#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ScytheAnimSet.h"
#include "ScytheCharacter.generated.h"

class UStaticMeshComponent;

/** Lyra: over-the-shoulder camera, WASD and mouse, scythe attacks and dodge. */
UCLASS()
class AScytheCharacter : public ACharacter
{
	GENERATED_BODY()

public:
	AScytheCharacter();
	virtual void Tick(float DeltaSeconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* Input) override;
	virtual float TakeDamage(float Damage, const FDamageEvent& Event, AController* EventInstigator, AActor* Causer) override;

	static constexpr float MaxHealth = 100.f;
	float Health = MaxHealth;
	float GetHealth() const { return Health; }

	// Debug menu switches.
	bool bInvincible = false;
	bool bShowHitZones = false;

protected:
	virtual void BeginPlay() override;

private:
	enum class EAction : uint8 { None, Attack, Dodge };

	void Turn(float Value) { AddControllerYawInput(Value); }
	void LookUp(float Value) { AddControllerPitchInput(Value); }
	void LightAttack();
	void HeavyAttack();
	void Dodge();

	bool CanAct() const;
	FVector MoveInput() const;
	void StartAttack(int32 Index);
	void TickAttack();
	void Hit();
	void EndAction();
	void PoseScythe(float Pitch, float Yaw);
	void Animate(float DeltaSeconds);

	EAction Action = EAction::None;
	float ActionTime = 0.f;
	float DodgeReadyAt = 0.f;
	FVector DodgeDirection = FVector::ForwardVector;
	int32 AttackIndex = 0;
	bool bHitDone = false;
	bool bNextQueued = false;
	float PosePitch = 0.f, PoseYaw = 0.f;   // current scythe pose
	float StartPitch = 0.f, StartYaw = 0.f; // pose when the attack began

	double CombatEnds = 0; // until then the scythe stays in her hands

	UPROPERTY() FScytheAnimSet Anims;
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Placeholder; // all simple shapes, hidden once the model is imported
	UPROPERTY() TObjectPtr<USceneComponent> ScythePivot;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Shaft;
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Blade;
};
