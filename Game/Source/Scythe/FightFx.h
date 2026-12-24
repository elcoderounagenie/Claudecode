#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "FightFx.generated.h"

class UAudioComponent;
class UMaterialInstanceDynamic;
class UPointLightComponent;
class UStaticMesh;
class UStaticMeshComponent;

/** Painted effect textures (art/fx_textures.py). */
enum class EFx : uint8 { Glow, Fire, Smoke, Dust, Spark, Ring, Slash, Crack, Warn, Moon, Flame };

/** One effect sprite. Sizes are diameters in cm. */
struct FFxSpec
{
	EFx Look = EFx::Glow;
	FLinearColor Color = FLinearColor::White; // values above 1 glow (bloom)
	FVector Location = FVector::ZeroVector;
	FVector Velocity = FVector::ZeroVector;
	float Gravity = 0;      // cm/s2 downwards, negative rises
	float Drag = 0;         // share of the speed lost per second
	float StartSize = 100, EndSize = 200;
	float Delay = 0, Life = 0.5f;
	float FadeIn = 0.1f;    // share of the life
	float Spin = 0;         // degrees per second
	FRotator Rotation = FRotator::ZeroRotator; // used when it does not face the camera; the sprite lies in its XY plane
	bool bFaceCamera = true;
	float Stretch = 1;      // longer along the velocity (sparks)
	float Light = 0;        // brightness of a point light that fades with it
	float SpinTime = 0;     // stop turning after this long, 0 = never
	bool bLoop = false;     // burns until destroyed (Flame)
	FLinearColor Rim = FLinearColor::Black; // the hot edge of a strike arc (Slash)
};

UCLASS()
class AFxSprite : public AActor
{
	GENERATED_BODY()

public:
	AFxSprite();
	virtual void Tick(float DeltaSeconds) override;
	void Start(const FFxSpec& InSpec);

private:
	/** Switches it off and keeps it for the next effect: a new actor for every spark makes the game stutter. */
	void Rest();

	UPROPERTY() TObjectPtr<UStaticMeshComponent> Mesh;
	UPROPERTY() TObjectPtr<UPointLightComponent> Lamp;
	UPROPERTY() TObjectPtr<UMaterialInstanceDynamic> Material;
	FFxSpec Spec;
	float Age = 0, Angle = 0, Mirror = 1, NextSpark = 0;
};

/** A flying chunk of rock: falls, bounces, shrinks and disappears. */
UCLASS()
class AFxChunk : public AActor
{
	GENERATED_BODY()

public:
	AFxChunk();
	virtual void Tick(float DeltaSeconds) override;
	void Start(const FVector& InVelocity, float InSize, float InLife);

private:
	UPROPERTY() TObjectPtr<UStaticMeshComponent> Mesh;
	FVector Velocity = FVector::ZeroVector;
	FRotator Turn = FRotator::ZeroRotator;
	float Life = 1, Age = 0, Size = 1;
};

/** Effects and sounds. Anything that has not been imported is skipped silently. The floor is at Z = 0. */
namespace FightFx
{
	AFxSprite* Sprite(UWorld* World, const FFxSpec& Spec);

	/** Glowing trail of a scythe sweep around Lyra, from one yaw to the other (degrees relative to forward). */
	void Slash(const AActor* Lyra, float FromYaw, float ToYaw, float Delay, float Active, float Radius, const FLinearColor& Color, bool bOverhead = false);
	/** Sparks, flash and light where a blade meets stone or a claw meets Lyra. */
	void Impact(UWorld* World, const FVector& At, const FVector& Direction, const FLinearColor& Color, float Size = 1);
	/** Fireball with smoke, embers, light and flying rock. Size 1 is about 3 m across. */
	void Explosion(UWorld* World, const FVector& At, float Size = 1);
	/** Rolling dust ring with flying rock. */
	void Dust(UWorld* World, const FVector& Center, float Radius);
	/** Small puff: steps, dodges, landings. */
	void Puff(UWorld* World, const FVector& At, float Size = 100);
	void Embers(UWorld* World, const FVector& At, float Spread, int32 Count);
	void Debris(UWorld* World, const FVector& At, int32 Count, float Size, float Speed);
	/** Glowing cracks on the floor that cool down. */
	void Cracks(UWorld* World, const FVector& At, float Radius, float Life = 3);
	/** Expanding shock wave on the floor. */
	void Wave(UWorld* World, const FVector& At, float Radius, float Time, const FLinearColor& Color);
	/** Danger area on the floor that fills up until Time has passed. */
	void Warn(UWorld* World, const FVector& At, float Radius, float Time);

	/** Camera shake for the player, weaker with distance. Strength 1 is a heavy slam. */
	void Shake(UWorld* World, const FVector& At, float Strength);
	/** Freezes the game for a moment when a blow lands (0.04 to 0.1 s). */
	void HitStop(UWorld* World, float Seconds);

	/** SM_Rock or SM_Spike with their materials. Rock: about 100 cm across, centred. Spike: 100 cm wide, 300 tall, base at 0. */
	UStaticMesh* Prop(const TCHAR* Name);

	/** Picks one of the variants Name, Name_2, Name_3 that exist. */
	void Sound(const UObject* Context, const TCHAR* Name, float Volume = 1);
	void SoundAt(const UObject* Context, const TCHAR* Name, const FVector& At, float Volume = 1);
	UAudioComponent* Music(const UObject* Context);
}
