#include "LyraTrainingDummy.h"

#include "Camera/PlayerCameraManager.h"
#include "Components/StaticMeshComponent.h"
#include "Components/TextRenderComponent.h"
#include "Engine/DamageEvents.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "Kismet/GameplayStatics.h"
#include "TimerManager.h"
#include "UObject/ConstructorHelpers.h"

ALyraTrainingDummy::ALyraTrainingDummy()
{
	PrimaryActorTick.bCanEverTick = true;

	Body = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Body"));
	SetRootComponent(Body);
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	Body->SetStaticMesh(Cylinder.Object);
	Body->SetRelativeScale3D(FVector(0.7f, 0.7f, 1.8f));
	Body->SetCollisionProfileName(TEXT("BlockAllDynamic"));

	Label = CreateDefaultSubobject<UTextRenderComponent>(TEXT("Label"));
	Label->SetupAttachment(Body);
	Label->SetUsingAbsoluteScale(true);
	Label->SetRelativeLocation(FVector(0.f, 0.f, 70.f));
	Label->SetHorizontalAlignment(EHTA_Center);
	Label->SetWorldSize(30.f);
}

void ALyraTrainingDummy::BeginPlay()
{
	Super::BeginPlay();
	ResetHealth();
}

void ALyraTrainingDummy::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	if (const APlayerCameraManager* Camera = UGameplayStatics::GetPlayerCameraManager(this, 0))
	{
		const FVector ToCamera = Camera->GetCameraLocation() - Label->GetComponentLocation();
		Label->SetWorldRotation(FRotator(0.f, ToCamera.Rotation().Yaw, 0.f));
	}
}

float ALyraTrainingDummy::TakeDamage(float DamageAmount, const FDamageEvent& DamageEvent, AController* EventInstigator, AActor* DamageCauser)
{
	const float Damage = Super::TakeDamage(DamageAmount, DamageEvent, EventInstigator, DamageCauser);
	if (Damage <= 0.f || Health <= 0.f) { return 0.f; }

	Health = FMath::Max(0.f, Health - Damage);
	UpdateLabel();
	if (Health <= 0.f)
	{
		GetWorldTimerManager().SetTimer(ResetTimer, this, &ALyraTrainingDummy::ResetHealth, 2.f, false);
	}
	return Damage;
}

void ALyraTrainingDummy::ResetHealth()
{
	Health = MaxHealth;
	UpdateLabel();
}

void ALyraTrainingDummy::UpdateLabel()
{
	Label->SetText(FText::FromString(FString::Printf(TEXT("%.0f / %.0f"), Health, MaxHealth)));
}
