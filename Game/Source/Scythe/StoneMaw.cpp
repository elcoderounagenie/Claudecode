#include "StoneMaw.h"
#include "FightFx.h"
#include "ScytheGameMode.h"
#include "ScytheCharacter.h"
#include "Components/CapsuleComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/DamageEvents.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "UObject/ConstructorHelpers.h"

// Attack timings are clip seconds, taken from the keyframes in art/build_models.py (30 fps).
static constexpr float PawSwing = 0.7f, PawHit = 0.8f, PawEnd = 1.6f;
static constexpr float SlamHit = 1.5f, SlamEnd = 2.5f;
static constexpr float DashStart = 0.7f, DashStop = 1.3f, DashEnd = 1.8f;
static constexpr float SpikesAim = 0.35f, SpikesHit = 31 / 30.f, SpikesEnd = 62 / 30.f;
static constexpr float RockDig = 14 / 30.f, RockThrow = 1.5f, RockEnd = 2.4f;
static constexpr float RoarStart = 0.9f, RoarStop = 67 / 30.f, RoarEnd = 2.8f;
static constexpr float StepEvery = 0.6f; // half of the Walk clip

static constexpr float PawReach = 200.f, PawRadius = 190.f, PawDamage = 15.f;
static constexpr float SlamReach = 190.f, SlamRadius = 420.f, SlamDamage = 28.f;
static constexpr float DashSpeed = 1700.f, DashRadius = 230.f, DashDamage = 20.f;
static constexpr float SpikeRadius = 90.f, SpikeDamage = 18.f;
static constexpr float RockRadius = 230.f, RockDamage = 22.f, RockFlight = 0.95f;
static constexpr float WaveRadius = 1500.f, WaveTime = 1.6f, WaveDamage = 15.f;
static constexpr float FireRadius = 150.f, FireDamage = 12.f, FireWarn = 1.15f, FireFall = 0.65f;
static constexpr int32 FireRocks = 6;

// How high her feet may be and still be hit. She stands with them at 0, a jump clears the low one.
static constexpr float LowFeet = 45.f, BlastFeet = 160.f, BodyFeet = 350.f;

static constexpr float ChaseSpeed = 330.f, TurnSpeed = 130.f;
static constexpr float HalfHeight = 255.f;
static constexpr float RoamRadius = CourtyardRadius - 550;  // keeps the body clear of the columns
static constexpr float ThrowRadius = CourtyardRadius - 150; // inside the courtyard wall
static constexpr float HeavyDamage = 50.f;

static const FLinearColor MawLava(6.f, 1.7f, 0.3f);

/** One row per attack, in the order of EMawAttack. The slam stands in for clips that have not been imported. */
static const struct { const TCHAR* Clip; float Hit, End; } MawMoves[] =
{
	{ TEXT("Idle"), 1, 1 },
	{ TEXT("PawStrike"), PawHit, PawEnd },
	{ TEXT("GroundSlam"), SlamHit, SlamEnd },
	{ TEXT("Dash"), DashStart, DashEnd },
	{ TEXT("Spikes"), SpikesHit, SpikesEnd },
	{ TEXT("Throw"), RockThrow, RockEnd },
	{ TEXT("Roar"), RoarStart, RoarEnd },
};

static FVector OnGround(const FVector& At, float Height = 0)
{
	return FVector(At.X, At.Y, Height);
}

/** One flame, for trails and breath. */
static void MawFire(UWorld* World, const FVector& At, const FVector& Velocity, float Size, float Life)
{
	FFxSpec Spec;
	Spec.Look = EFx::Fire;
	Spec.Color = FLinearColor(3.f, 1.2f, 0.4f);
	Spec.Location = At;
	Spec.Velocity = Velocity;
	Spec.StartSize = Size;
	Spec.EndSize = Size * 0.4f;
	Spec.Life = Life;
	Spec.Spin = FMath::FRandRange(-90.f, 90.f);
	FightFx::Sprite(World, Spec);
}

// ---------------------------------------------------------------- stones

AMawHazard::AMawHazard()
{
	PrimaryActorTick.bCanEverTick = true;
	Mesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Mesh"));
	RootComponent = Mesh;
	Mesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
}

void AMawHazard::Begin(EMawStone InKind, AStoneMaw* InMaw, UStaticMesh* Prop, float InDelay)
{
	Kind = InKind;
	Maw = InMaw;
	Delay = InDelay;
	Mesh->SetStaticMesh(Prop);
	SetActorScale3D(FVector(Size));
	SetActorHiddenInGame(true); // shown on its first tick after the delay
}

void AMawHazard::StartSpike(AStoneMaw* InMaw, UStaticMesh* Prop, float InDelay, float InSize, int32 InVolley)
{
	Size = InSize;
	Volley = InVolley;
	From = OnGround(GetActorLocation());
	Begin(EMawStone::Spike, InMaw, Prop, InDelay);
}

void AMawHazard::StartFireRock(AStoneMaw* InMaw, UStaticMesh* Prop, const FVector& Landing, float InDelay, float InFall)
{
	Size = 0.75f;
	SetActorLocation(OnGround(Landing) + FVector(FMath::FRandRange(-350.f, 350.f), FMath::FRandRange(-350.f, 350.f), 1500));
	Begin(EMawStone::FireRock, InMaw, Prop, InDelay);
	Fly(Landing, InFall, 800);
}

void AMawHazard::StartBoulder(AStoneMaw* InMaw, UStaticMesh* Prop)
{
	Size = 1.5f;
	Begin(EMawStone::Held, InMaw, Prop, 0);
}

void AMawHazard::Throw(const FVector& Landing, float InFlight)
{
	Kind = EMawStone::Thrown;
	Fly(Landing, InFlight, 1500);
}

void AMawHazard::Fly(const FVector& Landing, float InFlight, float Gravity)
{
	Age = 0;
	Flight = InFlight;
	Fall = Gravity;
	From = GetActorLocation();
	Velocity = (OnGround(Landing) - From) / Flight + FVector(0, 0, Fall * Flight / 2);
	Turn = FRotator(FMath::FRandRange(-300.f, 300.f), FMath::FRandRange(-120.f, 120.f), 0);
}

void AMawHazard::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	const bool bMawGone = !IsValid(Maw) || Maw->IsDead();
	if (Delay > 0)
	{
		Delay -= DeltaSeconds;
		if (bMawGone) Destroy(); // what has not come out yet dies with him
		if (Delay > 0 || bMawGone) return;
		if (Kind == EMawStone::FireRock) FightFx::SoundAt(this, TEXT("S_FireFall"), From + Velocity * Flight, 0.7f);
	}
	if (Kind == EMawStone::Held)
	{
		SetActorHiddenInGame(false);
		if (bMawGone) Throw(GetActorLocation(), 0.4f); // slips out of his hands
		return;
	}
	Age += DeltaSeconds;
	if (Kind == EMawStone::Spike) TickSpike();
	else TickFlight(DeltaSeconds);
}

void AMawHazard::TickSpike()
{
	constexpr float Rise = 0.1f, Stand = 0.9f, Sink = 0.5f;
	if (!bBurst)
	{
		bBurst = true;
		FightFx::Puff(GetWorld(), From, 190 * Size);
		FightFx::Debris(GetWorld(), From, 2, 22, 420);
		FightFx::SoundAt(this, TEXT("S_Spike"), From, 0.6f);
		if (IsValid(Maw)) Maw->StrikeVolley(From, Volley);
	}
	const float Up = Age < Rise ? Age / Rise : 1 - FMath::Clamp((Age - Stand) / Sink, 0.f, 1.f);
	SetActorLocation(From - GetActorUpVector() * 300 * Size * (1 - Up));
	SetActorHiddenInGame(false);
	if (Age > Stand + Sink) Destroy();
}

void AMawHazard::TickFlight(float DeltaSeconds)
{
	const float T = FMath::Min(Age, Flight);
	const FVector Here = From + Velocity * T - FVector(0, 0, Fall * T * T / 2);
	SetActorLocation(Here);
	AddActorWorldRotation(Turn * DeltaSeconds);
	SetActorHiddenInGame(false);
	const bool bFire = Kind == EMawStone::FireRock;
	if (Age < Flight)
	{
		NextTrail -= DeltaSeconds;
		if (NextTrail > 0) return;
		NextTrail = 0.06f;
		if (bFire) MawFire(GetWorld(), Here, FVector::ZeroVector, 170 * Size, 0.35f);
		else FightFx::Puff(GetWorld(), Here, 110);
		return;
	}

	const FVector Ground = OnGround(Here);
	FightFx::Explosion(GetWorld(), Ground, bFire ? 0.5f : 1.1f);
	FightFx::Cracks(GetWorld(), Ground, bFire ? 120.f : 270.f, bFire ? 1.5f : 3.f);
	FightFx::Shake(GetWorld(), Ground, bFire ? 0.3f : 0.8f);
	FightFx::SoundAt(this, TEXT("S_Explosion"), Ground, bFire ? 0.55f : 1.f);
	if (!bFire) FightFx::Debris(GetWorld(), Ground, 6, 45, 650);
	if (IsValid(Maw)) Maw->Strike(Ground, bFire ? FireRadius : RockRadius, bFire ? FireDamage : RockDamage, BlastFeet);
	Destroy();
}

// ---------------------------------------------------------------- Stone Maw

AStoneMaw::AStoneMaw()
{
	PrimaryActorTick.bCanEverTick = true;
	GetCapsuleComponent()->InitCapsuleSize(150.f, HalfHeight);
	GetMesh()->SetRelativeLocation(FVector(0, 0, -HalfHeight)); // the model faces +X with its feet at 0
	GetMesh()->SetCollisionEnabled(ECollisionEnabled::NoCollision);

	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Sphere(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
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
	CoreLight->SetLightColor(FLinearColor(1.f, 0.24f, 0.05f));
	CoreLight->SetAttenuationRadius(1100.f);
	CoreLight->SetCastShadows(false);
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
	const bool bLoaded = Anims.Load(GetMesh(), TEXT("StoneMaw"), { TEXT("Idle"), TEXT("Walk"), TEXT("PawStrike"), TEXT("GroundSlam"), TEXT("Dash"),
		TEXT("Spikes"), TEXT("Throw"), TEXT("Roar"), TEXT("Death") });
	RockProp = FightFx::Prop(TEXT("SM_Rock"));
	SpikeProp = FightFx::Prop(TEXT("SM_Spike"));

	for (UStaticMeshComponent* Part : PuppetParts)
	{
		if (UMaterialInstanceDynamic* Material = Part->CreateAndSetMaterialInstanceDynamic(0))
		{
			Material->SetVectorParameterValue(TEXT("Color"), Part == PuppetParts.Last() ? FLinearColor(1.f, 0.3f, 0.02f) : FLinearColor(0.2f, 0.18f, 0.17f));
		}
		Part->SetVisibility(!bLoaded);
	}
	if (bLoaded)
	{
		for (int32 i = 0; i < GetMesh()->GetNumMaterials(); ++i)
		{
			if (UMaterialInstanceDynamic* Material = GetMesh()->CreateDynamicMaterialInstance(i)) Skin.Add(Material);
		}
	}
	Play(TEXT("Idle"), true);
}

float AStoneMaw::Play(FName Clip, bool bLoop)
{
	const float Length = Anims.Play(Clip, bLoop);
	GetMesh()->SetPlayRate(Attack == EMawAttack::None ? Rate() : AttackRate);
	return Length;
}

void AStoneMaw::Pose(float Pitch, float DeltaSeconds)
{
	// Negative pitch tips the shapes forward.
	Puppet->SetRelativeRotation(FMath::RInterpTo(Puppet->GetRelativeRotation(), FRotator(Pitch, 0, 0), DeltaSeconds, 8.f));
}

FVector AStoneMaw::Fist(bool bRight) const
{
	const FName Wrist = bRight ? TEXT("hand_r") : TEXT("hand_l"), Elbow = bRight ? TEXT("forearm_r") : TEXT("forearm_l");
	if (GetMesh()->GetBoneIndex(Wrist) == INDEX_NONE)
	{
		return GetActorLocation() + GetActorForwardVector() * 130 + GetActorRightVector() * (bRight ? 130 : -130);
	}
	const FVector At = GetMesh()->GetBoneLocation(Wrist);
	return At + (At - GetMesh()->GetBoneLocation(Elbow)).GetSafeNormal() * 55;
}

float AStoneMaw::TakeDamage(float Damage, const FDamageEvent& Event, AController* EventInstigator, AActor* Causer)
{
	if (IsDead()) return 0;
	const float Taken = Super::TakeDamage(Damage, Event, EventInstigator, Causer);
	if (Taken <= 0) return 0;

	const double Now = GetWorld()->GetTimeSeconds();
	const bool bHeavy = Taken >= HeavyDamage;
	if (bHeavy) LastHeavyHit = Now;

	// The blow lands on the side of his body that faces the attacker, at the height of the blade.
	const AActor* Attacker = Causer ? Causer : UGameplayStatics::GetPlayerPawn(this, 0);
	const FVector Out = Attacker ? (Attacker->GetActorLocation() - GetActorLocation()).GetSafeNormal2D() : GetActorForwardVector();
	const float Height = (Attacker ? Attacker->GetActorLocation().Z : 100.f) + FMath::FRandRange(0.f, 70.f);
	const FVector At = OnGround(GetActorLocation() + Out * 140, FMath::Clamp(Height, 60.f, 420.f));
	FightFx::Impact(GetWorld(), At, Out, MawLava, bHeavy ? 1.7f : 1.f);
	FightFx::HitStop(GetWorld(), bHeavy ? 0.09f : 0.045f);
	FightFx::SoundAt(this, TEXT("S_Hit"), At);
	Flare = FMath::Max(Flare, bHeavy ? 0.6f : 0.3f);
	if (bHeavy)
	{
		FightFx::Debris(GetWorld(), At, 4, 26, 450);
		FightFx::Shake(GetWorld(), At, 0.45f);
	}
	if (Now > NextHurtSound)
	{
		NextHurtSound = Now + 0.7;
		FightFx::SoundAt(this, TEXT("S_MawHurt"), At, bHeavy ? 1.f : 0.7f);
	}
	SetHealth(Health - Taken);
	return Taken;
}

void AStoneMaw::SetHealth(float NewHealth)
{
	if (IsDead()) return;
	Health = FMath::Clamp(NewHealth, 0.f, MaxHealth);
	if (!IsDead()) return;

	Attack = EMawAttack::None;
	Boulder = nullptr; // it notices his death and falls
	WaveAge = -1;
	FireRocksLeft = 0;
	Flare = 1;
	GetCapsuleComponent()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Anims.Play(TEXT("Death"), false);
	GetMesh()->SetPlayRate(1.f);
	FightFx::SoundAt(this, TEXT("S_MawDeath"), GetActorLocation());
	FightFx::Shake(GetWorld(), GetActorLocation(), 0.7f);
}

void AStoneMaw::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	TickBody(DeltaSeconds);
	if (IsDead())
	{
		Pose(-80, DeltaSeconds);
		TickDeath(DeltaSeconds);
		return;
	}
	TickWave(DeltaSeconds);
	TickFireRain(DeltaSeconds);
	RoarCooldown -= DeltaSeconds;
	if (Attack != EMawAttack::None)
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
		Step(DeltaSeconds, false);
	}
}

/** Turns towards Lyra and returns how many degrees are left. */
float AStoneMaw::TurnToLyra(float DeltaSeconds, float Speed)
{
	const APawn* Target = UGameplayStatics::GetPlayerPawn(this, 0);
	if (!Target) return 180;
	const FRotator Wanted(0, (Target->GetActorLocation() - GetActorLocation()).Rotation().Yaw, 0);
	SetActorRotation(FMath::RInterpConstantTo(GetActorRotation(), Wanted, DeltaSeconds, Speed * Rate()));
	return FMath::Abs(FMath::FindDeltaAngleDegrees(GetActorRotation().Yaw, Wanted.Yaw));
}

void AStoneMaw::Chase(float DeltaSeconds)
{
	const APawn* Target = UGameplayStatics::GetPlayerPawn(this, 0);
	if (!Target) return;

	const float Distance = FVector::Dist2D(Target->GetActorLocation(), GetActorLocation());
	const float Off = TurnToLyra(DeltaSeconds, TurnSpeed);
	Pose(0, DeltaSeconds);

	Cooldown -= DeltaSeconds * Rate();
	if (IsEnraged() && !bRoared)
	{
		StartAttack(EMawAttack::Roar);
		return;
	}
	if (Cooldown <= 0 && Off < 20)
	{
		const EMawAttack Next = Choose(Distance);
		if (Next != EMawAttack::None)
		{
			StartAttack(Next);
			return;
		}
	}

	const bool bWalk = Distance > 280;
	if (bWalk) Move(GetActorForwardVector() * ChaseSpeed * Rate() * DeltaSeconds);
	Play(bWalk ? TEXT("Walk") : TEXT("Idle"), true);
	Step(DeltaSeconds, bWalk);
}

/** Draws one of the attacks that suit the distance, never the same twice in a row. */
EMawAttack AStoneMaw::Choose(float Distance) const
{
	// The slam also reaches her at the wall, where the body itself cannot go.
	const bool bAtEdge = GetActorLocation().Size2D() > RoamRadius - 20;
	const APawn* Target = UGameplayStatics::GetPlayerPawn(this, 0);
	const bool bCanRun = !bAtEdge || (Target && Target->GetActorLocation().Size2D() < RoamRadius);
	const struct { EMawAttack Move; float Weight; } Options[] =
	{
		{ EMawAttack::Paw, Distance < 340 ? 3.f : 0.f },
		{ EMawAttack::Slam, Distance < (bAtEdge ? SlamReach + SlamRadius : 420.f) ? 2.f : 0.f },
		{ EMawAttack::Dash, Distance > 420 && Distance < 1200 && bCanRun ? 2.f : 0.f },
		{ EMawAttack::Spikes, Distance < 340 ? 0.7f : Distance < 1000 ? 2.5f : 0.f },
		{ EMawAttack::Boulder, Distance > 600 ? 2.5f : 0.f },
		{ EMawAttack::Roar, IsEnraged() && RoarCooldown <= 0 ? 4.f : 0.f },
	};
	float Total = 0;
	for (const auto& Option : Options)
	{
		if (Option.Move != LastAttack) Total += Option.Weight;
	}
	float Pick = FMath::FRand() * Total;
	for (const auto& Option : Options)
	{
		if (Option.Move == LastAttack || Option.Weight <= 0) continue;
		Pick -= Option.Weight;
		if (Pick <= 0) return Option.Move;
	}
	return EMawAttack::None;
}

void AStoneMaw::StartAttack(EMawAttack NewAttack)
{
	Attack = LastAttack = NewAttack;
	AttackTime = LastAttackTime = 0;
	AttackRate = Rate();
	NextTrail = 0;
	StepTime = 0;
	bHitDone = false;
	if (Play(MawMoves[static_cast<uint8>(Attack)].Clip, false) <= 0) Play(TEXT("GroundSlam"), false);

	// Danger areas for the attacks whose place is already certain.
	const FVector Here = GetActorLocation(), Forward = GetActorForwardVector();
	switch (Attack)
	{
	case EMawAttack::Paw: WarnAt(Here + Forward * PawReach, PawRadius, PawHit); break;
	case EMawAttack::Slam: WarnAt(Here + Forward * SlamReach, SlamRadius, SlamHit); break;
	case EMawAttack::Dash:
		for (int32 i = 0; i < 5; ++i) WarnAt(Here + Forward * (200 + i * 230), 150, DashStart + i * 0.1f);
		break;
	case EMawAttack::Roar:
		WarnAt(Here, 450, RoarStart);
		FightFx::SoundAt(this, TEXT("S_MawCharge"), Here);
		break;
	default: break;
	}
}

/** Warns on the floor until the attack reaches ClipTime. */
void AStoneMaw::WarnAt(const FVector& At, float Radius, float ClipTime)
{
	if (At.Size2D() < ThrowRadius + 50) FightFx::Warn(GetWorld(), OnGround(At), Radius, FMath::Max((ClipTime - AttackTime) / AttackRate, 0.05f));
}

void AStoneMaw::TickAttack(float DeltaSeconds)
{
	LastAttackTime = AttackTime;
	AttackTime += DeltaSeconds * AttackRate;
	switch (Attack)
	{
	case EMawAttack::Paw: TickPaw(); break;
	case EMawAttack::Slam: TickSlam(); break;
	case EMawAttack::Dash: TickDash(DeltaSeconds); break;
	case EMawAttack::Spikes: TickSpikes(DeltaSeconds); break;
	case EMawAttack::Boulder: TickBoulder(DeltaSeconds); break;
	case EMawAttack::Roar: TickRoar(DeltaSeconds); break;
	default: break;
	}

	const auto& Now = MawMoves[static_cast<uint8>(Attack)];
	Pose(AttackTime < Now.Hit ? 15 : -25, DeltaSeconds);
	if (AttackTime >= Now.End)
	{
		Attack = EMawAttack::None;
		Cooldown = IsEnraged() ? 0.9f : 1.1f;
	}
}

void AStoneMaw::TickPaw()
{
	const FVector Forward = GetActorForwardVector(), Claw = Fist(true);
	if (Passed(PawSwing))
	{
		FightFx::SoundAt(this, TEXT("S_MawSwing"), Claw);
		LastClaw = Claw;
	}
	if (AttackTime >= PawSwing && AttackTime < PawHit + 0.15f && AttackTime >= NextTrail)
	{
		// Three glowing scratches in the air, one behind each claw.
		NextTrail = AttackTime + 0.025f;
		for (int32 i = -1; i <= 1; ++i)
		{
			FFxSpec Spec;
			Spec.Look = EFx::Spark;
			Spec.Color = MawLava;
			Spec.Location = Claw + FVector(0, 0, i * 26);
			Spec.Velocity = (Claw - LastClaw) * 3;
			Spec.StartSize = 34;
			Spec.EndSize = 6;
			Spec.Stretch = 4;
			Spec.Life = 0.24f;
			FightFx::Sprite(GetWorld(), Spec);
		}
		LastClaw = Claw;
	}
	if (Passed(PawHit))
	{
		Flare = FMath::Max(Flare, 0.4f);
		if (!Strike(GetActorLocation() + Forward * PawReach, PawRadius, PawDamage, BodyFeet)) FightFx::Shake(GetWorld(), Claw, 0.2f);
		FightFx::Puff(GetWorld(), OnGround(GetActorLocation() + Forward * PawReach), 200);
	}
}

void AStoneMaw::TickSlam()
{
	const FVector At = OnGround(GetActorLocation() + GetActorForwardVector() * SlamReach);
	if (Passed(SlamHit - 0.2f)) FightFx::SoundAt(this, TEXT("S_MawSwing"), At + FVector(0, 0, 300));
	if (!Passed(SlamHit)) return;

	// Under his fists nothing helps but getting out; the edge is a shock in the floor that a jump clears.
	if (!Strike(At, SlamRadius * 0.55f, SlamDamage, BodyFeet)) Strike(At, SlamRadius, SlamDamage, LowFeet);
	Flare = 1;
	FightFx::Dust(GetWorld(), At, SlamRadius);
	FightFx::Cracks(GetWorld(), At, SlamRadius * 0.8f, 3.5f);
	FightFx::Wave(GetWorld(), At, SlamRadius, 0.35f, FLinearColor(3.f, 1.1f, 0.3f));
	FightFx::Debris(GetWorld(), At, 8, 42, 700);
	FightFx::Embers(GetWorld(), At + FVector(0, 0, 40), 160, 6);
	FightFx::Shake(GetWorld(), At, 1);
	FightFx::SoundAt(this, TEXT("S_Slam"), At);
}

void AStoneMaw::TickDash(float DeltaSeconds)
{
	const FVector Forward = GetActorForwardVector(), Heels = OnGround(GetActorLocation() - Forward * 80);
	if (Passed(0.3f)) FightFx::Puff(GetWorld(), Heels, 170); // paws the ground
	if (Passed(DashStart))
	{
		FightFx::SoundAt(this, TEXT("S_MawCharge"), Heels);
		FightFx::Shake(GetWorld(), Heels, 0.45f);
		FightFx::Debris(GetWorld(), Heels, 4, 28, 480);
		FightFx::Puff(GetWorld(), Heels, 300);
		Flare = 0.7f;
		NextTrail = 0;
	}
	if (AttackTime >= DashStart && AttackTime < DashStop)
	{
		Move(Forward * DashSpeed * AttackRate * DeltaSeconds);
		// A dodged dash does not get a second try.
		if (!bHitDone) bHitDone = Strike(GetActorLocation() + Forward * 60, DashRadius, DashDamage, BodyFeet);
		if (AttackTime >= NextTrail)
		{
			NextTrail = AttackTime + 0.08f;
			const float Side = FMath::RandBool() ? 70.f : -70.f;
			FightFx::Puff(GetWorld(), Heels, 230);
			FightFx::Embers(GetWorld(), GetActorLocation() - Forward * 60, 90, 2);
			for (int32 i = 0; i < 2; ++i) // stone feet strike sparks
			{
				FFxSpec Spec;
				Spec.Look = EFx::Spark;
				Spec.Color = FLinearColor(6.f, 3.f, 0.9f);
				Spec.Location = Heels + GetActorRightVector() * Side + FVector(0, 0, 12);
				Spec.Velocity = -Forward * FMath::FRandRange(250.f, 600.f) + GetActorRightVector() * FMath::FRandRange(-220.f, 220.f) + FVector(0, 0, FMath::FRandRange(120.f, 380.f));
				Spec.Gravity = 900;
				Spec.StartSize = 16;
				Spec.EndSize = 3;
				Spec.Stretch = 4;
				Spec.Life = 0.4f;
				FightFx::Sprite(GetWorld(), Spec);
			}
		}
	}
	if (Passed(DashStop))
	{
		const FVector Front = OnGround(GetActorLocation() + Forward * 120);
		FightFx::Puff(GetWorld(), Front, 320);
		FightFx::Shake(GetWorld(), Front, 0.35f);
		FightFx::SoundAt(this, TEXT("S_MawStep"), Front);
	}
}

void AStoneMaw::TickSpikes(float DeltaSeconds)
{
	if (AttackTime < SpikesAim) TurnToLyra(DeltaSeconds, TurnSpeed);
	const APawn* Target = UGameplayStatics::GetPlayerPawn(this, 0);
	const FVector Here = GetActorLocation();
	if (Passed(SpikesAim) && Target)
	{
		// From here on the lines are fixed, so she can step out of them.
		const FVector Aim = (Target->GetActorLocation() - Here).GetSafeNormal2D();
		const int32 Lines = IsEnraged() ? 3 : 1, Count = IsEnraged() ? 5 : 8;
		const float Gap = IsEnraged() ? 165.f : 120.f;
		++Volley;
		for (int32 Line = 0; Line < Lines; ++Line)
		{
			const FVector Along = Aim.RotateAngleAxis(Lines == 1 ? 0.f : (Line - 1) * 24.f, FVector::UpVector);
			for (int32 i = 0; i < Count; ++i)
			{
				const FVector At = OnGround(Here + Along * (220 + i * Gap));
				if (At.Size2D() > ThrowRadius) break;
				const float When = SpikesHit + i * 0.08f;
				WarnAt(At, SpikeRadius, When);
				const FRotator Lean(FMath::FRandRange(-12.f, 12.f), FMath::FRandRange(0.f, 360.f), FMath::FRandRange(-12.f, 12.f));
				if (AMawHazard* Spike = GetWorld()->SpawnActor<AMawHazard>(At, Lean))
				{
					Spike->StartSpike(this, SpikeProp, (When - AttackTime) / AttackRate, FMath::FRandRange(0.6f, 0.8f) + i * 0.03f, Volley);
				}
			}
		}
	}
	if (Passed(SpikesHit - 0.15f)) FightFx::SoundAt(this, TEXT("S_MawSwing"), Fist(true));
	if (Passed(SpikesHit))
	{
		const FVector Ground = OnGround(Fist(true));
		Flare = 0.8f;
		FightFx::Puff(GetWorld(), Ground, 280);
		FightFx::Cracks(GetWorld(), Ground, 200, 2.5f);
		FightFx::Debris(GetWorld(), Ground, 4, 32, 520);
		FightFx::Shake(GetWorld(), Ground, 0.6f);
		FightFx::SoundAt(this, TEXT("S_Slam"), Ground, 0.6f);
	}
}

void AStoneMaw::TickBoulder(float DeltaSeconds)
{
	if (AttackTime < RockThrow) TurnToLyra(DeltaSeconds, TurnSpeed * 0.8f);
	const FVector Hands = (Fist(true) + Fist(false)) / 2;
	const FVector Dug = OnGround(Hands);
	if (Passed(RockDig))
	{
		FightFx::Puff(GetWorld(), Dug, 260);
		FightFx::Debris(GetWorld(), Dug, 5, 30, 380);
		FightFx::Cracks(GetWorld(), Dug, 170, 2);
		FightFx::Shake(GetWorld(), Dug, 0.35f);
		FightFx::SoundAt(this, TEXT("S_RockLift"), Dug);
		Boulder = GetWorld()->SpawnActor<AMawHazard>(Dug - FVector(0, 0, 90), FRotator(0, FMath::FRandRange(0.f, 360.f), 0));
		if (Boulder) Boulder->StartBoulder(this, RockProp);
	}
	if (Boulder) // comes up out of the floor into his hands
	{
		const float Grip = FMath::SmoothStep(0.f, 1.f, (AttackTime - RockDig) / 0.3f);
		Boulder->SetActorLocation(FMath::Lerp(Dug - FVector(0, 0, 90), Hands + FVector(0, 0, 25), Grip));
	}
	if (!Passed(RockThrow)) return;

	Flare = 0.6f;
	FightFx::SoundAt(this, TEXT("S_RockThrow"), Hands);
	const APawn* Target = UGameplayStatics::GetPlayerPawn(this, 0);
	if (Boulder && Target)
	{
		// Leads her a little less than fully: changing direction is enough to escape.
		FVector Landing = OnGround(Target->GetActorLocation() + Target->GetVelocity().GetClampedToMaxSize2D(700) * RockFlight * 0.7f);
		Landing = Landing.GetClampedToMaxSize2D(ThrowRadius);
		FightFx::Warn(GetWorld(), Landing, RockRadius, RockFlight);
		Boulder->Throw(Landing, RockFlight);
	}
	else if (Boulder)
	{
		Boulder->Destroy();
	}
	Boulder = nullptr;
}

void AStoneMaw::TickRoar(float DeltaSeconds)
{
	const FVector Here = GetActorLocation(), Forward = GetActorForwardVector();
	if (Passed(RoarStart))
	{
		bRoared = true;
		RoarCooldown = 24;
		WaveAge = 0;
		bWaveSpent = false;
		WaveCenter = OnGround(Here);
		FireRocksLeft = FireRocks;
		NextFireRock = 0.7f;
		Flare = 1;
		FightFx::SoundAt(this, TEXT("S_MawRoar"), Here);
		FightFx::Wave(GetWorld(), WaveCenter, WaveRadius, WaveTime, FLinearColor(4.f, 1.2f, 0.25f));
		FightFx::Dust(GetWorld(), WaveCenter, 330);
		FightFx::Cracks(GetWorld(), WaveCenter, 380, 4);
		FightFx::Shake(GetWorld(), Here, 1.1f);
		NextTrail = 0;
	}
	if (AttackTime >= RoarStart && AttackTime < RoarStop && AttackTime >= NextTrail)
	{
		NextTrail = AttackTime + 0.12f;
		const FVector Mouth = GetMesh()->GetBoneIndex(TEXT("jaw")) == INDEX_NONE ? Here + Forward * 110 + FVector(0, 0, 150) : GetMesh()->GetBoneLocation(TEXT("jaw")) + Forward * 60;
		MawFire(GetWorld(), Mouth, Forward * 380 + FVector(0, 0, 90) + FMath::VRand() * 70, 110, 0.4f);
		FightFx::Shake(GetWorld(), Here, 0.4f);
		Flare = FMath::Max(Flare, 0.5f);
	}
}

void AStoneMaw::TickWave(float DeltaSeconds)
{
	if (WaveAge < 0) return;
	// The same easing as the ring sprite, so what she sees is what hits her.
	auto Reach = [](float Age) { return WaveRadius * (1 - FMath::Square(1 - FMath::Min(Age / WaveTime, 1.f))); };
	const float Behind = Reach(WaveAge) - 50;
	WaveAge += DeltaSeconds;
	const float Front = Reach(WaveAge) + 30;
	const APawn* Target = UGameplayStatics::GetPlayerPawn(this, 0);
	if (Target && !bWaveSpent)
	{
		const float Distance = FVector::Dist2D(Target->GetActorLocation(), WaveCenter);
		bWaveSpent = Distance < Behind || Strike(WaveCenter, Front, WaveDamage, LowFeet);
	}
	if (WaveAge >= WaveTime) WaveAge = -1;
}

void AStoneMaw::TickFireRain(float DeltaSeconds)
{
	const APawn* Target = UGameplayStatics::GetPlayerPawn(this, 0);
	if (FireRocksLeft <= 0 || !bFighting || !Target) return;
	NextFireRock -= DeltaSeconds;
	if (NextFireRock > 0) return;
	NextFireRock = 0.4f;

	// Every other one where she is going, the rest around her so that running is not free either.
	FVector At = Target->GetActorLocation();
	if (--FireRocksLeft % 2) At += Target->GetVelocity().GetClampedToMaxSize2D(700) * 0.6f;
	else At += FRotator(0, FMath::FRandRange(0.f, 360.f), 0).Vector() * FMath::FRandRange(260.f, 560.f);
	At = OnGround(At).GetClampedToMaxSize2D(ThrowRadius);
	FightFx::Warn(GetWorld(), At, FireRadius, FireWarn);
	if (AMawHazard* Rock = GetWorld()->SpawnActor<AMawHazard>(At, FRotator(0, FMath::FRandRange(0.f, 360.f), 0)))
	{
		Rock->StartFireRock(this, RockProp, At, FireWarn - FireFall, FireFall);
	}
}

/** Lava light, embers and smoke. */
void AStoneMaw::TickBody(float DeltaSeconds)
{
	const auto& Now = MawMoves[static_cast<uint8>(Attack)];
	const float Charge = Attack != EMawAttack::None && AttackTime < Now.Hit ? AttackTime / Now.Hit : 0.f;
	const float Time = GetWorld()->GetTimeSeconds();
	Heat = FMath::FInterpTo(Heat, Charge, DeltaSeconds, 7.f);
	Flare = FMath::Max(Flare - DeltaSeconds * 2, 0.f);

	const float Rage = IsEnraged() ? 1.f : 0.f;
	const float Beat = 1 + 0.13f * FMath::Sin(Time * (2.4f + Rage * 2)) + 0.05f * FMath::Sin(Time * 11);
	float Glow = (4.2f + 2 * Rage + 3.5f * Heat + 6 * Flare) * Beat;
	float Light = (8000 + 14000 * Rage + 15000 * Heat + 40000 * Flare) * Beat;
	if (IsDead())
	{
		// Flickers out while he falls.
		const float Left = FMath::Clamp(1 - DeathTime / 2.4f, 0.f, 1.f) * FMath::FRandRange(0.6f, 1.f);
		Glow *= Left;
		Light *= Left;
	}
	CoreLight->SetIntensity(Light * 0.28f); // brighter turns his whole body yellow
	for (UMaterialInstanceDynamic* Material : Skin) Material->SetScalarParameterValue(TEXT("Glow"), Glow);
	if (IsDead() && DeathTime > 5) return; // cold

	const FVector Chest = GetActorLocation() + FVector(0, 0, IsDead() ? -120 : 70);
	NextEmber -= DeltaSeconds;
	if (NextEmber <= 0)
	{
		NextEmber = IsEnraged() ? 0.17f : 0.45f;
		FightFx::Embers(GetWorld(), Chest, 120, 1);
	}
	NextSmoke -= DeltaSeconds;
	if (NextSmoke <= 0)
	{
		NextSmoke = IsEnraged() ? 0.35f : 0.9f;
		FFxSpec Smoke;
		Smoke.Look = EFx::Smoke;
		Smoke.Color = FLinearColor(0.09f, 0.08f, 0.075f);
		Smoke.Location = Chest - GetActorForwardVector() * 50 + GetActorRightVector() * FMath::FRandRange(-90.f, 90.f) + FVector(0, 0, 90);
		Smoke.Velocity = FVector(FMath::FRandRange(-20.f, 20.f), FMath::FRandRange(-20.f, 20.f), 110);
		Smoke.StartSize = 70;
		Smoke.EndSize = 210;
		Smoke.FadeIn = 0.3f;
		Smoke.Spin = FMath::FRandRange(-25.f, 25.f);
		Smoke.Life = 1.6f;
		FightFx::Sprite(GetWorld(), Smoke);
	}
}

/** He breaks open while he falls. The times follow the Death clip: knees at 1.07, chest at 1.67. */
void AStoneMaw::TickDeath(float DeltaSeconds)
{
	DeathTime += DeltaSeconds;
	static const struct { float Time, Ahead, Side, Height, Blast; } Bursts[] =
	{
		{ 0.25f, 70, 60, 330, 0.35f }, { 0.65f, 40, -90, 260, 0.35f }, { 1.07f, 30, 0, 10, 0 }, { 1.4f, 100, 30, 200, 0.45f }, { 1.67f, 170, 0, 40, 1.3f },
	};
	const FVector Here = OnGround(GetActorLocation());
	while (DeathStep < static_cast<int32>(UE_ARRAY_COUNT(Bursts)) && DeathTime >= Bursts[DeathStep].Time)
	{
		const auto& Burst = Bursts[DeathStep++];
		const FVector At = Here + GetActorForwardVector() * Burst.Ahead + GetActorRightVector() * Burst.Side + FVector(0, 0, Burst.Height);
		Flare = 1;
		if (Burst.Blast > 0)
		{
			FightFx::Explosion(GetWorld(), At, Burst.Blast);
			FightFx::Debris(GetWorld(), At, Burst.Blast > 1 ? 10 : 3, 35, 550);
			FightFx::SoundAt(this, TEXT("S_Explosion"), At, FMath::Min(0.3f + Burst.Blast, 1.f));
		}
		if (Burst.Height < 100) // the body hits the floor
		{
			FightFx::Dust(GetWorld(), OnGround(At), 300);
			FightFx::Cracks(GetWorld(), OnGround(At), Burst.Blast > 0 ? 420.f : 260.f, 5);
			FightFx::Shake(GetWorld(), At, Burst.Blast > 0 ? 1.2f : 0.7f);
			FightFx::SoundAt(this, TEXT("S_Slam"), At, 0.8f);
		}
	}
}

void AStoneMaw::Step(float DeltaSeconds, bool bWalking)
{
	if (!bWalking)
	{
		StepTime = 0; // the Walk clip starts over too
		return;
	}
	const int32 Before = FMath::FloorToInt32(StepTime / StepEvery);
	StepTime += DeltaSeconds * Rate();
	const int32 After = FMath::FloorToInt32(StepTime / StepEvery);
	if (Before == After) return;
	const FVector Foot = OnGround(GetActorLocation() + GetActorForwardVector() * 50 + GetActorRightVector() * (After % 2 ? 70 : -70));
	FightFx::Puff(GetWorld(), Foot, 130);
	FightFx::Shake(GetWorld(), Foot, 0.22f);
	FightFx::SoundAt(this, TEXT("S_MawStep"), Foot, 0.8f);
}

bool AStoneMaw::Strike(const FVector& Center, float Radius, float Damage, float MaxFeet)
{
	AScytheCharacter* Lyra = Cast<AScytheCharacter>(UGameplayStatics::GetPlayerPawn(this, 0));
	if (!bFighting || IsDead() || !Lyra) return false;
	const FVector At = Lyra->GetActorLocation();
	if (FVector::Dist2D(At, Center) > Radius || At.Z - Lyra->GetSimpleCollisionHalfHeight() > MaxFeet) return false;

	const float Before = Lyra->GetHealth();
	UGameplayStatics::ApplyDamage(Lyra, Damage, GetController(), this, nullptr);
	if (Lyra->GetHealth() < Before) // not dodged
	{
		const FVector Away = (At - OnGround(Center, At.Z)).GetSafeNormal2D();
		FightFx::Impact(GetWorld(), At + FVector(0, 0, 20), Away.IsNearlyZero() ? FVector::UpVector : Away, MawLava, 0.9f);
		FightFx::HitStop(GetWorld(), Damage >= 20 ? 0.08f : 0.05f);
		FightFx::Shake(GetWorld(), At, Damage >= 20 ? 0.8f : 0.5f);
	}
	return true;
}

void AStoneMaw::StrikeVolley(const FVector& Center, int32 InVolley)
{
	if (InVolley != SpentVolley && Strike(Center, SpikeRadius, SpikeDamage, LowFeet)) SpentVolley = InVolley;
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
