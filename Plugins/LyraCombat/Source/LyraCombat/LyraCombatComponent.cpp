#include "LyraCombatComponent.h"

#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "DrawDebugHelpers.h"
#include "Engine/DamageEvents.h"
#include "Engine/GameViewportClient.h"
#include "Engine/OverlapResult.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/DamageType.h"
#include "GameFramework/PlayerController.h"
#include "InputCoreTypes.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "UObject/ConstructorHelpers.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Notifications/SProgressBar.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/Text/STextBlock.h"

namespace
{
	struct FAttack
	{
		float Damage;
		float Windup;
		float Active;
		float Recovery;
		float Range;
		float HalfAngle; // Hit zone, degrees to each side of forward.
		float FromYaw;   // Scythe sweep relative to forward.
		float ToYaw;
	};

	// 0-2: light combo (the third is a full spin), 3: heavy.
	const FAttack Attacks[] =
	{
		{ 20.f, 0.12f, 0.18f, 0.15f, 220.f,  70.f,   90.f,  -90.f },
		{ 20.f, 0.12f, 0.18f, 0.15f, 220.f,  70.f,  -90.f,   90.f },
		{ 35.f, 0.18f, 0.30f, 0.25f, 240.f, 180.f,   90.f, -270.f },
		{ 50.f, 0.55f, 0.20f, 0.45f, 260.f,  60.f,  120.f, -100.f },
	};
	constexpr int32 ComboLength = 3;
	constexpr int32 HeavyIndex = 3;
	constexpr float ComboWindow = 0.6f;

	const FLinearColor Teal(0.05f, 0.8f, 0.75f);
}

ULyraCombatComponent::ULyraCombatComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PostPhysics;

	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	static ConstructorHelpers::FObjectFinder<UMaterialInterface> Material(TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	CubeMesh = Cube.Object;
	CylinderMesh = Cylinder.Object;
	ShapeMaterial = Material.Object;
}

void ULyraCombatComponent::BeginPlay()
{
	Super::BeginPlay();

	Health = MaxHealth;
	Character = Cast<ACharacter>(GetOwner());
	if (!Character)
	{
		UE_LOG(LogTemp, Error, TEXT("LyraCombatComponent must be added to a Character."));
		SetComponentTickEnabled(false);
		return;
	}

	Character->JumpMaxCount = 0; // Space is dodge, so turn off the template's jump.
	Character->OnTakeAnyDamage.AddDynamic(this, &ULyraCombatComponent::HandleDamage);
	BuildScythe();
}

void ULyraCombatComponent::EndPlay(const EEndPlayReason::Type Reason)
{
	if (HudWidget.IsValid())
	{
		if (UGameViewportClient* Viewport = GetWorld()->GetGameViewport())
		{
			Viewport->RemoveViewportWidgetContent(HudWidget.ToSharedRef());
		}
		HudWidget.Reset();
	}
	Super::EndPlay(Reason);
}

void ULyraCombatComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);

	DodgeCooldownLeft = FMath::Max(0.f, DodgeCooldownLeft - DeltaTime);

	APlayerController* PC = Cast<APlayerController>(Character->GetController());
	if (PC && PC->IsLocalController())
	{
		if (!HudWidget.IsValid())
		{
			BuildHud();
		}
		ReadInput(*PC);
	}

	if (DodgeTimeLeft > 0.f)
	{
		DodgeTimeLeft -= DeltaTime;
		UCharacterMovementComponent* Movement = Character->GetCharacterMovement();
		const float Speed = DodgeTimeLeft > 0.f ? DodgeSpeed : Movement->MaxWalkSpeed;
		Movement->Velocity = FVector(DodgeDirection.X * Speed, DodgeDirection.Y * Speed, Movement->Velocity.Z);
	}

	UpdateAttack(DeltaTime);
	UpdateScythe();
}

void ULyraCombatComponent::ReadInput(APlayerController& PC)
{
	if (PC.WasInputKeyJustPressed(EKeys::LeftMouseButton)) { LightAttack(); }
	if (PC.WasInputKeyJustPressed(EKeys::RightMouseButton)) { HeavyAttack(); }
	if (PC.WasInputKeyJustPressed(EKeys::SpaceBar)) { Dodge(); }

#if !UE_BUILD_SHIPPING
	if (PC.WasInputKeyJustPressed(EKeys::Tab)) { bDebugMenuOpen = !bDebugMenuOpen; }
	if (bDebugMenuOpen)
	{
		if (PC.WasInputKeyJustPressed(EKeys::One)) { bGodMode = !bGodMode; }
		if (PC.WasInputKeyJustPressed(EKeys::Two)) { bShowHitZones = !bShowHitZones; }
		if (PC.WasInputKeyJustPressed(EKeys::Three))
		{
			UGameplayStatics::ApplyDamage(Character, 10.f, nullptr, nullptr, UDamageType::StaticClass());
		}
	}
#endif
}

void ULyraCombatComponent::LightAttack()
{
	if (!Character || IsDodging()) { return; }
	if (AttackIndex != INDEX_NONE)
	{
		// Pressed mid-swing: continue the combo when this swing ends.
		QueuedAttack = NextCombo;
		return;
	}
	StartAttack(NextCombo);
}

void ULyraCombatComponent::HeavyAttack()
{
	if (!Character || IsDodging()) { return; }
	if (AttackIndex != INDEX_NONE)
	{
		QueuedAttack = HeavyIndex;
		return;
	}
	StartAttack(HeavyIndex);
}

void ULyraCombatComponent::Dodge()
{
	if (!Character || DodgeCooldownLeft > 0.f) { return; }

	// Dodge along the movement keys, or forward when standing still.
	const FVector Input = Character->GetLastMovementInputVector().GetSafeNormal2D();
	DodgeDirection = Input.IsNearlyZero() ? Character->GetActorForwardVector().GetSafeNormal2D() : Input;
	DodgeTimeLeft = DodgeDuration;
	DodgeCooldownLeft = DodgeCooldown;

	// Dodging cancels the attack and the combo.
	AttackIndex = INDEX_NONE;
	QueuedAttack = INDEX_NONE;
	NextCombo = 0;
}

void ULyraCombatComponent::StartAttack(int32 Index)
{
	AttackIndex = Index;
	QueuedAttack = INDEX_NONE;
	NextCombo = Index == HeavyIndex ? 0 : (Index + 1) % ComboLength;
	AttackTime = 0.f;
	bHitDone = false;
}

void ULyraCombatComponent::UpdateAttack(float DeltaTime)
{
	if (AttackIndex == INDEX_NONE)
	{
		ComboTimeLeft -= DeltaTime;
		if (ComboTimeLeft <= 0.f)
		{
			NextCombo = 0;
		}
		return;
	}

	const FAttack& Attack = Attacks[AttackIndex];
	AttackTime += DeltaTime;
	if (!bHitDone && AttackTime >= Attack.Windup + Attack.Active * 0.5f)
	{
		bHitDone = true;
		ApplyHit();
	}
	if (AttackTime >= Attack.Windup + Attack.Active + Attack.Recovery)
	{
		AttackIndex = INDEX_NONE;
		ComboTimeLeft = ComboWindow;
		if (QueuedAttack != INDEX_NONE)
		{
			StartAttack(QueuedAttack);
		}
	}
}

void ULyraCombatComponent::ApplyHit()
{
	const FAttack& Attack = Attacks[AttackIndex];
	const FVector Origin = Character->GetActorLocation();
	const FVector Forward = Character->GetActorForwardVector().GetSafeNormal2D();

	FCollisionObjectQueryParams Objects;
	Objects.AddObjectTypesToQuery(ECC_Pawn);
	Objects.AddObjectTypesToQuery(ECC_WorldDynamic);
	FCollisionQueryParams Params(SCENE_QUERY_STAT(LyraScythe), false, Character);

	TArray<FOverlapResult> Overlaps;
	GetWorld()->OverlapMultiByObjectType(Overlaps, Origin, FQuat::Identity, Objects, FCollisionShape::MakeSphere(Attack.Range), Params);

	// One actor can overlap with several components, but is hit once.
	TSet<AActor*> Targets;
	const float MinDot = FMath::Cos(FMath::DegreesToRadians(Attack.HalfAngle));
	for (const FOverlapResult& Overlap : Overlaps)
	{
		AActor* Target = Overlap.GetActor();
		if (!Target || Target == Character) { continue; }
		const FVector ToTarget = (Target->GetActorLocation() - Origin).GetSafeNormal2D();
		if (Attack.HalfAngle >= 180.f || FVector::DotProduct(Forward, ToTarget) >= MinDot)
		{
			Targets.Add(Target);
		}
	}

	bool bHit = false;
	for (AActor* Target : Targets)
	{
		bHit |= UGameplayStatics::ApplyDamage(Target, Attack.Damage, Character->GetController(), Character, UDamageType::StaticClass()) > 0.f;
	}

	if (bShowHitZones)
	{
		DrawHitZone(Origin, bHit);
	}
}

void ULyraCombatComponent::DrawHitZone(const FVector& Origin, bool bHit) const
{
#if ENABLE_DRAW_DEBUG
	const FAttack& Attack = Attacks[AttackIndex];
	const FColor Color = bHit ? FColor::Red : FColor::Yellow;
	const FVector Forward = Character->GetActorForwardVector().GetSafeNormal2D();
	constexpr int32 Segments = 24;
	constexpr float Duration = 0.6f;

	FVector Previous = Origin;
	for (int32 i = 0; i <= Segments; ++i)
	{
		const float Yaw = FMath::Lerp(-Attack.HalfAngle, Attack.HalfAngle, static_cast<float>(i) / Segments);
		const FVector Point = Origin + Forward.RotateAngleAxis(Yaw, FVector::UpVector) * Attack.Range;
		DrawDebugLine(GetWorld(), Previous, Point, Color, false, Duration, 0, 3.f);
		Previous = Point;
	}
	DrawDebugLine(GetWorld(), Previous, Origin, Color, false, Duration, 0, 3.f);
#endif
}

void ULyraCombatComponent::HandleDamage(AActor* DamagedActor, float Damage, const UDamageType* DamageType, AController* InstigatedBy, AActor* DamageCauser)
{
	if (bGodMode || IsDodging()) { return; }
	Health = FMath::Clamp(Health - Damage, 0.f, MaxHealth);
}

void ULyraCombatComponent::BuildScythe()
{
	Scythe = NewObject<USceneComponent>(Character, TEXT("Scythe"));
	Scythe->SetupAttachment(Character->GetCapsuleComponent());
	Scythe->RegisterComponent();

	auto AddPart = [this](UStaticMesh* Mesh, const FVector& Location, const FRotator& Rotation, const FVector& Scale, const FLinearColor& Color)
	{
		UStaticMeshComponent* Part = NewObject<UStaticMeshComponent>(Character);
		Part->SetupAttachment(Scythe);
		Part->SetStaticMesh(Mesh);
		Part->SetMaterial(0, ShapeMaterial);
		Part->SetRelativeLocationAndRotation(Location, Rotation);
		Part->SetRelativeScale3D(Scale);
		Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Part->RegisterComponent();
		if (UMaterialInstanceDynamic* Material = Part->CreateDynamicMaterialInstance(0))
		{
			Material->SetVectorParameterValue(TEXT("Color"), Color);
		}
	};

	// Local space: +Z runs up the handle, +X is the way the blade points. Engine shapes are 100 units.
	AddPart(CylinderMesh, FVector::ZeroVector, FRotator::ZeroRotator, FVector(0.04f, 0.04f, 1.7f), FLinearColor(0.02f, 0.02f, 0.03f));

	constexpr int32 BladeSegments = 5;
	constexpr float SegmentLength = 20.f;
	FVector Joint(0.f, 0.f, 82.f);
	for (int32 i = 0; i < BladeSegments; ++i)
	{
		// Each piece is thinner and bends further down.
		const FRotator Bend(-10.f - 14.f * i, 0.f, 0.f);
		const FVector Direction = Bend.Vector();
		AddPart(CubeMesh, Joint + Direction * SegmentLength * 0.5f, Bend, FVector(0.22f, 0.02f, 0.14f - 0.022f * i), Teal);
		Joint += Direction * SegmentLength;
	}
}

void ULyraCombatComponent::UpdateScythe()
{
	const FVector Forward = Character->GetActorForwardVector().GetSafeNormal2D();
	const FVector Center = Character->GetActorLocation() + FVector(0.f, 0.f, 20.f);

	if (AttackIndex == INDEX_NONE)
	{
		// Upright in the right hand. Falls back to the character's side if the mesh has no such bone.
		static const FName HandBone(TEXT("hand_r"));
		const USkeletalMeshComponent* Mesh = Character->GetMesh();
		const FVector Hand = Mesh && Mesh->DoesSocketExist(HandBone)
			? Mesh->GetSocketLocation(HandBone)
			: Center + Character->GetActorRightVector() * 45.f;
		Scythe->SetWorldLocationAndRotation(Hand, FRotationMatrix::MakeFromZX(FVector::UpVector, Forward).ToQuat());
		return;
	}

	// Attacking: the handle points outwards and sweeps around the body, blade first.
	const FAttack& Attack = Attacks[AttackIndex];
	const float Alpha = FMath::Clamp((AttackTime - Attack.Windup) / Attack.Active, 0.f, 1.f);
	const float Yaw = FMath::Lerp(Attack.FromYaw, Attack.ToYaw, Alpha);
	const FVector Outward = Forward.RotateAngleAxis(Yaw, FVector::UpVector);
	const FVector SweepDirection = FVector::CrossProduct(FVector::UpVector, Outward) * FMath::Sign(Attack.ToYaw - Attack.FromYaw);
	Scythe->SetWorldLocationAndRotation(Center + Outward * 100.f, FRotationMatrix::MakeFromZX(Outward, SweepDirection).ToQuat());
}

void ULyraCombatComponent::BuildHud()
{
	UGameViewportClient* Viewport = GetWorld()->GetGameViewport();
	if (!Viewport) { return; }

	TWeakObjectPtr<ULyraCombatComponent> Weak(this);
	HudWidget = SNew(SVerticalBox)
		.Visibility(EVisibility::HitTestInvisible)
		+ SVerticalBox::Slot()
		.AutoHeight()
		.HAlign(HAlign_Left)
		.Padding(30.f, 30.f, 0.f, 0.f)
		[
			SNew(SBox)
			.WidthOverride(320.f)
			.HeightOverride(24.f)
			[
				SNew(SProgressBar)
				.FillColorAndOpacity(FSlateColor(Teal))
				.Percent_Lambda([Weak]() -> TOptional<float>
				{
					return Weak.IsValid() && Weak->MaxHealth > 0.f ? Weak->Health / Weak->MaxHealth : 0.f;
				})
			]
		]
		+ SVerticalBox::Slot()
		.AutoHeight()
		.HAlign(HAlign_Left)
		.Padding(30.f, 6.f, 0.f, 0.f)
		[
			SNew(STextBlock)
			.Text_Lambda([Weak]()
			{
				return FText::FromString(Weak.IsValid()
					? FString::Printf(TEXT("Health %.0f / %.0f"), Weak->Health, Weak->MaxHealth)
					: FString());
			})
		]
		+ SVerticalBox::Slot()
		.AutoHeight()
		.HAlign(HAlign_Left)
		.Padding(30.f, 20.f, 0.f, 0.f)
		[
			SNew(STextBlock)
			.Visibility_Lambda([Weak]()
			{
				return Weak.IsValid() && Weak->bDebugMenuOpen ? EVisibility::HitTestInvisible : EVisibility::Collapsed;
			})
			.Text_Lambda([Weak]()
			{
				return FText::FromString(Weak.IsValid()
					? FString::Printf(TEXT("DEBUG MENU (Tab)\n1  God mode: %s\n2  Show hit zones: %s\n3  Take 10 damage"),
						Weak->bGodMode ? TEXT("ON") : TEXT("OFF"), Weak->bShowHitZones ? TEXT("ON") : TEXT("OFF"))
					: FString());
			})
		];
	Viewport->AddViewportWidgetContent(HudWidget.ToSharedRef(), 10);
}
