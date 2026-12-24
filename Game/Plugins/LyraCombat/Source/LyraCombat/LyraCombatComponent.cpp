#include "LyraCombatComponent.h"

#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Curves/CurveFloat.h"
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
#include "GameFramework/RootMotionSource.h"
#include "InputCoreTypes.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "UObject/ConstructorHelpers.h"
#include "Styling/CoreStyle.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Notifications/SProgressBar.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"

namespace
{
	// 0-2: light combo (the third is a full spin), 3: heavy, 4: Crescent (its wave does the damage), 5: Harvest Moon.
	const FLyraAttack Attacks[] =
	{
		{ 20.f, 0.18f, 0.10f, 0.32f, 220.f,  70.f,  160.f, -135.f, 120.f },
		{ 20.f, 0.18f, 0.10f, 0.32f, 220.f,  70.f, -160.f,  148.f, 150.f },
		{ 35.f, 0.24f, 0.22f, 0.42f, 240.f, 180.f,  160.f, -470.f, 220.f },
		{ 50.f, 0.55f, 0.20f, 0.45f, 260.f,  60.f,  120.f, -100.f },
		{ 50.f, 0.30f, 0.14f, 0.42f, 260.f,  60.f,  160.f, -135.f, 100.f },
		{ 15.f, 0.40f, 1.00f, 0.40f, 380.f, 180.f,   90.f, -1350.f, 0.f, 5, 50.f },
	};
	constexpr int32 ComboLength = 3;

	constexpr float WaveSpeed = 2200.f, WaveRange = 1500.f;
	const FVector WaveBox(20.f, 130.f, 60.f); // half size, X along the flight

	constexpr float FallGravity = 2.8f, RiseGravity = 2.2f; // heavier on the way down, so jumps feel snappy
	constexpr float LeapRise = 170.f, LeapTop = 330.f;      // the arena floor is at 0 and her centre stands at 90
	constexpr float ComboWindow = 0.6f;
	constexpr float LungeStart = 0.4f;  // share of the windup after which the step begins; it ends with the hit
	constexpr float ChainAt = 0.35f;    // share of a light attack's recovery after which the next blow flows out of it
	constexpr float WalkOffAt = 0.6f;   // the same for running on
	constexpr float AimRange = 650.f;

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

	// Average 1, slow at both ends: travel() in art/build_models.py is its integral.
	Burst = NewObject<UCurveFloat>(this);
	Burst->FloatCurve.AddKey(0.f, 0.6f);
	Burst->FloatCurve.AddKey(0.5f, 1.4f);
	Burst->FloatCurve.AddKey(1.f, 0.6f);
	bTurnsWithCamera = Character->bUseControllerRotationYaw;

	Character->JumpMaxCount = 2;
	UCharacterMovementComponent* Movement = Character->GetCharacterMovement();
	Movement->GravityScale = RiseGravity;
	Movement->JumpZVelocity = FMath::Sqrt(2.f * JumpHeight * -Movement->GetGravityZ());
	Movement->AirControl = 0.6f;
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
	for (int32 i = 0; i < 2; ++i)
	{
		if (CooldownLeft[i] <= 0.f) { continue; }
		CooldownLeft[i] = FMath::Max(0.f, CooldownLeft[i] - DeltaTime);
		if (CooldownLeft[i] <= 0.f && Health > 0.f) { OnSkillReady.Broadcast(CrescentIndex + i); }
	}
	UpdateMotion(DeltaTime); // before the input: a new motion only starts to move her in the next frame

	APlayerController* PC = Cast<APlayerController>(Character->GetController());
	if (PC && PC->IsLocalController())
	{
		if (!HudWidget.IsValid())
		{
			BuildHud();
		}
		ReadInput(*PC);
	}

	UpdateWave(DeltaTime);
	UpdateAttack(DeltaTime);
	UpdateLeap();
	UpdateScythe();
}

void ULyraCombatComponent::ReadInput(APlayerController& PC)
{
	// The cursor only shows while a menu is open; clicks belong to the menu then.
	if (PC.bShowMouseCursor || Health <= 0.f) { return; }

	if (PC.WasInputKeyJustPressed(EKeys::LeftMouseButton)) { LightAttack(); }
	if (PC.WasInputKeyJustPressed(EKeys::RightMouseButton)) { HeavyAttack(); }
	if (PC.WasInputKeyJustPressed(EKeys::E)) { Crescent(); }
	if (PC.WasInputKeyJustPressed(EKeys::R)) { HarvestMoon(); }
	if (PC.WasInputKeyJustPressed(EKeys::SpaceBar)) { Jump(); }
	if (PC.WasInputKeyJustPressed(EKeys::LeftShift)) { Dodge(); }
}

void ULyraCombatComponent::LightAttack() { TryAttack(NextCombo); }
void ULyraCombatComponent::HeavyAttack() { TryAttack(HeavyIndex); }
void ULyraCombatComponent::Crescent() { TryAttack(CrescentIndex); }
void ULyraCombatComponent::HarvestMoon() { TryAttack(HarvestIndex); }

void ULyraCombatComponent::TryAttack(int32 Index)
{
	if (!Character || Health <= 0.f || IsDodging() || GetCooldownLeft(Index) > 0.f) { return; }
	if (AttackIndex != INDEX_NONE)
	{
		// Pressed mid-swing: follows when this swing ends.
		QueuedAttack = Index;
		return;
	}
	StartAttack(Index);
}

void ULyraCombatComponent::Jump()
{
	if (!Character || Health <= 0.f || AttackIndex == HarvestIndex) { return; }
	if (MotionLeft > 0.f)
	{
		bJumpQueued = true; // the motion sets her whole velocity, a jump would be lost
		return;
	}
	if (IsAttacking() && HitsDone >= Attacks[AttackIndex].Hits) { EndAttack(); } // out of the follow-through
	Character->Jump();
}

void ULyraCombatComponent::Dodge()
{
	if (!Character || DodgeCooldownLeft > 0.f) { return; }

	// Dodge along the movement keys, or forward when standing still.
	const FVector Input = InputDirection();
	DodgeDirection = Input.IsNearlyZero() ? Character->GetActorForwardVector().GetSafeNormal2D() : Input;
	DodgeTimeLeft = DodgeDuration;
	DodgeCooldownLeft = DodgeCooldown;
	bJumpQueued = false;

	StartMotion(DodgeDirection, DodgeDistance, DodgeDuration, false);

	// Dodging cancels the attack and the combo. A skill that has not hit anything yet is not used up.
	if (AttackIndex >= CrescentIndex && HitsDone == 0) { CooldownLeft[AttackIndex - CrescentIndex] = 0.f; }
	EndAttack();
	QueuedAttack = INDEX_NONE;
	NextCombo = 0;
	OnDodgeStarted.Broadcast();
}

FVector ULyraCombatComponent::InputDirection() const
{
	return (MoveInput.IsNearlyZero() ? Character->GetLastMovementInputVector() : MoveInput).GetSafeNormal2D();
}

void ULyraCombatComponent::StartMotion(const FVector& Direction, float Distance, float Seconds, bool bEased)
{
	// A root motion source replaces her velocity inside the movement component. Setting Velocity from here does not work:
	// ground friction and MaxWalkSpeed eat it before she moves. It is swept, so walls and Stone Maw stop her, and it
	// carries her level through the air.
	UCharacterMovementComponent* Movement = Character->GetCharacterMovement();
	if (MotionLeft > 0.f) { Movement->RemoveRootMotionSourceByID(MotionId); }
	TSharedPtr<FRootMotionSource_ConstantForce> Motion = MakeShared<FRootMotionSource_ConstantForce>();
	Motion->InstanceName = TEXT("LyraMotion");
	Motion->AccumulateMode = ERootMotionAccumulateMode::Override;
	Motion->Priority = 10;
	Motion->Duration = Seconds;
	Motion->Force = Direction * (Distance / Seconds);
	if (bEased) { Motion->StrengthOverTime = Burst; }
	MotionId = Movement->ApplyRootMotionSource(Motion);
	MotionLeft = Seconds;
}

void ULyraCombatComponent::UpdateMotion(float DeltaTime)
{
	if (MotionLeft <= 0.f) { return; }
	const bool bDodge = IsDodging();
	MotionLeft -= DeltaTime;
	if (MotionLeft > UE_KINDA_SMALL_NUMBER)
	{
		if (bDodge) { DodgeTimeLeft = MotionLeft; }
		return;
	}
	MotionLeft = 0.f;
	DodgeTimeLeft = 0.f;

	// No sliding afterwards. Out of a dodge she runs on if a direction is held; after an attack's step her feet are planted.
	UCharacterMovementComponent* Movement = Character->GetCharacterMovement();
	Movement->RemoveRootMotionSourceByID(MotionId);
	const FVector Run = bDodge && Health > 0.f ? InputDirection() * Movement->MaxWalkSpeed : FVector::ZeroVector;
	Movement->Velocity = FVector(Run.X, Run.Y, 0.f);
	if (bJumpQueued)
	{
		bJumpQueued = false;
		Jump();
	}
}

FVector ULyraCombatComponent::FindAim(AActor*& OutTarget) const
{
	// The held direction, or where the camera looks.
	FVector Aim = MoveInput.GetSafeNormal2D();
	if (Aim.IsNearlyZero()) { Aim = FRotator(0.f, Character->GetControlRotation().Yaw, 0.f).Vector(); }

	// A close opponent draws the blow, unless she clearly attacks away from it.
	OutTarget = nullptr;
	const FVector Here = Character->GetActorLocation();
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(LyraAim), false, Character);
	TArray<FOverlapResult> Overlaps;
	GetWorld()->OverlapMultiByObjectType(Overlaps, Here, FQuat::Identity, FCollisionObjectQueryParams(ECC_Pawn), FCollisionShape::MakeSphere(AimRange), Params);
	double Nearest = TNumericLimits<double>::Max();
	for (const FOverlapResult& Overlap : Overlaps)
	{
		AActor* Other = Overlap.GetActor();
		if (!Other || Other == Character) { continue; }
		const FVector To = Other->GetActorLocation() - Here;
		if (To.SizeSquared2D() < Nearest && FVector::DotProduct(To.GetSafeNormal2D(), Aim) > -0.3)
		{
			Nearest = To.SizeSquared2D();
			OutTarget = Other;
		}
	}
	return OutTarget ? (OutTarget->GetActorLocation() - Here).GetSafeNormal2D() : Aim;
}

void ULyraCombatComponent::Lunge(float Seconds)
{
	AActor* Target = nullptr;
	const FVector Aim = FindAim(Target);
	float Distance = Attacks[AttackIndex].Travel;
	if (Target)
	{
		// Up to the body, never into it.
		const float Gap = FVector::Dist2D(Target->GetActorLocation(), Character->GetActorLocation()) - Target->GetSimpleCollisionRadius() - Character->GetSimpleCollisionRadius();
		Distance = FMath::Min(Distance, Gap - 20.f);
	}
	// Even without any way to go, this stops a run, so her feet stay where the clip puts them.
	StartMotion(Aim, FMath::Max(Distance, 0.f), Seconds, true);
}

void ULyraCombatComponent::StartAttack(int32 Index)
{
	AttackIndex = Index;
	QueuedAttack = INDEX_NONE;
	NextCombo = Index >= HeavyIndex ? 0 : (Index + 1) % ComboLength;
	AttackTime = 0.f;
	HitsDone = 0;
	bSwung = false;
	bLunged = false;
	Character->bUseControllerRotationYaw = bTurnsWithCamera && Index == HarvestIndex; // the others turn her themselves
	if (Index >= CrescentIndex) { CooldownLeft[Index - CrescentIndex] = GetCooldown(Index); }
	LeapHeight = FMath::Min(static_cast<float>(Character->GetActorLocation().Z) + LeapRise, LeapTop);
	OnAttackStarted.Broadcast(Index);
}

void ULyraCombatComponent::EndAttack()
{
	AttackIndex = INDEX_NONE;
	Character->bUseControllerRotationYaw = bTurnsWithCamera;
}

void ULyraCombatComponent::UpdateLeap()
{
	UCharacterMovementComponent* Movement = Character->GetCharacterMovement();
	Movement->GravityScale = Movement->Velocity.Z > 0.f ? RiseGravity : FallGravity;
	if (AttackIndex != HarvestIndex || IsDodging()) { return; }

	// Harvest Moon: up at the end of the windup, held there while she spins, down just before the last hit.
	const FLyraAttack& Attack = Attacks[HarvestIndex];
	const float LastHit = Attack.Windup + Attack.Active * (Attack.Hits - 0.5f) / Attack.Hits;
	if (AttackTime < Attack.Windup * 0.5f || HitsDone >= Attack.Hits) { return; }
	if (AttackTime < LastHit - 0.12f)
	{
		if (Movement->IsMovingOnGround()) { Movement->SetMovementMode(MOVE_Falling); }
		Movement->GravityScale = 0.f;
		Movement->Velocity.Z = FMath::Clamp((LeapHeight - Character->GetActorLocation().Z) * 10.f, -900.f, 900.f);
	}
	else if (Movement->IsFalling())
	{
		Movement->Velocity.Z = -2200.f;
	}
}

const FLyraAttack& ULyraCombatComponent::GetAttack(int32 Index)
{
	return Attacks[Index];
}

float ULyraCombatComponent::GetWindup(int32 Index)
{
	return Attacks[Index].Windup;
}

void ULyraCombatComponent::SetScytheVisible(bool bVisible)
{
	if (Scythe) { Scythe->SetVisibility(bVisible, true); }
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

	const int32 Index = AttackIndex;
	const FLyraAttack& Attack = Attacks[Index];
	AttackTime += DeltaTime;
	const float FirstHit = Attack.Windup + Attack.Active * 0.5f / Attack.Hits;
	if (Index != HarvestIndex && AttackTime < FirstHit)
	{
		AActor* Target = nullptr;
		const FRotator Aim(0.f, FindAim(Target).Rotation().Yaw, 0.f);
		Character->SetActorRotation(FMath::RInterpTo(Character->GetActorRotation(), Aim, DeltaTime, 18.f));
	}
	if (!bLunged && Attack.Travel > 0.f && AttackTime >= Attack.Windup * LungeStart)
	{
		bLunged = true;
		if (FirstHit - AttackTime > 0.02f) { Lunge(FirstHit - AttackTime); }
	}
	if (!bSwung && AttackTime >= Attack.Windup)
	{
		bSwung = true;
		OnSwing.Broadcast(Index);
	}
	while (HitsDone < Attack.Hits && AttackTime >= Attack.Windup + Attack.Active * (HitsDone + 0.5f) / Attack.Hits)
	{
		const int32 Hit = HitsDone++;
		if (Index == CrescentIndex)
		{
			LaunchWave();
			continue;
		}
		const bool bLast = Attack.Hits > 1 && HitsDone == Attack.Hits;
		const bool bLanded = ApplyHit(bLast ? Attack.LastDamage : Attack.Damage);
		if (bLanded && Index == HarvestIndex && Health > 0.f) { Health = FMath::Min(MaxHealth, Health + HarvestHeal); }
		OnStrike.Broadcast(Index, Hit, bLanded);
	}

	float Rest = 1.f;
	if (HitsDone >= Attack.Hits && Index != HarvestIndex)
	{
		if (QueuedAttack != INDEX_NONE) { Rest = Index < HeavyIndex ? ChainAt : 1.f; }
		else if (!MoveInput.IsNearlyZero()) { Rest = WalkOffAt; }
	}
	if (AttackTime >= Attack.Windup + Attack.Active + Attack.Recovery * Rest)
	{
		EndAttack();
		ComboTimeLeft = ComboWindow;
		const int32 Next = QueuedAttack;
		QueuedAttack = INDEX_NONE;
		if (Next != INDEX_NONE) { TryAttack(Next); } // a skill may be on cooldown by now
	}
}

void ULyraCombatComponent::LaunchWave()
{
	WaveDirection = Character->GetActorForwardVector().GetSafeNormal2D();
	WaveAt = Character->GetActorLocation();
	WaveLeft = WaveRange;
	OnWaveLaunched.Broadcast(WaveAt, WaveDirection * WaveSpeed, WaveRange / WaveSpeed);
}

void ULyraCombatComponent::UpdateWave(float DeltaTime)
{
	if (WaveLeft <= 0.f) { return; }

	// Swept from the last position, so a slow frame cannot carry it through anything.
	const FVector From = WaveAt;
	const float Step = FMath::Min(WaveSpeed * DeltaTime, WaveLeft);
	WaveAt += WaveDirection * Step;
	WaveLeft -= Step;
	if (bShowHitZones)
	{
#if ENABLE_DRAW_DEBUG
		DrawDebugBox(GetWorld(), WaveAt, WaveBox, WaveDirection.ToOrientationQuat(), FColor::Yellow, false, 0.3f);
#endif
	}

	FCollisionObjectQueryParams Targets;
	Targets.AddObjectTypesToQuery(ECC_Pawn);
	Targets.AddObjectTypesToQuery(ECC_WorldDynamic);
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(LyraWave), false, Character);
	TArray<FHitResult> Hits;
	GetWorld()->SweepMultiByObjectType(Hits, From, WaveAt, WaveDirection.ToOrientationQuat(), Targets, FCollisionShape::MakeBox(WaveBox), Params);
	for (const FHitResult& Hit : Hits)
	{
		AActor* Target = Hit.GetActor();
		if (!Target || UGameplayStatics::ApplyDamage(Target, Attacks[CrescentIndex].Damage, Character->GetController(), Character, UDamageType::StaticClass()) <= 0.f) { continue; }
		// It already touches a close target when it starts, and has no impact point then.
		const FVector At = Hit.bStartPenetrating ? From + WaveDirection * 60.f : FVector(Hit.ImpactPoint);
		WaveLeft = 0.f;
		OnWaveEnded.Broadcast(At, true);
		return;
	}

	FHitResult Wall;
	if (GetWorld()->LineTraceSingleByObjectType(Wall, From, WaveAt, FCollisionObjectQueryParams(ECC_WorldStatic), Params))
	{
		WaveAt = Wall.ImpactPoint;
		WaveLeft = 0.f;
	}
	if (WaveLeft <= 0.f) { OnWaveEnded.Broadcast(WaveAt, false); }
}

bool ULyraCombatComponent::ApplyHit(float Damage)
{
	const FLyraAttack& Attack = Attacks[AttackIndex];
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
		bHit |= UGameplayStatics::ApplyDamage(Target, Damage, Character->GetController(), Character, UDamageType::StaticClass()) > 0.f;
	}

	if (bShowHitZones)
	{
		DrawHitZone(Origin, bHit);
	}
	return bHit;
}

void ULyraCombatComponent::DrawHitZone(const FVector& Origin, bool bHit) const
{
#if ENABLE_DRAW_DEBUG
	const FLyraAttack& Attack = Attacks[AttackIndex];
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
	if (Health <= 0.f)
	{
		EndAttack();
		QueuedAttack = INDEX_NONE;
	}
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
	const FLyraAttack& Attack = Attacks[AttackIndex];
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

	// A skill tile: the bar fills up while it recharges and glows teal when it is ready.
	auto SkillTile = [Weak](const TCHAR* Key, const TCHAR* Name, int32 Index) -> TSharedRef<SWidget>
	{
		auto Left = [Weak, Index]() { return Weak.IsValid() ? Weak->GetCooldownLeft(Index) : 0.f; };
		return SNew(SBox)
			.WidthOverride(156.f)
			.HeightOverride(40.f)
			[
				SNew(SOverlay)
				+ SOverlay::Slot()
				[
					SNew(SProgressBar)
					.FillColorAndOpacity_Lambda([Left]() { return FSlateColor(Left() > 0.f ? FLinearColor(0.12f, 0.16f, 0.18f) : FLinearColor(0.02f, 0.42f, 0.40f)); })
					.Percent_Lambda([Weak, Left, Index]() -> TOptional<float>
					{
						const float Total = Weak.IsValid() ? Weak->GetCooldown(Index) : 0.f;
						return Total > 0.f ? 1.f - Left() / Total : 1.f;
					})
				]
				+ SOverlay::Slot().VAlign(VAlign_Center).Padding(10.f, 0.f)
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[
						SNew(STextBlock)
						.Text(FText::FromString(Key))
						.Font(FCoreStyle::GetDefaultFontStyle("Bold", 16))
						.ColorAndOpacity_Lambda([Left]() { return FSlateColor(Left() > 0.f ? FLinearColor(0.45f, 0.45f, 0.45f) : FLinearColor::White); })
					]
					+ SHorizontalBox::Slot().FillWidth(1.f).VAlign(VAlign_Center).Padding(8.f, 0.f)
					[
						SNew(STextBlock)
						.Text(FText::FromString(Name))
						.Font(FCoreStyle::GetDefaultFontStyle("Regular", 9))
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[
						SNew(STextBlock)
						.Text_Lambda([Left]() { return FText::FromString(Left() > 0.f ? FString::Printf(TEXT("%.1f"), Left()) : FString()); })
						.Font(FCoreStyle::GetDefaultFontStyle("Bold", 12))
					]
				]
			];
	};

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
					? FString::Printf(TEXT("Health %.0f / %.0f%s"), Weak->Health, Weak->MaxHealth, Weak->bGodMode ? TEXT("  GOD MODE") : TEXT(""))
					: FString());
			})
		]
		+ SVerticalBox::Slot()
		.AutoHeight()
		.HAlign(HAlign_Left)
		.Padding(30.f, 8.f, 0.f, 0.f)
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().Padding(0.f, 0.f, 8.f, 0.f)[SkillTile(TEXT("E"), TEXT("Crescent"), CrescentIndex)]
			+ SHorizontalBox::Slot().AutoWidth()[SkillTile(TEXT("R"), TEXT("Harvest Moon"), HarvestIndex)]
		]
		+ SVerticalBox::Slot()
		.AutoHeight()
		.HAlign(HAlign_Left)
		.Padding(30.f, 8.f, 0.f, 0.f)
		[
			SNew(STextBlock)
			.Text(FText::FromString(TEXT("LMB light   RMB heavy   Shift dash   Space jump (x2)   E / R skills")))
			.Font(FCoreStyle::GetDefaultFontStyle("Regular", 9))
			.ColorAndOpacity(FLinearColor(1.f, 1.f, 1.f, 0.75f))
			.ShadowOffset(FVector2D(1.f, 1.f))
			.ShadowColorAndOpacity(FLinearColor(0.f, 0.f, 0.f, 0.8f))
		];
	Viewport->AddViewportWidgetContent(HudWidget.ToSharedRef(), 10);
}
