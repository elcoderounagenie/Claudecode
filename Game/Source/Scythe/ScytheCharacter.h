#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ScytheAnimSet.h"
#include "ScytheCharacter.generated.h"

class AFxSprite;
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
	virtual void OnJumped_Implementation() override;
	virtual void Landed(const FHitResult& Hit) override;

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
	float PlayOnce(const TCHAR* Clip);
	void Animate(const FVector& Move, float DeltaSeconds);

	// Effects and sounds.
	void SwingFx(int32 Index);
	void StrikeFx(int32 Index, int32 Hit, bool bLanded);
	void SkillReadyFx(int32 Index);
	void WaveFx(const FVector& Start, const FVector& Velocity, float Seconds);
	void WaveEndFx(const FVector& At, bool bLanded);
	void HurtFx();
	void Sparks(const FVector& At, const FVector& Direction, float Spread, int32 Count, float Speed, const FLinearColor& Color);
	void TickTrails(const FVector& Move, float DeltaSeconds);
	FVector Feet() const;

	/** Runs right after every move: the wall is low enough to jump over, and the gate is open before the fight. */
	UFUNCTION()
	void KeepInside(float DeltaSeconds, FVector OldLocation, FVector OldVelocity);

	double CombatEnds = 0;
	double HurtEnds = 0;
	double AirEnds = 0;  // the jump clip is over, then she falls
	double LandEnds = 0;
	float LastHealth = 0;
	float BodyYaw = 0;   // of the model in the world, so it turns smoothly when the capsule snaps back to the camera
	float StepTime = 0, TrailTime = 0;
	int32 Steps = 0, Trails = 0;
	bool bFallen = false;
	bool bVictorious = false; // until then the scythe stays in her hands
	bool bPosing = false;     // the victory clip has started

	TArray<TWeakObjectPtr<AFxSprite>> WaveSprites; // the flying crescent, removed when it hits

	void ZoomIn();
	void ZoomOut();
	UPROPERTY() TObjectPtr<class USpringArmComponent> Arm;
	float Zoom = 320.f; // camera distance, set with the mouse wheel
	UPROPERTY() FScytheAnimSet Anims;
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Placeholder; // simple shapes, hidden once the model is imported
};
