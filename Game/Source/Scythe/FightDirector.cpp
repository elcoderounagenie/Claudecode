#include "FightDirector.h"
#include "FightFx.h"
#include "Components/AudioComponent.h"
#include "ScytheCharacter.h"
#include "ScythePlayerController.h"
#include "StoneMaw.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "Kismet/GameplayStatics.h"
#include "Styling/CoreStyle.h"
#include "TimerManager.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Notifications/SProgressBar.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"

static constexpr float StartDistance = 1500.f; // Lyra spawns 1900 away
static constexpr float LiftHeight = 400.f, CloseSeconds = 0.6f;

AFightDirector::AFightDirector()
{
	PrimaryActorTick.bCanEverTick = true;
}

void AFightDirector::Setup(AStoneMaw* InMaw, const TArray<AActor*>& InBars)
{
	Maw = InMaw;
	for (AActor* Bar : InBars)
	{
		Bars.Add(Bar);
		ClosedAt.Add(Bar->GetActorLocation());
		Bar->SetActorLocation(ClosedAt.Last() + FVector(0, 0, LiftHeight));
	}
}

void AFightDirector::BeginPlay()
{
	Super::BeginPlay();
	UGameViewportClient* Viewport = GetWorld()->GetGameViewport();
	if (!Viewport) return;

	TWeakObjectPtr<AFightDirector> Self(this);
	SAssignNew(Overlay, SOverlay)
	.Visibility(EVisibility::HitTestInvisible)
	+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Top).Padding(0, 40, 0, 0)
	[
		SNew(SVerticalBox)
		.Visibility_Lambda([Self]() { return Self.IsValid() && Self->bStarted ? EVisibility::HitTestInvisible : EVisibility::Collapsed; })
		+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(0, 0, 0, 6)
		[
			SNew(STextBlock)
			.Text(FText::FromString(TEXT("STONE MAW")))
			.Font(FCoreStyle::GetDefaultFontStyle("Bold", 18))
			.ShadowOffset(FVector2D(1, 1))
		]
		+ SVerticalBox::Slot().AutoHeight()
		[
			SNew(SBox).WidthOverride(620.f).HeightOverride(18.f)
			[
				SNew(SProgressBar)
				.FillColorAndOpacity(FLinearColor(0.9f, 0.2f, 0.04f))
				.Percent_Lambda([Self]() -> TOptional<float>
				{
					return Self.IsValid() && Self->Maw ? Self->Maw->GetHealth() / AStoneMaw::MaxHealth : 0.f;
				})
			]
		]
	]
	+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Bottom).Padding(0, 0, 0, 90)
	[
		SNew(STextBlock)
		.Text_Lambda([Self]() { return Self.IsValid() ? Self->Subtitle : FText::GetEmpty(); })
		.Font(FCoreStyle::GetDefaultFontStyle("Regular", 24))
		.ShadowOffset(FVector2D(2, 2))
		.ShadowColorAndOpacity(FLinearColor(0, 0, 0, 0.9f))
	];
	Viewport->AddViewportWidgetContent(Overlay.ToSharedRef(), 5);
}

void AFightDirector::EndPlay(const EEndPlayReason::Type Reason)
{
	UGameViewportClient* Viewport = GetWorld()->GetGameViewport();
	if (Overlay && Viewport) Viewport->RemoveViewportWidgetContent(Overlay.ToSharedRef());
	Overlay.Reset();
	Super::EndPlay(Reason);
}

void AFightDirector::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (GetWorld()->GetTimeSeconds() > SubtitleEnds) Subtitle = FText::GetEmpty();

	if (bStarted && GateLift > 0)
	{
		GateLift = FMath::Max(0.f, GateLift - DeltaSeconds / CloseSeconds);
		for (int32 i = 0; i < Bars.Num(); ++i)
		{
			if (Bars[i]) Bars[i]->SetActorLocation(ClosedAt[i] + FVector(0, 0, LiftHeight * GateLift));
		}
	}

	const AScytheCharacter* Lyra = Cast<AScytheCharacter>(UGameplayStatics::GetPlayerPawn(this, 0));
	if (!Maw || !Lyra || bOver) return;

	if (!bStarted)
	{
		// Hitting it (or using the debug menu) from afar starts the fight as well.
		const bool bHurt = Maw->GetHealth() < AStoneMaw::MaxHealth;
		if (!bHurt && FVector::Dist2D(Lyra->GetActorLocation(), Maw->GetActorLocation()) > StartDistance) return;
		bStarted = true;
		Maw->bFighting = true;
		LastLyraHealth = Lyra->GetHealth();
		Say(TEXT("Well, pebble, shall we dance?"));
		Music = FightFx::Music(this);
	}
	WatchLyra();
}

void AFightDirector::WatchLyra()
{
	const AScytheCharacter* Lyra = CastChecked<AScytheCharacter>(UGameplayStatics::GetPlayerPawn(this, 0));
	const double Now = GetWorld()->GetTimeSeconds();
	const float LyraHealth = Lyra->GetHealth();
	const bool bLyraHurt = LyraHealth < LastLyraHealth;
	LastLyraHealth = LyraHealth;

	if (Maw->IsDead()) { Finish(true); return; }
	if (LyraHealth <= 0) { Finish(false); return; }

	const bool bHeavyLanded = Maw->LastHeavyHit > SeenHeavyHit;
	SeenHeavyHit = Maw->LastHeavyHit;

	// Rare lines first, so a common one never hides them.
	if (Maw->IsEnraged() && !bSaidAngry)
	{
		bSaidAngry = true;
		Say(TEXT("Angry now? Good."));
	}
	else if (LyraHealth < 30 && !bSaidLow)
	{
		bSaidLow = true;
		Say(TEXT("I'm still standing."));
	}
	else if (Now > SubtitleEnds)
	{
		if (bHeavyLanded)
		{
			Say(TEXT("Felt that?"));
		}
		else if (bLyraHurt && Now > NextHurtLine)
		{
			NextHurtLine = Now + 8;
			Say(TEXT("Ow! Okay, not bad."));
		}
	}
}

void AFightDirector::Say(const TCHAR* Line)
{
	Subtitle = FText::FromString(Line);
	SubtitleEnds = GetWorld()->GetTimeSeconds() + 2.5;
}

void AFightDirector::Finish(bool bWon)
{
	bOver = true;
	bVictory = bWon;
	if (Music) Music->FadeOut(1.f, 0.f);
	FightFx::Sound(this, bWon ? TEXT("S_Win") : TEXT("S_Lose"));
	Maw->bFighting = false;
	if (AScytheCharacter* Lyra = Cast<AScytheCharacter>(UGameplayStatics::GetPlayerPawn(this, 0)); Lyra && bWon) Lyra->Celebrate();
	Say(bWon ? TEXT("Harvest complete.") : TEXT("Next time..."));
	// Leave time for the last line and Stone Maw's fall.
	GetWorldTimerManager().SetTimer(EndTimer, this, &AFightDirector::ShowEndScreen, 2.5f, false);
}

void AFightDirector::ShowEndScreen()
{
	if (AScythePlayerController* PC = Cast<AScythePlayerController>(UGameplayStatics::GetPlayerController(this, 0)))
	{
		PC->ShowEndScreen(bVictory);
	}
}
