#include "StoneMaw.h"
#include "FightFx.h"
#include "Components/CapsuleComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/DamageEvents.h"
#include "Engine/StaticMesh.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "UObject/ConstructorHelpers.h"

// Attack timings are clip seconds, taken from the keyframes in art/build_models.py (30 fps).
static constexpr float PawHit = 0.8f, PawEnd = 1.6f;
static constexpr float SlamHit = 1.5f, SlamEnd = 2.5f;
static constexpr float DashStart = 0.7f, DashStop = 1.3f, DashEnd = 1.8f;

static constexpr float PawReach = 200.f, PawRadius = 190.f, PawDamage = 15.f;
static constexpr float SlamReach = 190.f, SlamRadius = 420.f, SlamDamage = 30.f;
static constexpr float DashSpeed = 1700.f, DashRadius = 230.f, DashDamage = 20.f;

static constexpr float ChaseSpeed = 330.f, TurnSpeed = 130.f;
static constexpr float HalfHeight = 255.f;
static constexpr float RoamRadius = 1250.f; // keeps the body clear of the columns
static constexpr float HeavyDamage = 50.f;

AStoneMaw::AStoneMaw()
{
	PrimaryActorTick.bCanEverTick = true;
	GetCapsuleComponent()->InitCapsuleSize(150.f, HalfHeight);
	GetMesh()->SetRelativeLocation(FVector(0, 0, -HalfHeight)); // the model faces +X with its feet at 0
	GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);

	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Sphere(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cone(TEXT("/Engine/BasicShapes/Cone.Cone"));

	Puppet = CreateDefaultSubobject<USceneComponent>(TEXT("Puppet"));
	Puppet->SetupAttachment(RootComponent);
	Puppet->SetRelativeLocation(FVector(0, 0, -HalfHeight));
	auto AddBody = [this](const TCHAR* Name, UStaticMesh* Mesh, const FVector& Location, const FVector& Scale)
	{
		PuppetParts.Add(AddPart(Name, Puppet, Mesh, Location, Scale));
	};
	AddBody(TEXT("LegL"), Cube.Object, FVector(0, -65, 95), FVector(0.8f, 0.7f, 1.9f));
	AddBody(TEXT("LegR"), Cube.Object, FVector(0, 65, 95), FVector(0.8f, 0.7f, 1.9f));
	AddBody(TEXT("Torso"), Cube.Object, FVector(0, 0, 290), FVector(1.5f, 2.2f, 2.0f));
	AddBody(TEXT("ArmL"), Cube.Object, FVector(50, -150, 230), FVector(0.7f, 0.6f, 2.4f));
	AddBody(TEXT("ArmR"), Cube.Object, FVector(50, 150, 230), FVector(0.7f, 0.6f, 2.4f));
	AddBody(TEXT("Head"), Cube.Object, FVector(70, 0, 430), FVector(1.1f, 1.0f, 0.9f));
	AddBody(TEXT("HornL"), Cone.Object, FVector(70, -45, 505), FVector(0.3f, 0.3f, 0.7f));
	AddBody(TEXT("HornR"), Cone.Object, FVector(70, 45, 505), FVector(0.3f, 0.3f, 0.7f));
	AddBody(TEXT("Core"), Sphere.Object, FVector(75, 0, 300), FVector(0.6f)); // last: BeginPlay colours it

	CoreLight = CreateDefaultSubobject<UPointLightComponent>(TEXT("CoreLight"));
	CoreLight->SetupAttachment(RootComponent);
	CoreLight->SetRelativeLocation(FVector(170, 0, 300 - HalfHeight));
	CoreLight->SetLightColor(FLinearColor(1.f, 0.35f, 0.05f));
	CoreLight->SetCastShadows(false);

	// Ground warnings. They sit just above the floor and only show while an attack winds up.
	const float Floor = -HalfHeight + 2;
	SlamZone = AddPart(TEXT("SlamZone"), RootComponent, Cylinder.Object, FVector(SlamReach, 0, Floor), FVector(SlamRadius / 50, SlamRadius / 50, 0.02f));
	SlamFill = AddPart(TEXT("SlamFill"), RootComponent, Cylinder.Object, FVector(SlamReach, 0, Floor + 1), FVector(0.02f));
	const float Length = DashSpeed * (DashStop - DashStart) + DashRadius;
	DashZone = AddPart(TEXT("DashZone"), RootComponent, Cube.Object, FVector(Length / 2, 0, Floor), FVector(Length / 100, 3.f, 0.02f));
}

UStaticMeshComponent* AStoneMaw::AddPart(const TCHAR* Name, USceneComponent* Parent, UStaticMesh* Mesh, const FVector& Location, const FVector& Scale)
{
	UStaticMeshComponent* Part = CreateDefaultSubobject<UStaticMeshComponent>(Name);
	Part->SetupAttachment(Parent);
	Part->SetStaticMesh(Mesh);
	Part->SetRelativeLocation(Location);
	Part->SetRelativeScale3D(Scale);
	Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	return Part;
}

void AStoneMaw::BeginPlay()
{
	Super::BeginPlay();
	const bool bLoaded = Anims.Load(GetMesh(), TEXT("StoneMaw"), { TEXT("Idle"), TEXT("Walk"), TEXT("PawStrike"), TEXT("GroundSlam"), TEXT("Dash"), TEXT("Death") });

	auto Paint = [](UStaticMeshComponent* Part, const FLinearColor& Color)
	{
		if (UMaterialInstanceDynamic* Material = Part->CreateAndSetMaterialInstanceDynamic(0))
		{
			Material->SetVectorParameterValue(TEXT("Color"), Color);
		}
	};
	for (UStaticMeshComponent* Part : PuppetParts)
	{
		Paint(Part, Part == PuppetParts.Last() ? FLinearColor(1.f, 0.3f, 0.02f) : FLinearColor(0.2f, 0.18f, 0.17f));
		Part->SetVisibility(!bLoaded);
	}
	Paint(SlamZone, FLinearColor(0.35f, 0.02f, 0.01f));
	Paint(SlamFill, FLinearColor(1.f, 0.15f, 0.02f));
	Paint(DashZone, FLinearColor(0.7f, 0.06f, 0.01f));
	ShowZones(0);
	Play(TEXT("Idle"), true);
}

void AStoneMaw::Play(FName Clip, bool bLoop)
{
	Anims.Play(Clip, bLoop);
	GetMesh()->SetPlayRate(Attack == EMawAttack::None ? Rate() : AttackRate);
}

void AStoneMaw::Pose(float Pitch, float DeltaSeconds)
{
	// Negative pitch tips the shapes forward.
	Puppet->SetRelativeRotation(FMath::RInterpTo(Puppet->GetRelativeRotation(), FRotator(Pitch, 0, 0), DeltaSeconds, 8.f));
}

float AStoneMaw::TakeDamage(float Damage, const FDamageEvent& Event, AController* EventInstigator, AActor* Causer)
{
	if (IsDead()) return 0;
	const float Taken = Super::TakeDamage(Damage, Event, EventInstigator, Causer);
	if (Taken <= 0) return 0;
	if (Taken >= HeavyDamage) LastHeavyHit = GetWorld()->GetTimeSeconds();
	FightFx::Sound(this, TEXT("S_Hit"));
	SetHealth(Health - Taken);
	return Taken;
}

void AStoneMaw::SetHealth(float NewHealth)
{
	if (IsDead()) return;
	Health = FMath::Clamp(NewHealth, 0.f, MaxHealth);
	if (!IsDead()) return;

	Attack = EMawAttack::None;
	ShowZones(0);
	GetCapsuleComponent()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Anims.Play(TEXT("Death"), false);
	GetMesh()->SetPlayRate(1.f);
}

void AStoneMaw::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	CoreLight->SetIntensity(IsDead() ? 0.f : IsEnraged() ? 25000.f : 8000.f);
	if (IsDead())
	{
		Pose(-80, DeltaSeconds);
	}
	else if (Attack != EMawAttack::None)
	{
		TickAttack(DeltaSeconds);
	}
	else if (bFighting)
	{
		Chase(DeltaSeconds);
	}
	else
	{
		Pose(0, DeltaSeconds);
		Play(TEXT("Idle"), true);
	}
}

void AStoneMaw::Chase(float DeltaSeconds)
{
	const APawn* Target = UGameplayStatics::GetPlayerPawn(this, 0);
	if (!Target) return;

	const FVector ToTarget = Target->GetActorLocation() - GetActorLocation();
	const float Distance = ToTarget.Size2D();
	const FRotator Wanted(0, ToTarget.Rotation().Yaw, 0);
	SetActorRotation(FMath::RInterpConstantTo(GetActorRotation(), Wanted, DeltaSeconds, TurnSpeed * Rate()));
	const float Off = FMath::Abs(FMath::FindDeltaAngleDegrees(GetActorRotation().Yaw, Wanted.Yaw));
	Pose(0, DeltaSeconds);

	Cooldown -= DeltaSeconds * Rate();
	if (Cooldown <= 0 && Off < 20)
	{
		// The slam also reaches her at the wall, where the body itself cannot go.
		const bool bAtEdge = GetActorLocation().Size2D() > RoamRadius - 20;
		if (Distance < 340)
		{
			StartAttack(++CloseAttacks % 3 == 0 ? EMawAttack::Slam : EMawAttack::Paw);
			return;
		}
		if (bAtEdge && Distance < SlamReach + SlamRadius)
		{
			StartAttack(EMawAttack::Slam);
			return;
		}
		if (Distance > 650 && Distance < 1200)
		{
			StartAttack(EMawAttack::Dash);
			return;
		}
	}

	const bool bWalk = Distance > 280;
	if (bWalk) Move(GetActorForwardVector() * ChaseSpeed * Rate() * DeltaSeconds);
	Play(bWalk ? TEXT("Walk") : TEXT("Idle"), true);
}

void AStoneMaw::StartAttack(EMawAttack NewAttack)
{
	Attack = NewAttack;
	AttackTime = 0;
	AttackRate = Rate();
	bHitDone = false;
	Play(Attack == EMawAttack::Paw ? TEXT("PawStrike") : Attack == EMawAttack::Slam ? TEXT("GroundSlam") : TEXT("Dash"), false);
}

void AStoneMaw::TickAttack(float DeltaSeconds)
{
	AttackTime += DeltaSeconds * AttackRate;
	const FVector Here = GetActorLocation(), Forward = GetActorForwardVector();
	float HitTime = PawHit, End = PawEnd;

	if (Attack == EMawAttack::Dash)
	{
		HitTime = DashStart;
		End = DashEnd;
		if (AttackTime >= DashStart && AttackTime < DashStop)
		{
			Move(Forward * DashSpeed * AttackRate * DeltaSeconds);
			if (!bHitDone) Hit(GetActorLocation() + Forward * 60, DashRadius, DashDamage);
		}
	}
	else
	{
		const bool bSlam = Attack == EMawAttack::Slam;
		if (bSlam) { HitTime = SlamHit; End = SlamEnd; }
		if (AttackTime >= HitTime && !bHitDone)
		{
			Hit(Here + Forward * (bSlam ? SlamReach : PawReach), bSlam ? SlamRadius : PawRadius, bSlam ? SlamDamage : PawDamage);
			bHitDone = true; // one chance only, unlike the dash
			if (bSlam)
			{
				FightFx::Dust(GetWorld(), Here + Forward * SlamReach, SlamRadius);
				FightFx::Sound(this, TEXT("S_Slam"));
			}
		}
	}

	ShowZones(AttackTime / HitTime);
	Pose(AttackTime < HitTime ? 15 : -25, DeltaSeconds);
	if (AttackTime >= End)
	{
		Attack = EMawAttack::None;
		Cooldown = 1.1f;
	}
}

void AStoneMaw::Hit(const FVector& Center, float Radius, float Damage)
{
	APawn* Target = UGameplayStatics::GetPlayerPawn(this, 0);
	if (!bFighting || !Target || FVector::Dist2D(Target->GetActorLocation(), Center) > Radius) return;
	bHitDone = true; // a dodged dash does not get a second try
	UGameplayStatics::ApplyDamage(Target, Damage, GetController(), this, nullptr);
}

void AStoneMaw::Move(const FVector& Delta)
{
	// There is no controller, so the movement component stays idle and the body is moved here.
	FVector Goal = GetActorLocation() + Delta;
	const FVector Flat = FVector(Goal.X, Goal.Y, 0).GetClampedToMaxSize(RoamRadius);
	Goal.X = Flat.X;
	Goal.Y = Flat.Y;
	SetActorLocation(Goal, true); // swept: stops against Lyra instead of passing through her
}

void AStoneMaw::ShowZones(float Progress)
{
	const bool bWarn = Progress > 0 && Progress < 1;
	const bool bSlam = bWarn && Attack == EMawAttack::Slam;
	SlamZone->SetVisibility(bSlam);
	SlamFill->SetVisibility(bSlam);
	const float Fill = FMath::Max(Progress, 0.02f) * SlamRadius / 50;
	SlamFill->SetRelativeScale3D(FVector(Fill, Fill, 0.02f));
	DashZone->SetVisibility(bWarn && Attack == EMawAttack::Dash);
}
