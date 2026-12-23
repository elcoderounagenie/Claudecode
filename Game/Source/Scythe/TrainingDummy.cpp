#include "TrainingDummy.h"
#include "Components/CapsuleComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "TimerManager.h"
#include "UObject/ConstructorHelpers.h"

ATrainingDummy::ATrainingDummy()
{
	UCapsuleComponent* Capsule = CreateDefaultSubobject<UCapsuleComponent>(TEXT("Capsule"));
	Capsule->InitCapsuleSize(40.f, 95.f);
	Capsule->SetCollisionProfileName(TEXT("Pawn"));
	Capsule->SetCollisionResponseToChannel(ECC_Camera, ECR_Ignore);
	SetRootComponent(Capsule);

	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	Body = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Body"));
	Body->SetupAttachment(Capsule);
	Body->SetStaticMesh(Cylinder.Object);
	Body->SetRelativeScale3D(FVector(0.7f, 0.7f, 1.9f));
	Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
}

void ATrainingDummy::BeginPlay()
{
	Super::BeginPlay();
	Body->CreateAndSetMaterialInstanceDynamic(0);
	ShowNormalColor();
}

float ATrainingDummy::TakeDamage(float Damage, const FDamageEvent& Event, AController* EventInstigator, AActor* Causer)
{
	if (Health <= 0.f) return 0.f;
	const float Taken = Super::TakeDamage(Damage, Event, EventInstigator, Causer);
	Health = FMath::Max(0.f, Health - Taken);

	SetColor(FLinearColor(1.f, 0.05f, 0.02f));
	GetWorldTimerManager().SetTimer(FlashTimer, this, &ATrainingDummy::ShowNormalColor, 0.12f);
	if (Health <= 0.f)
	{
		Body->SetRelativeLocationAndRotation(FVector(0, 0, -60), FRotator(90, 0, 0));
		GetWorldTimerManager().SetTimer(StandUpTimer, this, &ATrainingDummy::StandUp, 2.f);
	}
	return Taken;
}

void ATrainingDummy::StandUp()
{
	Health = MaxHealth;
	Body->SetRelativeLocationAndRotation(FVector::ZeroVector, FRotator::ZeroRotator);
}

void ATrainingDummy::ShowNormalColor()
{
	SetColor(FLinearColor(0.45f, 0.28f, 0.12f));
}

void ATrainingDummy::SetColor(const FLinearColor& Color)
{
	if (UMaterialInstanceDynamic* Material = Cast<UMaterialInstanceDynamic>(Body->GetMaterial(0)))
	{
		Material->SetVectorParameterValue(TEXT("Color"), Color);
	}
}
