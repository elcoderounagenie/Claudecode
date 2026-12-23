#include "ScytheCharacter.h"
#include "LyraCombatComponent.h"
#include "FightFx.h"
#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/InputComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "UObject/ConstructorHelpers.h"

namespace
{
	// Clips for attacks 0-3 of the LyraCombat plugin, and the clip second at which each swing begins (art/build_models.py).
	const TCHAR* const AttackClips[] = { TEXT("Attack1"), TEXT("Attack2"), TEXT("Attack3"), TEXT("Heavy") };
	constexpr float ClipWindup[] = { 5 / 30.f, 5 / 30.f, 6 / 30.f, 22 / 30.f };
}

AScytheCharacter::AScytheCharacter()
{
	PrimaryActorTick.bCanEverTick = true;
	GetCapsuleComponent()->InitCapsuleSize(35.f, 90.f);
	bUseControllerRotationYaw = true; // she always faces where the camera looks
	GetCharacterMovement()->MaxWalkSpeed = 600.f;

	USpringArmComponent* Arm = CreateDefaultSubobject<USpringArmComponent>(TEXT("CameraArm"));
	Arm->SetupAttachment(RootComponent);
	Arm->TargetArmLength = 320.f;
	Arm->SocketOffset = FVector(0, 60, 70); // above the right shoulder
	Arm->bUsePawnControlRotation = true;

	UCameraComponent* Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
	Camera->SetupAttachment(Arm, USpringArmComponent::SocketName);

	Combat = CreateDefaultSubobject<ULyraCombatComponent>(TEXT("Combat"));

	GetMesh()->SetRelativeLocation(FVector(0, 0, -90)); // the model faces +X with its feet at 0
	GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);

	// Placeholder shapes, hidden as soon as the Blender model has been imported.
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Sphere(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	auto AddPart = [this](const TCHAR* Name, UStaticMesh* Mesh, const FVector& Location, const FVector& Scale)
	{
		UStaticMeshComponent* Part = CreateDefaultSubobject<UStaticMeshComponent>(Name);
		Part->SetupAttachment(RootComponent);
		Part->SetStaticMesh(Mesh);
		Part->SetRelativeLocation(Location);
		Part->SetRelativeScale3D(Scale);
		Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Placeholder.Add(Part);
	};
	AddPart(TEXT("Body"), Cylinder.Object, FVector(0, 0, -20), FVector(0.5f, 0.5f, 1.4f));
	AddPart(TEXT("Head"), Sphere.Object, FVector(0, 0, 68), FVector(0.4f));
}

void AScytheCharacter::BeginPlay()
{
	Super::BeginPlay();
	Combat->OnAttackStarted.AddUObject(this, &AScytheCharacter::PlayAttack);
	Combat->OnDodgeStarted.AddUObject(this, &AScytheCharacter::PlayDodge);

	const bool bLoaded = Anims.Load(GetMesh(), TEXT("Lyra"), { TEXT("Idle"), TEXT("Run"), TEXT("CombatIdle"), TEXT("CombatRun"),
		TEXT("Attack1"), TEXT("Attack2"), TEXT("Attack3"), TEXT("Heavy"), TEXT("Dodge"),
		TEXT("Hurt"), TEXT("Death"), TEXT("Victory") });
	for (UStaticMeshComponent* Part : Placeholder)
	{
		Part->SetVisibility(!bLoaded);
	}
	Combat->SetScytheVisible(!bLoaded); // the model holds its own scythe
}

void AScytheCharacter::SetupPlayerInputComponent(UInputComponent* Input)
{
	Super::SetupPlayerInputComponent(Input);
	Input->BindAxisKey(EKeys::MouseX, this, &AScytheCharacter::Turn);
	Input->BindAxisKey(EKeys::MouseY, this, &AScytheCharacter::LookUp);
}

float AScytheCharacter::GetHealth() const
{
	return Combat->Health;
}

FVector AScytheCharacter::MoveInput() const
{
	const APlayerController* PC = Cast<APlayerController>(Controller);
	if (!PC || GetHealth() <= 0.f) return FVector::ZeroVector;

	auto Key = [PC](const FKey& K) { return PC->IsInputKeyDown(K) ? 1.f : 0.f; };
	const FVector Local(Key(EKeys::W) - Key(EKeys::S), Key(EKeys::D) - Key(EKeys::A), 0);
	return FRotator(0, PC->GetControlRotation().Yaw, 0).RotateVector(Local).GetSafeNormal();
}

void AScytheCharacter::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	const FVector Move = MoveInput();
	AddMovementInput(Move);
	Animate(Move, DeltaSeconds);
}

void AScytheCharacter::PlayAttack(int32 Index)
{
	FightFx::Slash(this, Index, ULyraCombatComponent::GetWindup(Index));
	FightFx::Sound(this, TEXT("S_Swing"));
	Anims.Play(AttackClips[Index], false);
	GetMesh()->SetPlayRate(ClipWindup[Index] / ULyraCombatComponent::GetWindup(Index)); // the clip swings when the hit does
}

void AScytheCharacter::PlayDodge()
{
	GetMesh()->SetPlayRate(FMath::Max(Anims.Play(TEXT("Dodge"), false), 0.1f) / Combat->DodgeDuration);
}

void AScytheCharacter::Celebrate()
{
	bVictorious = true;
	Anims.Play(TEXT("Victory"), false);
	GetMesh()->SetPlayRate(1.f);
}

void AScytheCharacter::Animate(const FVector& Move, float DeltaSeconds)
{
	const double Now = GetWorld()->GetTimeSeconds();
	const bool bMoving = !Move.IsNearlyZero();
	const bool bActing = Combat->IsAttacking() || Combat->IsDodging();
	const float Health = GetHealth();
	const bool bHurt = Health < LastHealth;
	LastHealth = Health;

	auto PlayOnce = [this](const TCHAR* Clip)
	{
		const float Length = Anims.Play(Clip, false);
		GetMesh()->SetPlayRate(1.f);
		return Length;
	};
	if (Health <= 0.f)
	{
		if (!bFallen) PlayOnce(TEXT("Death"));
		bFallen = true;
		return;
	}
	if (bVictorious)
	{
		if (!bMoving && !bActing) return; // holds the last pose
		bVictorious = false;
	}
	if (bHurt && !bActing && !bMoving) HurtEnds = Now + PlayOnce(TEXT("Hurt"));
	if (bHurt) CombatEnds = Now + 4;
	if (bMoving || bActing) HurtEnds = 0;
	if (bActing)
	{
		CombatEnds = Now + 4;
	}
	else if (Now >= HurtEnds)
	{
		const bool bInCombat = Now < CombatEnds;
		Anims.Play(bMoving ? (bInCombat ? TEXT("CombatRun") : TEXT("Run")) : (bInCombat ? TEXT("CombatIdle") : TEXT("Idle")), true);
		GetMesh()->SetPlayRate(1.f);
	}

	// Her body turns towards where she runs or dodges; attacks always face the camera direction.
	float Yaw = 0;
	if (Combat->IsDodging()) Yaw = Combat->GetDodgeDirection().Rotation().Yaw - GetActorRotation().Yaw;
	else if (!bActing && bMoving) Yaw = Move.Rotation().Yaw - GetActorRotation().Yaw;
	GetMesh()->SetRelativeRotation(FMath::RInterpTo(GetMesh()->GetRelativeRotation(), FRotator(0, Yaw, 0), DeltaSeconds, 14.f));
}
