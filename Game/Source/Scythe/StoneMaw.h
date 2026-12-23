#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ScytheAnimSet.h"
#include "StoneMaw.generated.h"

class UMaterialInterface;
class UPointLightComponent;
class UStaticMesh;
class UStaticMeshComponent;

enum class EMawAttack : uint8 { None, Paw, Slam, Dash };

/** Stone Maw: waits for Lyra, then chases her with a paw strike, a ground slam and a dash. Faster below half health. */
UCLASS()
class AStoneMaw : public ACharacter
{
	GENERATED_BODY()

public:
	static constexpr float MaxHealth = 500.f;

	AStoneMaw();
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual float TakeDamage(float Damage, const struct FDamageEvent& Event, AController* EventInstigator, AActor* Causer) override;

	void SetHealth(float NewHealth);
	float GetHealth() const { return Health; }
	bool IsDead() const { return Health <= 0; }
	bool IsEnraged() const { return Health <= MaxHealth / 2; }

	/** Set by the fight director: it only moves and attacks while the fight is on. */
	bool bFighting = false;
	/** Time of the last heavy blow it took, for Lyra's line. */
	double LastHeavyHit = -1;

private:
	void Chase(float DeltaSeconds);
	void StartAttack(EMawAttack NewAttack);
	void TickAttack(float DeltaSeconds);
	void Hit(const FVector& Center, float Radius, float Damage);
	void Move(const FVector& Delta);
	void Play(FName Clip, bool bLoop);
	void Pose(float Pitch, float DeltaSeconds);
	void ShowZones(float Progress);
	float Rate() const { return IsEnraged() ? 1.35f : 1.f; }
	UStaticMeshComponent* AddPart(const TCHAR* Name, USceneComponent* Parent, UStaticMesh* Mesh, const FVector& Location, const FVector& Scale);

	UPROPERTY() FScytheAnimSet Anims;
	UPROPERTY() TObjectPtr<USceneComponent> Puppet;                      // simple-shape body, used until the model is imported
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> PuppetParts;
	UPROPERTY() TObjectPtr<UStaticMeshComponent> SlamZone;               // full area of the slam
	UPROPERTY() TObjectPtr<UStaticMeshComponent> SlamFill;               // grows until the slam lands
	UPROPERTY() TObjectPtr<UStaticMeshComponent> DashZone;

	UPROPERTY() TObjectPtr<UPointLightComponent> CoreLight;

	float Health = MaxHealth;
	EMawAttack Attack = EMawAttack::None;
	float AttackTime = 0;   // position in the current attack, in clip seconds
	float AttackRate = 1;   // fixed for the length of one attack
	float Cooldown = 1.5f;  // until the next attack
	int32 CloseAttacks = 0; // every third close attack is a slam
	bool bHitDone = false;
};
