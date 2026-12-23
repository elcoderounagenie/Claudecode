#pragma once

#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"
#include "ScythePlayerController.generated.h"

class SWidget;

/** Owns the end screen and the Tab debug menu (not available in Shipping builds). */
UCLASS()
class AScythePlayerController : public APlayerController
{
	GENERATED_BODY()

public:
	void ShowEndScreen(bool bVictory);

protected:
	virtual void BeginPlay() override;
	virtual void SetupInputComponent() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	void ToggleDebugMenu();
	void CloseDebugMenu();

	void ShowCursor();

	TSharedPtr<SWidget> DebugMenu;
	TSharedPtr<SWidget> EndScreen;
};
