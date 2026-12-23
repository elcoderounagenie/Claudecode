#include "ScytheCharacter.h"
#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/InputComponent.h"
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

	// Placeholder body until the Blender model arrives in Part 5.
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
	};
	AddPart(TEXT("Body"), Cylinder.Object, FVector(0, 0, -20), FVector(0.5f, 0.5f, 1.4f));
	AddPart(TEXT("Head"), Sphere.Object, FVector(0, 0, 68), FVector(0.4f));
}

void AScytheCharacter::SetupPlayerInputComponent(UInputComponent* Input)
{
	Super::SetupPlayerInputComponent(Input);
	Input->BindAxisKey(EKeys::MouseX, this, &AScytheCharacter::Turn);
	Input->BindAxisKey(EKeys::MouseY, this, &AScytheCharacter::LookUp);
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
}
