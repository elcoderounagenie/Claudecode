#include "StoneMaw.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "TimerManager.h"

AStoneMaw::AStoneMaw()
{
	GetCapsuleComponent()->InitCapsuleSize(150.f, 255.f);
	GetMesh()->SetRelativeLocation(FVector(0, 0, -255)); // the model faces +X with its feet at 0
	GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
}

void AStoneMaw::BeginPlay()
{
	Super::BeginPlay();
	if (Anims.Load(GetMesh(), TEXT("StoneMaw"), { TEXT("Idle"), TEXT("Walk"), TEXT("PawStrike"), TEXT("GroundSlam"), TEXT("Dash"), TEXT("Death") }))
	{
		ShowNextClip();
	}
}

void AStoneMaw::ShowNextClip()
{
	static const FName Show[] = { TEXT("Idle"), TEXT("PawStrike"), TEXT("Idle"), TEXT("GroundSlam"), TEXT("Idle"), TEXT("Dash") };
	const float Length = Anims.Play(Show[NextClip], false);
	NextClip = (NextClip + 1) % UE_ARRAY_COUNT(Show);
	GetWorldTimerManager().SetTimer(ClipTimer, this, &AStoneMaw::ShowNextClip, FMath::Max(Length, 0.1f), false);
}
