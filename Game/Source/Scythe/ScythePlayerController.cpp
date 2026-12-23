#include "ScythePlayerController.h"
#include "ScytheCharacter.h"
#include "LyraCombatComponent.h"
#include "StoneMaw.h"
#include "Components/InputComponent.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "Kismet/GameplayStatics.h"
#include "GameFramework/Pawn.h"
#include "Styling/CoreStyle.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/Text/STextBlock.h"

void AScythePlayerController::BeginPlay()
{
	Super::BeginPlay();
	SetInputMode(FInputModeGameOnly());
}

void AScythePlayerController::SetupInputComponent()
{
	Super::SetupInputComponent();
#if !UE_BUILD_SHIPPING
	InputComponent->BindKey(EKeys::Tab, IE_Pressed, this, &AScythePlayerController::ToggleDebugMenu);
#endif
}

void AScythePlayerController::EndPlay(const EEndPlayReason::Type Reason)
{
	CloseDebugMenu();
	UGameViewportClient* Viewport = GetWorld()->GetGameViewport();
	if (EndScreen && Viewport) Viewport->RemoveViewportWidgetContent(EndScreen.ToSharedRef());
	EndScreen.Reset();
	Super::EndPlay(Reason);
}

void AScythePlayerController::ToggleDebugMenu()
{
	if (EndScreen) return;
	if (DebugMenu)
	{
		CloseDebugMenu();
		return;
	}

	TSharedRef<SVerticalBox> List = SNew(SVerticalBox);
	List->AddSlot().AutoHeight().Padding(4)[SNew(STextBlock).Text(FText::FromString(TEXT("DEBUG MENU")))];

	// Buttons are not focusable, so Tab keeps reaching the game and closes the menu.
	auto AddButton = [&List](const TCHAR* Label, TFunction<void()> Action)
	{
		List->AddSlot().AutoHeight().Padding(4)
		[
			SNew(SButton)
			.IsFocusable(false)
			.Text(FText::FromString(Label))
			.OnClicked_Lambda([Action]() { Action(); return FReply::Handled(); })
		];
	};
	AddButton(TEXT("Restart"), [this]() { RestartLevel(); });
	auto SetMawHealth = [this](float Health)
	{
		for (TActorIterator<AStoneMaw> Maw(GetWorld()); Maw; ++Maw) Maw->SetHealth(Health);
	};
	AddButton(TEXT("Kill monster"), [SetMawHealth]() { SetMawHealth(0); });
	AddButton(TEXT("Monster HP 50%"), [SetMawHealth]() { SetMawHealth(AStoneMaw::MaxHealth / 2); });
	AddButton(TEXT("Toggle slow motion"), [this]()
	{
		const bool bSlow = UGameplayStatics::GetGlobalTimeDilation(this) < 1.f;
		UGameplayStatics::SetGlobalTimeDilation(this, bSlow ? 1.f : 0.25f);
	});
	AddButton(TEXT("Toggle FPS"), [this]() { ConsoleCommand(TEXT("stat fps")); });
	AddButton(TEXT("Toggle invincibility"), [this]()
	{
		if (AScytheCharacter* Lyra = Cast<AScytheCharacter>(GetPawn())) Lyra->Combat->bGodMode = !Lyra->Combat->bGodMode;
	});
	AddButton(TEXT("Toggle hit zones"), [this]()
	{
		if (AScytheCharacter* Lyra = Cast<AScytheCharacter>(GetPawn())) Lyra->Combat->bShowHitZones = !Lyra->Combat->bShowHitZones;
	});
	// Quick way to test her health, subtitles and the lose screen.
	AddButton(TEXT("Hurt player (10)"), [this]()
	{
		UGameplayStatics::ApplyDamage(GetPawn(), 10.f, nullptr, nullptr, nullptr);
	});

	SAssignNew(DebugMenu, SBox)
	.HAlign(HAlign_Left)
	.VAlign(VAlign_Center)
	.Padding(40)
	[
		SNew(SBorder)
		.BorderImage(FCoreStyle::Get().GetBrush("WhiteBrush"))
		.BorderBackgroundColor(FLinearColor(0, 0, 0, 0.75f))
		.Padding(12)
		[List]
	];
	GetWorld()->GetGameViewport()->AddViewportWidgetContent(DebugMenu.ToSharedRef(), 10);

	ShowCursor();
}

void AScythePlayerController::ShowCursor()
{
	FInputModeGameAndUI Mode;
	Mode.SetHideCursorDuringCapture(false);
	SetInputMode(Mode);
	SetShowMouseCursor(true);
	SetIgnoreLookInput(true);
}

void AScythePlayerController::ShowEndScreen(bool bVictory)
{
	UGameViewportClient* Viewport = GetWorld()->GetGameViewport();
	if (EndScreen || !Viewport) return;
	CloseDebugMenu();
	SetIgnoreMoveInput(true);
	if (GetPawn()) GetPawn()->DisableInput(this);

	SAssignNew(EndScreen, SBorder)
	.BorderImage(FCoreStyle::Get().GetBrush("WhiteBrush"))
	.BorderBackgroundColor(FLinearColor(0, 0, 0, 0.65f))
	.HAlign(HAlign_Center)
	.VAlign(VAlign_Center)
	[
		SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(0, 0, 0, 30)
		[
			SNew(STextBlock)
			.Text(FText::FromString(bVictory ? TEXT("VICTORY") : TEXT("DEFEAT")))
			.Font(FCoreStyle::GetDefaultFontStyle("Bold", 64))
			.ColorAndOpacity(bVictory ? FLinearColor(0.2f, 0.9f, 0.85f) : FLinearColor(0.9f, 0.15f, 0.08f))
		]
		+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
		[
			SNew(SButton)
			.IsFocusable(false)
			.ContentPadding(FMargin(40, 12))
			.OnClicked_Lambda([this]() { RestartLevel(); return FReply::Handled(); })
			[
				SNew(STextBlock)
				.Text(FText::FromString(TEXT("Restart")))
				.Font(FCoreStyle::GetDefaultFontStyle("Bold", 24))
			]
		]
	];
	Viewport->AddViewportWidgetContent(EndScreen.ToSharedRef(), 20);
	ShowCursor();
}

void AScythePlayerController::CloseDebugMenu()
{
	if (!DebugMenu) return;
	if (UGameViewportClient* Viewport = GetWorld()->GetGameViewport())
	{
		Viewport->RemoveViewportWidgetContent(DebugMenu.ToSharedRef());
	}
	DebugMenu.Reset();
	SetInputMode(FInputModeGameOnly());
	SetShowMouseCursor(false);
	ResetIgnoreLookInput();
}
