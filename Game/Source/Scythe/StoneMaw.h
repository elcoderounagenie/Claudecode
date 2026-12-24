#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ScytheAnimSet.h"
#include "StoneMaw.generated.h"

class AStoneMaw;
class UMaterialInstanceDynamic;
class UPointLightComponent;
class UStaticMesh;
class UStaticMeshComponent;

enum class EMawAttack : uint8 { None, Paw, Slam, Dash, Spikes, Boulder, Roar };
enum class EMawStone : uint8 { Spike, FireRock, Held, Thrown };

/** A piece of stone he fights with: a spike out of the floor, the boulder he throws, or a burning rock from the sky. */
UCLASS()
class AMawHazard : public AActor
{
	GENERATED_BODY()

public:
	AMawHazard();
	virtual void Tick(float DeltaSeconds) override;

	/** Bursts out of the floor after Delay, stands for a moment and sinks back. Spikes of one volley hurt only once. */
	void StartSpike(AStoneMaw* InMaw, UStaticMesh* Prop, float InDelay, float InSize, int32 InVolley);
	/** Falls from the sky after Delay and lands InFall seconds later. */
	void StartFireRock(AStoneMaw* InMaw, UStaticMesh* Prop, const FVector& Landing, float InDelay, float InFall);
	/** The boulder follows his hands (he moves it) until it is thrown. */
	void StartBoulder(AStoneMaw* InMaw, UStaticMesh* Prop);
	void Throw(const FVector& Landing, float InFlight);

private:
	void Begin(EMawStone InKind, AStoneMaw* InMaw, UStaticMesh* Prop, float InDelay);
	void Fly(const FVector& Landing, float InFlight, float Gravity);
	void TickSpike();
	void TickFlight(float DeltaSeconds);

	UPROPERTY() TObjectPtr<UStaticMeshComponent> Mesh;
	UPROPERTY() TObjectPtr<AStoneMaw> Maw;
	EMawStone Kind = EMawStone::Spike;
	float Delay = 0, Age = 0, Size = 1;
	int32 Volley = 0;
	bool bBurst = false;
	FVector From = FVector::ZeroVector, Velocity = FVector::ZeroVector; // flight: from here, with this start speed
	float Fall = 0, Flight = 1;                                        // downward acceleration, seconds until it lands
	float NextTrail = 0;
	FRotator Turn = FRotator::ZeroRotator;
};

/**
 * Stone Maw: waits for Lyra, then fights her with claws, a ground slam and a dash up close, and spikes and boulders from afar.
 * Below half health he roars (shock wave, burning rocks) and gets faster.
 */
UCLASS()
class AStoneMaw : public ACharacter
{
	GENERATED_BODY()

public:
	static constexpr float MaxHealth = 900.f;

	AStoneMaw();
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual float TakeDamage(float Damage, const struct FDamageEvent& Event, AController* EventInstigator, AActor* Causer) override;

	/** His tempo in everything he does: walking, turning, attacks and pauses. The debug menu changes it; it stays after a restart. */
	static inline float Tempo = 0.85f;
	void SetHealth(float NewHealth);
	float GetHealth() const { return Health; }
	bool IsDead() const { return Health <= 0; }
	bool IsEnraged() const { return Health <= MaxHealth / 2; }

	/** Hurts Lyra if she is within Radius and her feet are not higher than MaxFeet. True when it reached her, even if she dodged it. */
	bool Strike(const FVector& Center, float Radius, float Damage, float MaxFeet);
	/** The same for spikes: a volley that has reached her once is spent. */
	void StrikeVolley(const FVector& Center, int32 InVolley);

	/** Set by the fight director: it only moves and attacks while the fight is on. */
	bool bFighting = false;
	/** Time of the last heavy blow it took, for Lyra's line. */
	double LastHeavyHit = -1;

private:
	void Chase(float DeltaSeconds);
	EMawAttack Choose(float Distance) const;
	void StartAttack(EMawAttack NewAttack);
	void TickAttack(float DeltaSeconds);
	void TickPaw();
	void TickSlam();
	void TickDash(float DeltaSeconds);
	void TickSpikes(float DeltaSeconds);
	void TickBoulder(float DeltaSeconds);
	void TickRoar(float DeltaSeconds);
	void TickWave(float DeltaSeconds);
	void TickFireRain(float DeltaSeconds);
	void TickBody(float DeltaSeconds);
	void TickDeath(float DeltaSeconds);
	void Step(float DeltaSeconds, bool bWalking);
	void WarnAt(const FVector& At, float Radius, float ClipTime);
	float TurnToLyra(float DeltaSeconds, float Speed);
	void Move(const FVector& Delta);
	float Play(FName Clip, bool bLoop);
	void Pose(float Pitch, float DeltaSeconds);
	FVector Fist(bool bRight) const;
	float Rate() const { return Tempo * (IsEnraged() ? 1.35f : 1.f); }
	/** True on the one tick in which the attack passes this clip second. */
	bool Passed(float ClipTime) const { return LastAttackTime < ClipTime && AttackTime >= ClipTime; }
	UStaticMeshComponent* AddPart(const TCHAR* Name, USceneComponent* Parent, UStaticMesh* Mesh, const FVector& Location, const FVector& Scale);

	UPROPERTY() FScytheAnimSet Anims;
	UPROPERTY() TObjectPtr<USceneComponent> Puppet;                      // simple-shape body, used until the model is imported
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> PuppetParts;
	UPROPERTY() TObjectPtr<UPointLightComponent> CoreLight;
	UPROPERTY() TArray<TObjectPtr<UMaterialInstanceDynamic>> Skin;       // its "Glow" is the lava
	UPROPERTY() TObjectPtr<UStaticMesh> RockProp;
	UPROPERTY() TObjectPtr<UStaticMesh> SpikeProp;
	UPROPERTY() TObjectPtr<AMawHazard> Boulder;                          // only while it is in his hands

	float Health = MaxHealth;
	EMawAttack Attack = EMawAttack::None;
	EMawAttack LastAttack = EMawAttack::None;
	float AttackTime = 0;       // position in the current attack, in clip seconds
	float LastAttackTime = 0;   // the same, one tick earlier
	float AttackRate = 1;       // fixed for the length of one attack
	float Cooldown = 1.5f;      // until the next attack
	bool bHitDone = false;

	bool bRoared = false;       // the first roar comes as soon as he drops below half health
	float RoarCooldown = 0;
	FVector WaveCenter = FVector::ZeroVector;
	float WaveAge = -1;         // seconds the shock wave has been running, negative when there is none
	bool bWaveSpent = false;    // it has reached or passed her
	int32 FireRocksLeft = 0;
	float NextFireRock = 0;
	int32 Volley = 0, SpentVolley = 0;

	float Heat = 0, Flare = 0;  // glow of the lava: slow charge, and short flashes
	float StepTime = 0;
	float NextEmber = 0, NextSmoke = 0, NextTrail = 0;
	double NextHurtSound = 0;
	FVector LastClaw = FVector::ZeroVector;
	float DeathTime = 0;
	int32 DeathStep = 0;
};
