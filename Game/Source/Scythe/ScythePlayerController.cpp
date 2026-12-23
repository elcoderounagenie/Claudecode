#include "ScythePlayerController.h"
#include "Components/InputComponent.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "Kismet/GameplayStatics.h"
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
	Super::EndPlay(Reason);
}

void AScythePlayerController::ToggleDebugMenu()
{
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
	AddButton(TEXT("Restart"), [this]()
	{
		UGameplayStatics::OpenLevel(this, FName(*UGameplayStatics::GetCurrentLevelName(this)));
	});
	AddButton(TEXT("Toggle slow motion"), [this]()
	{
		const bool bSlow = UGameplayStatics::GetGlobalTimeDilation(this) < 1.f;
		UGameplayStatics::SetGlobalTimeDilation(this, bSlow ? 1.f : 0.25f);
	});
	AddButton(TEXT("Toggle FPS"), [this]() { ConsoleCommand(TEXT("stat fps")); });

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

	FInputModeGameAndUI Mode;
	Mode.SetHideCursorDuringCapture(false);
	SetInputMode(Mode);
	SetShowMouseCursor(true);
	SetIgnoreLookInput(true);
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
