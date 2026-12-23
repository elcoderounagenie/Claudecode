#include "ScytheCharacter.h"
#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/InputComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "DrawDebugHelpers.h"
#include "Engine/OverlapResult.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "UObject/ConstructorHelpers.h"

namespace
{
	struct FAttack
	{
		float Damage, Windup, Swing, Recover; // seconds
		float Range, HalfAngle;               // hit zone in front of her
		float FromYaw, ToYaw;                 // scythe sweep
	};

	// 0-2: light combo, 3: heavy. The third light hit is a full circle.
	const FAttack Attacks[] = {
		{ 20, 0.15f, 0.15f, 0.25f, 220,  70,  100, -100 },
		{ 20, 0.12f, 0.15f, 0.25f, 220,  70, -100,  100 },
		{ 35, 0.20f, 0.25f, 0.40f, 240, 180,  100, -260 },
		{ 50, 0.60f, 0.18f, 0.55f, 250,  70,  140,  -90 },
	};
	// The matching clips, and the clip second at which each swing begins (art/build_models.py).
	const TCHAR* const AttackClips[] = { TEXT("Attack1"), TEXT("Attack2"), TEXT("Attack3"), TEXT("Heavy") };
	constexpr float ClipWindup[] = { 5 / 30.f, 5 / 30.f, 6 / 30.f, 22 / 30.f };
	constexpr int32 LastLight = 2;
	constexpr int32 Heavy = 3;

	constexpr float WalkSpeed = 600.f;
	constexpr float AttackWalkSpeed = 200.f;
	constexpr float DodgeSpeed = 1400.f;
	constexpr float DodgeTime = 0.3f;
	constexpr float DodgeCooldown = 0.35f;

	constexpr float RestPitch = 65.f, RestYaw = 40.f, SwingPitch = -5.f;
}

AScytheCharacter::AScytheCharacter()
{
	PrimaryActorTick.bCanEverTick = true;
	GetCapsuleComponent()->InitCapsuleSize(35.f, 90.f);
	bUseControllerRotationYaw = true; // she always faces where the camera looks
	GetCharacterMovement()->MaxWalkSpeed = WalkSpeed;

	USpringArmComponent* Arm = CreateDefaultSubobject<USpringArmComponent>(TEXT("CameraArm"));
	Arm->SetupAttachment(RootComponent);
	Arm->TargetArmLength = 320.f;
	Arm->SocketOffset = FVector(0, 60, 70); // above the right shoulder
	Arm->bUsePawnControlRotation = true;

	UCameraComponent* Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
	Camera->SetupAttachment(Arm, USpringArmComponent::SocketName);

	ScythePivot = CreateDefaultSubobject<USceneComponent>(TEXT("ScythePivot"));
	ScythePivot->SetupAttachment(RootComponent);
	ScythePivot->SetRelativeLocation(FVector(15, 20, 10));

	GetMesh()->SetRelativeLocation(FVector(0, 0, -90)); // the model faces +X with its feet at 0
	GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);

	// Placeholder shapes, hidden as soon as the Blender model has been imported.
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Sphere(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
	auto AddPart = [this](const TCHAR* Name, USceneComponent* Parent, UStaticMesh* Mesh, const FVector& Location, const FRotator& Rotation, const FVector& Scale)
	{
		UStaticMeshComponent* Part = CreateDefaultSubobject<UStaticMeshComponent>(Name);
		Part->SetupAttachment(Parent);
		Part->SetStaticMesh(Mesh);
		Part->SetRelativeLocationAndRotation(Location, Rotation);
		Part->SetRelativeScale3D(Scale);
		Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Placeholder.Add(Part);
		return Part;
	};
	AddPart(TEXT("Body"), RootComponent, Cylinder.Object, FVector(0, 0, -20), FRotator::ZeroRotator, FVector(0.5f, 0.5f, 1.4f));
	AddPart(TEXT("Head"), RootComponent, Sphere.Object, FVector(0, 0, 68), FRotator::ZeroRotator, FVector(0.4f));

	// The shaft runs along the pivot's X axis; the blade curves off its tip to the left.
	Shaft = AddPart(TEXT("Shaft"), ScythePivot, Cylinder.Object, FVector(60, 0, 0), FRotator(90, 0, 0), FVector(0.05f, 0.05f, 1.7f));
	Blade.Add(AddPart(TEXT("Blade1"), ScythePivot, Cube.Object, FVector(143, -15, 0), FRotator(0, -95, 0), FVector(0.38f, 0.12f, 0.03f)));
	Blade.Add(AddPart(TEXT("Blade2"), ScythePivot, Cube.Object, FVector(136, -48, 0), FRotator(0, -110, 0), FVector(0.38f, 0.09f, 0.03f)));
	Blade.Add(AddPart(TEXT("Blade3"), ScythePivot, Cube.Object, FVector(120, -76, 0), FRotator(0, -130, 0), FVector(0.34f, 0.05f, 0.03f)));
}

void AScytheCharacter::BeginPlay()
{
	Super::BeginPlay();
	Shaft->CreateAndSetMaterialInstanceDynamic(0)->SetVectorParameterValue(TEXT("Color"), FLinearColor(0.03f, 0.03f, 0.04f));
	for (UStaticMeshComponent* Piece : Blade)
	{
		Piece->CreateAndSetMaterialInstanceDynamic(0)->SetVectorParameterValue(TEXT("Color"), FLinearColor(0.f, 0.9f, 0.8f));
	}
	PoseScythe(RestPitch, RestYaw);

	const bool bLoaded = Anims.Load(GetMesh(), TEXT("Lyra"), { TEXT("Idle"), TEXT("Run"), TEXT("CombatIdle"), TEXT("CombatRun"),
		TEXT("Attack1"), TEXT("Attack2"), TEXT("Attack3"), TEXT("Heavy"), TEXT("Dodge") });
	for (UStaticMeshComponent* Part : Placeholder)
	{
		Part->SetVisibility(!bLoaded);
	}
}

void AScytheCharacter::SetupPlayerInputComponent(UInputComponent* Input)
{
	Super::SetupPlayerInputComponent(Input);
	Input->BindAxisKey(EKeys::MouseX, this, &AScytheCharacter::Turn);
	Input->BindAxisKey(EKeys::MouseY, this, &AScytheCharacter::LookUp);
	Input->BindKey(EKeys::LeftMouseButton, IE_Pressed, this, &AScytheCharacter::LightAttack);
	Input->BindKey(EKeys::RightMouseButton, IE_Pressed, this, &AScytheCharacter::HeavyAttack);
	Input->BindKey(EKeys::SpaceBar, IE_Pressed, this, &AScytheCharacter::Dodge);
}

bool AScytheCharacter::CanAct() const
{
	// The cursor is only visible while a menu is open; clicks belong to the menu then.
	const APlayerController* PC = Cast<APlayerController>(Controller);
	return PC && !PC->bShowMouseCursor && Health > 0.f;
}

FVector AScytheCharacter::MoveInput() const
{
	const APlayerController* PC = Cast<APlayerController>(Controller);
	if (!PC || Health <= 0.f) return FVector::ZeroVector;

	auto Key = [PC](const FKey& K) { return PC->IsInputKeyDown(K) ? 1.f : 0.f; };
	const FVector Local(Key(EKeys::W) - Key(EKeys::S), Key(EKeys::D) - Key(EKeys::A), 0);
	return FRotator(0, PC->GetControlRotation().Yaw, 0).RotateVector(Local).GetSafeNormal();
}

void AScytheCharacter::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	ActionTime += DeltaSeconds;
	Animate(DeltaSeconds);

	if (Action == EAction::Dodge)
	{
		AddMovementInput(DodgeDirection);
		if (ActionTime >= DodgeTime)
		{
			DodgeReadyAt = GetWorld()->GetTimeSeconds() + DodgeCooldown;
			EndAction();
			GetCharacterMovement()->Velocity = GetCharacterMovement()->Velocity.GetClampedToMaxSize(WalkSpeed); // no slide
		}
		return;
	}

	AddMovementInput(MoveInput());
	if (Action == EAction::Attack) TickAttack();
}

void AScytheCharacter::LightAttack()
{
	if (!CanAct()) return;
	if (Action == EAction::None) StartAttack(0);
	else if (Action == EAction::Attack && AttackIndex < LastLight) bNextQueued = true;
}

void AScytheCharacter::HeavyAttack()
{
	if (CanAct() && Action == EAction::None) StartAttack(Heavy);
}

void AScytheCharacter::Dodge()
{
	// A dodge may cancel an attack. She cannot be hurt until it ends (see TakeDamage).
	if (!CanAct() || Action == EAction::Dodge || GetWorld()->GetTimeSeconds() < DodgeReadyAt) return;

	EndAction();
	Action = EAction::Dodge;
	ActionTime = 0.f;
	DodgeDirection = MoveInput();
	if (DodgeDirection.IsNearlyZero()) DodgeDirection = -GetActorForwardVector(); // no key held: hop back
	GetCharacterMovement()->MaxWalkSpeed = DodgeSpeed;
	GetCharacterMovement()->Velocity = DodgeDirection * DodgeSpeed;
	GetMesh()->SetPlayRate(FMath::Max(Anims.Play(TEXT("Dodge"), false), 0.1f) / DodgeTime);
}

void AScytheCharacter::StartAttack(int32 Index)
{
	Action = EAction::Attack;
	ActionTime = 0.f;
	AttackIndex = Index;
	bHitDone = false;
	bNextQueued = false;
	StartPitch = PosePitch;
	StartYaw = FRotator::NormalizeAxis(PoseYaw);
	GetCharacterMovement()->MaxWalkSpeed = AttackWalkSpeed;
	Anims.Play(AttackClips[Index], false);
	GetMesh()->SetPlayRate(ClipWindup[Index] / Attacks[Index].Windup); // the blade lands when the damage does
}

void AScytheCharacter::TickAttack()
{
	const FAttack& A = Attacks[AttackIndex];
	if (ActionTime < A.Windup)
	{
		const float Alpha = ActionTime / A.Windup;
		PoseScythe(FMath::Lerp(StartPitch, SwingPitch, Alpha), FMath::Lerp(StartYaw, A.FromYaw, Alpha));
		return;
	}

	if (!bHitDone)
	{
		bHitDone = true;
		Hit();
	}

	const float SwingTime = ActionTime - A.Windup;
	if (SwingTime < A.Swing)
	{
		PoseScythe(SwingPitch, FMath::Lerp(A.FromYaw, A.ToYaw, SwingTime / A.Swing));
		return;
	}

	PoseScythe(SwingPitch, A.ToYaw);
	if (bNextQueued)
	{
		StartAttack(AttackIndex + 1);
		return;
	}

	const float RecoverTime = SwingTime - A.Swing;
	if (RecoverTime >= A.Recover)
	{
		EndAction();
		return;
	}
	const float Alpha = RecoverTime / A.Recover;
	const float NearestRest = RestYaw + 360.f * FMath::RoundToFloat((A.ToYaw - RestYaw) / 360.f);
	PoseScythe(FMath::Lerp(SwingPitch, RestPitch, Alpha), FMath::Lerp(A.ToYaw, NearestRest, Alpha));
}

void AScytheCharacter::Hit()
{
	const FAttack& A = Attacks[AttackIndex];
	const FVector Origin = GetActorLocation();
	const FVector Forward = GetActorForwardVector();
	const float MinDot = FMath::Cos(FMath::DegreesToRadians(A.HalfAngle));

	TArray<FOverlapResult> Overlaps;
	FCollisionQueryParams Params;
	Params.AddIgnoredActor(this);
	GetWorld()->OverlapMultiByObjectType(Overlaps, Origin, FQuat::Identity,
		FCollisionObjectQueryParams(ECC_Pawn), FCollisionShape::MakeSphere(A.Range), Params);

	TSet<AActor*> Targets; // one hit per actor, however many components overlap
	for (const FOverlapResult& Overlap : Overlaps)
	{
		AActor* Target = Overlap.GetActor();
		if (Target && FVector::DotProduct(Forward, (Target->GetActorLocation() - Origin).GetSafeNormal2D()) >= MinDot - KINDA_SMALL_NUMBER)
		{
			Targets.Add(Target);
		}
	}
	for (AActor* Target : Targets)
	{
		UGameplayStatics::ApplyDamage(Target, A.Damage, Controller, this, nullptr);
	}

	if (bShowHitZones)
	{
		const FColor Color = Targets.Num() > 0 ? FColor::Red : FColor::Yellow;
		constexpr int32 Steps = 24;
		FVector Previous = Origin;
		for (int32 i = 0; i <= Steps; ++i)
		{
			const float Angle = FMath::Lerp(-A.HalfAngle, A.HalfAngle, float(i) / Steps);
			const FVector Point = Origin + Forward.RotateAngleAxis(Angle, FVector::UpVector) * A.Range;
			DrawDebugLine(GetWorld(), Previous, Point, Color, false, 0.6f, 0, 3.f);
			Previous = Point;
		}
		DrawDebugLine(GetWorld(), Previous, Origin, Color, false, 0.6f, 0, 3.f);
	}
}

void AScytheCharacter::EndAction()
{
	Action = EAction::None;
	bNextQueued = false;
	GetCharacterMovement()->MaxWalkSpeed = WalkSpeed;
	PoseScythe(RestPitch, RestYaw);
}

void AScytheCharacter::Animate(float DeltaSeconds)
{
	const double Now = GetWorld()->GetTimeSeconds();
	const FVector Move = MoveInput();
	const bool bMoving = !Move.IsNearlyZero();
	if (Action != EAction::None)
	{
		CombatEnds = Now + 4;
	}
	else
	{
		const bool bCombat = Now < CombatEnds;
		Anims.Play(bMoving ? (bCombat ? TEXT("CombatRun") : TEXT("Run")) : (bCombat ? TEXT("CombatIdle") : TEXT("Idle")), true);
		GetMesh()->SetPlayRate(1.f);
	}

	// Her body turns towards where she runs or dodges; attacks always face the camera direction.
	float Yaw = 0;
	if (Action == EAction::Dodge) Yaw = DodgeDirection.Rotation().Yaw - GetActorRotation().Yaw;
	else if (Action == EAction::None && bMoving) Yaw = Move.Rotation().Yaw - GetActorRotation().Yaw;
	GetMesh()->SetRelativeRotation(FMath::RInterpTo(GetMesh()->GetRelativeRotation(), FRotator(0, Yaw, 0), DeltaSeconds, 14.f));
}

void AScytheCharacter::PoseScythe(float Pitch, float Yaw)
{
	PosePitch = Pitch;
	PoseYaw = Yaw;
	ScythePivot->SetRelativeRotation(FRotator(Pitch, Yaw, 0));
}

float AScytheCharacter::TakeDamage(float Damage, const FDamageEvent& Event, AController* EventInstigator, AActor* Causer)
{
	if (bInvincible || Action == EAction::Dodge || Health <= 0.f) return 0.f;
	const float Taken = Super::TakeDamage(Damage, Event, EventInstigator, Causer);
	Health = FMath::Max(0.f, Health - Taken);
	return Taken;
}
