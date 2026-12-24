#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "LyraCombatComponent.generated.h"

class ACharacter;
class APlayerController;
class SWidget;
class UCurveFloat;
class UDamageType;
class UMaterialInterface;
class USceneComponent;
class UStaticMesh;

/** One entry of the attack table. Times in seconds, angles in degrees relative to forward. */
struct FLyraAttack
{
	float Damage;
	float Windup;
	float Active;
	float Recovery;
	float Range;
	float HalfAngle; // Hit zone, to each side of forward.
	float FromYaw;   // Scythe sweep.
	float ToYaw;
	float Travel = 0;     // How far the blow carries her forward, in cm. The clips in art/build_models.py step along with it.
	int32 Hits = 1;       // Spread evenly over the active time.
	float LastDamage = 0; // Of the last of several hits.
};

DECLARE_MULTICAST_DELEGATE_OneParam(FLyraAttackEvent, int32 /*AttackIndex*/);
DECLARE_MULTICAST_DELEGATE_ThreeParams(FLyraStrike, int32 /*AttackIndex*/, int32 /*Hit, from 0*/, bool /*bLanded*/);
DECLARE_MULTICAST_DELEGATE(FLyraEvent);
DECLARE_MULTICAST_DELEGATE_ThreeParams(FLyraWaveLaunched, const FVector& /*Start*/, const FVector& /*Velocity*/, float /*Seconds*/);
DECLARE_MULTICAST_DELEGATE_TwoParams(FLyraWaveEnded, const FVector& /*At*/, bool /*bLanded*/);

/** Add to the player character. Handles input, scythe, skills, health, jumps and dodge. */
UCLASS(ClassGroup = (Lyra), meta = (BlueprintSpawnableComponent))
class LYRACOMBAT_API ULyraCombatComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	// 0-2: light combo, 3: heavy, then the skills on E and R.
	static constexpr int32 HeavyIndex = 3, CrescentIndex = 4, HarvestIndex = 5;

	ULyraCombatComponent();

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Lyra")
	float MaxHealth = 100.f;

	UPROPERTY(BlueprintReadOnly, Category = "Lyra")
	float Health = 100.f;

	/** How far a dodge carries her unless something is in the way. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Dodge")
	float DodgeDistance = 750.f;

	/** The player takes no damage while dodging. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Dodge")
	float DodgeDuration = 0.32f;

	/** Time between the starts of two dodges. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Dodge")
	float DodgeCooldown = 0.8f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Skills")
	float CrescentCooldown = 5.f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Skills")
	float HarvestCooldown = 14.f;

	/** Health back for each hit of Harvest Moon that lands. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Skills")
	float HarvestHeal = 4.f;

	/** Height of one jump in cm; the second one adds about as much again. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Jump")
	float JumpHeight = 200.f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Debug")
	bool bGodMode = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Debug")
	bool bShowHitZones = false;

	UFUNCTION(BlueprintCallable, Category = "Lyra")
	void LightAttack();

	UFUNCTION(BlueprintCallable, Category = "Lyra")
	void HeavyAttack();

	/** E: a swing that throws a wave along the ground. */
	UFUNCTION(BlueprintCallable, Category = "Lyra")
	void Crescent();

	/** R: leaps and reaps everything around her. */
	UFUNCTION(BlueprintCallable, Category = "Lyra")
	void HarvestMoon();

	/** Jumps; again in the air is the double jump. */
	UFUNCTION(BlueprintCallable, Category = "Lyra")
	void Jump();

	UFUNCTION(BlueprintCallable, Category = "Lyra")
	void Dodge();

	UFUNCTION(BlueprintPure, Category = "Lyra")
	bool IsDodging() const { return DodgeTimeLeft > 0.f; }

	// For the character's animations, effects and sounds.
	FLyraAttackEvent OnAttackStarted;
	FLyraAttackEvent OnSwing;      // the blade starts to sweep
	FLyraStrike OnStrike;          // a hit is tested, landed or not
	FLyraEvent OnDodgeStarted;
	FLyraAttackEvent OnSkillReady; // off cooldown again
	FLyraWaveLaunched OnWaveLaunched;
	FLyraWaveEnded OnWaveEnded;
	bool IsAttacking() const { return AttackIndex != INDEX_NONE; }
	/** Her feet belong to the attack: only its own step moves her, not the movement keys. */
	bool IsRooted() const { return IsAttacking() && AttackIndex != HarvestIndex; }
	/** The held movement direction, every frame. Attacks and dodges go this way. */
	void SetMoveInput(const FVector& Direction) { MoveInput = Direction; }
	int32 GetAttackIndex() const { return AttackIndex; }
	static const FLyraAttack& GetAttack(int32 Index);
	/** Where the crescent wave is; false when none is flying. */
	bool GetWave(FVector& OutAt) const { OutAt = WaveAt; return WaveLeft > 0.f; }
	/** Seconds until a skill (CrescentIndex or HarvestIndex) can be used again. */
	float GetCooldownLeft(int32 Index) const { return Index >= CrescentIndex ? CooldownLeft[Index - CrescentIndex] : 0.f; }
	float GetCooldown(int32 Index) const { return Index == CrescentIndex ? CrescentCooldown : Index == HarvestIndex ? HarvestCooldown : 0.f; }
	const FVector& GetDodgeDirection() const { return DodgeDirection; }
	/** Seconds from the start of an attack until the blade starts to sweep. */
	static float GetWindup(int32 Index);

	/** Hide the simple-shape scythe when the character model has its own. */
	void SetScytheVisible(bool bVisible);

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

protected:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	UFUNCTION()
	void HandleDamage(AActor* DamagedActor, float Damage, const UDamageType* DamageType, AController* InstigatedBy, AActor* DamageCauser);

	void ReadInput(APlayerController& PC);
	void TryAttack(int32 Index);
	void StartAttack(int32 Index);
	void EndAttack();
	FVector FindAim(AActor*& OutTarget) const;
	void Lunge(float Seconds);
	FVector InputDirection() const;
	void StartMotion(const FVector& Direction, float Distance, float Seconds, bool bEased);
	void UpdateMotion(float DeltaTime);
	void UpdateAttack(float DeltaTime);
	bool ApplyHit(float Damage);
	void UpdateLeap();
	void LaunchWave();
	void UpdateWave(float DeltaTime);
	void DrawHitZone(const FVector& Origin, bool bHit) const;
	void BuildScythe();
	void UpdateScythe();
	void BuildHud();

	UPROPERTY()
	TObjectPtr<ACharacter> Character;

	UPROPERTY()
	TObjectPtr<USceneComponent> Scythe;

	UPROPERTY()
	TObjectPtr<UStaticMesh> CubeMesh;

	UPROPERTY()
	TObjectPtr<UStaticMesh> CylinderMesh;

	UPROPERTY()
	TObjectPtr<UMaterialInterface> ShapeMaterial;

	UPROPERTY()
	TObjectPtr<UCurveFloat> Burst; // speed of an attack's step over its time

	TSharedPtr<SWidget> HudWidget;

	int32 AttackIndex = INDEX_NONE;
	int32 QueuedAttack = INDEX_NONE;
	int32 NextCombo = 0;
	float AttackTime = 0.f;
	float ComboTimeLeft = 0.f;
	int32 HitsDone = 0;
	bool bSwung = false;
	bool bLunged = false;
	bool bTurnsWithCamera = false; // when she is not attacking
	FVector MoveInput = FVector::ZeroVector;
	float CooldownLeft[2] = { 0.f, 0.f }; // Crescent, Harvest Moon

	FVector WaveAt = FVector::ZeroVector;
	FVector WaveDirection = FVector::ForwardVector;
	float WaveLeft = 0.f; // cm still to fly

	bool bJumpQueued = false; // pressed during a dodge or an attack's step
	float LeapHeight = 0.f;   // where Harvest Moon holds her
	uint16 MotionId = 0;      // the root motion source that carries a dodge or an attack
	float MotionLeft = 0.f;

	FVector DodgeDirection = FVector::ForwardVector;
	float DodgeTimeLeft = 0.f;
	float DodgeCooldownLeft = 0.f;
};
