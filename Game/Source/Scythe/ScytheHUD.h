#pragma once

#include "CoreMinimal.h"
#include "GameFramework/HUD.h"
#include "ScytheHUD.generated.h"

/** Health bars, drawn directly on the canvas. */
UCLASS()
class AScytheHUD : public AHUD
{
	GENERATED_BODY()

public:
	virtual void DrawHUD() override;

private:
	void DrawBar(const FString& Label, float Health, float MaxHealth, const FLinearColor& Color, float X, float Y, float Width);
};
