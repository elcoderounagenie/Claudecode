#include "ScytheCharacter.h"
#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/InputComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "UObject/ConstructorHelpers.h"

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

	GetMesh()->SetRelativeLocation(FVector(0, 0, -90)); // the model faces +X with its feet at 0
	GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);

	// Placeholder body, hidden as soon as the Blender model has been imported.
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
	Input->BindKey(EKeys::LeftMouseButton, IE_Pressed, this, &AScytheCharacter::Attack);
	Input->BindKey(EKeys::RightMouseButton, IE_Pressed, this, &AScytheCharacter::Heavy);
	Input->BindKey(EKeys::SpaceBar, IE_Pressed, this, &AScytheCharacter::Dodge);
}

void AScytheCharacter::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	const APlayerController* PC = Cast<APlayerController>(Controller);
	if (!PC) return;

	const float Forward = PC->IsInputKeyDown(EKeys::W) - PC->IsInputKeyDown(EKeys::S);
	const float Right = PC->IsInputKeyDown(EKeys::D) - PC->IsInputKeyDown(EKeys::A);
	const FRotationMatrix Yaw(FRotator(0, PC->GetControlRotation().Yaw, 0));
	AddMovementInput(Yaw.GetUnitAxis(EAxis::X), Forward);
	AddMovementInput(Yaw.GetUnitAxis(EAxis::Y), Right);
	Animate(FVector(Forward, Right, 0), DeltaSeconds);
}

void AScytheCharacter::Attack()
{
	const double Now = GetWorld()->GetTimeSeconds();
	if (Now < ActionEnds) return;
	if (Now > ActionEnds + 0.6) Combo = 0; // waited too long: start over
	static const FName Clips[] = { TEXT("Attack1"), TEXT("Attack2"), TEXT("Attack3") };
	Act(Clips[Combo]);
	Combo = (Combo + 1) % 3;
}

void AScytheCharacter::Act(FName Clip)
{
	const double Now = GetWorld()->GetTimeSeconds();
	if (Now < ActionEnds) return;
	ActionEnds = Now + Anims.Play(Clip, false);
	CombatEnds = ActionEnds + 4;
}

void AScytheCharacter::Animate(const FVector& MoveDirection, float DeltaSeconds)
{
	const double Now = GetWorld()->GetTimeSeconds();
	const bool bActing = Now < ActionEnds;
	const bool bMoving = !MoveDirection.IsNearlyZero();
	if (!bActing)
	{
		const bool bCombat = Now < CombatEnds;
		Anims.Play(bMoving ? (bCombat ? TEXT("CombatRun") : TEXT("Run")) : (bCombat ? TEXT("CombatIdle") : TEXT("Idle")), true);
	}

	// Her body turns towards where she runs; attacks always face the camera direction.
	const FRotator Target(0, bMoving && !bActing ? MoveDirection.Rotation().Yaw : 0.f, 0);
	GetMesh()->SetRelativeRotation(FMath::RInterpTo(GetMesh()->GetRelativeRotation(), Target, DeltaSeconds, 14.f));
}
