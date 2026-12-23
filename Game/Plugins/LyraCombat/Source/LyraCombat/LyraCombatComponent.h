#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "LyraCombatComponent.generated.h"

class ACharacter;
class APlayerController;
class SWidget;
class UDamageType;
class UMaterialInterface;
class USceneComponent;
class UStaticMesh;

DECLARE_MULTICAST_DELEGATE_OneParam(FLyraAttackStarted, int32 /*AttackIndex: 0-2 light, 3 heavy*/);
DECLARE_MULTICAST_DELEGATE(FLyraDodgeStarted);

/** Add to the player character. Handles input, scythe, health and dodge. */
UCLASS(ClassGroup = (Lyra), meta = (BlueprintSpawnableComponent))
class LYRACOMBAT_API ULyraCombatComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	ULyraCombatComponent();

	UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Lyra")
	float MaxHealth = 100.f;

	UPROPERTY(BlueprintReadOnly, Category = "Lyra")
	float Health = 100.f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Dodge")
	float DodgeSpeed = 1200.f;

	/** The player takes no damage while dodging. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Dodge")
	float DodgeDuration = 0.35f;

	/** Time between the starts of two dodges. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Dodge")
	float DodgeCooldown = 0.8f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Debug")
	bool bGodMode = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Lyra|Debug")
	bool bShowHitZones = false;

	UFUNCTION(BlueprintCallable, Category = "Lyra")
	void LightAttack();

	UFUNCTION(BlueprintCallable, Category = "Lyra")
	void HeavyAttack();

	UFUNCTION(BlueprintCallable, Category = "Lyra")
	void Dodge();

	UFUNCTION(BlueprintPure, Category = "Lyra")
	bool IsDodging() const { return DodgeTimeLeft > 0.f; }

	// For the character's animations.
	FLyraAttackStarted OnAttackStarted;
	FLyraDodgeStarted OnDodgeStarted;
	bool IsAttacking() const { return AttackIndex != INDEX_NONE; }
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
	void StartAttack(int32 Index);
	void UpdateAttack(float DeltaTime);
	void ApplyHit();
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

	TSharedPtr<SWidget> HudWidget;

	int32 AttackIndex = INDEX_NONE;
	int32 QueuedAttack = INDEX_NONE;
	int32 NextCombo = 0;
	float AttackTime = 0.f;
	float ComboTimeLeft = 0.f;
	bool bHitDone = false;

	FVector DodgeDirection = FVector::ForwardVector;
	float DodgeTimeLeft = 0.f;
	float DodgeCooldownLeft = 0.f;
};
