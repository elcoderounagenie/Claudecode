#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ScytheAnimSet.h"
#include "StoneMaw.generated.h"

/** Stone Maw's body and clips. Until Part 4 adds the fight, it stands in place and shows each attack in turn. */
UCLASS()
class AStoneMaw : public ACharacter
{
	GENERATED_BODY()

public:
	AStoneMaw();
	virtual void BeginPlay() override;

private:
	void ShowNextClip();

	UPROPERTY() FScytheAnimSet Anims;
	FTimerHandle ClipTimer;
	int32 NextClip = 0;
};
