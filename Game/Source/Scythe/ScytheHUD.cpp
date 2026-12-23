#include "ScytheHUD.h"
#include "ScytheCharacter.h"
#include "TrainingDummy.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "EngineUtils.h"

void AScytheHUD::DrawHUD()
{
	Super::DrawHUD();
	if (!Canvas) return;

	if (const AScytheCharacter* Lyra = Cast<AScytheCharacter>(GetOwningPawn()))
	{
		const FString Label = Lyra->bInvincible ? TEXT("LYRA (INVINCIBLE)") : TEXT("LYRA");
		DrawBar(Label, Lyra->Health, AScytheCharacter::MaxHealth, FLinearColor(0.f, 0.7f, 0.6f), 40, Canvas->ClipY - 60, 320);
	}

	for (TActorIterator<ATrainingDummy> It(GetWorld()); It; ++It)
	{
		const FVector Screen = Project(It->GetActorLocation() + FVector(0, 0, 130));
		if (Screen.Z > 0) // in front of the camera
		{
			DrawBar(TEXT("DUMMY"), It->Health, ATrainingDummy::MaxHealth, FLinearColor(0.8f, 0.1f, 0.05f), Screen.X - 70, Screen.Y, 140);
		}
	}
}

void AScytheHUD::DrawBar(const FString& Label, float Health, float MaxHealth, const FLinearColor& Color, float X, float Y, float Width)
{
	constexpr float Height = 16.f;
	const FString Text = FString::Printf(TEXT("%s  %d / %d"), *Label, FMath::CeilToInt32(Health), FMath::RoundToInt32(MaxHealth));
	DrawText(Text, FLinearColor::White, X, Y - 20, GEngine->GetSmallFont());
	DrawRect(FLinearColor(0, 0, 0, 0.6f), X - 2, Y - 2, Width + 4, Height + 4);
	DrawRect(Color, X, Y, Width * Health / MaxHealth, Height);
}
