#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "FightDirector.generated.h"

class AStoneMaw;
class SWidget;
class UAudioComponent;

/** Runs the fight from start to finish: gate, Lyra's subtitles, Stone Maw's health bar, win and lose. */
UCLASS()
class AFightDirector : public AActor
{
	GENERATED_BODY()

public:
	AFightDirector();
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

	/** Call right after spawning, with the bars in their closed position. The gate opens until the fight starts. */
	void Setup(AStoneMaw* InMaw, const TArray<AActor*>& InBars);

private:
	void Say(const TCHAR* Line);
	void WatchLyra();
	void Finish(bool bWon);
	void ShowEndScreen();

	UPROPERTY() TObjectPtr<AStoneMaw> Maw;
	UPROPERTY() TArray<TObjectPtr<AActor>> Bars;
	TArray<FVector> ClosedAt;
	UPROPERTY() TObjectPtr<UAudioComponent> Music;
	float GateLift = 1; // 1 open, 0 closed

	TSharedPtr<SWidget> Overlay;
	FText Subtitle;
	double SubtitleEnds = 0;

	bool bStarted = false, bOver = false, bVictory = false;
	bool bSaidLow = false, bSaidAngry = false;
	float LastLyraHealth = 0;
	double NextHurtLine = 0, SeenHeavyHit = -1;
	FTimerHandle EndTimer;
};
