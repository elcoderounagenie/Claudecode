#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimSequence.h"
#include "Animation/AnimSingleNodeInstance.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "ScytheAnimSet.generated.h"

/** Plays one clip like the engine's single clip player, but glides from the pose before into the new clip instead of snapping. */
UCLASS(transient, NotBlueprintable)
class UScytheAnimInstance : public UAnimSingleNodeInstance
{
	GENERATED_BODY()

public:
	int32 ClipCount = 0; // goes up with every clip that starts
	float BlendTime = 0.12f;

protected:
	virtual FAnimInstanceProxy* CreateAnimInstanceProxy() override;
};

/** Loads one character from /Game/Characters/<Who> and plays its clips by name. */
USTRUCT()
struct FScytheAnimSet
{
	GENERATED_BODY()

	/** False when the FBX files have not been imported yet; callers then keep their placeholder. */
	bool Load(USkeletalMeshComponent* InMesh, const FString& Who, std::initializer_list<const TCHAR*> Names)
	{
		const FString Folder = FString::Printf(TEXT("/Game/Characters/%s/"), *Who);
		USkeletalMesh* Asset = LoadObject<USkeletalMesh>(nullptr, *FString::Printf(TEXT("%sSK_%s.SK_%s"), *Folder, *Who, *Who));
		if (!Asset) return false;

		// The lighter copies from the import take over once the model fills less than this part of the screen.
		if (FSkeletalMeshLODInfo* Half = Asset->GetLODInfo(1)) Half->ScreenSize = 0.7f;
		if (FSkeletalMeshLODInfo* Quarter = Asset->GetLODInfo(2)) Quarter->ScreenSize = 0.3f;
		Mesh = InMesh;
		Mesh->SetSkeletalMeshAsset(Asset);
		Mesh->SetAnimationMode(EAnimationMode::AnimationSingleNode);
		if (Mesh->AnimScriptInstance) Mesh->AnimScriptInstance->UninitializeAnimation();
		Blender = NewObject<UScytheAnimInstance>(Mesh);
		Mesh->AnimScriptInstance = Blender;
		Blender->InitializeAnimation();
		for (const TCHAR* Name : Names)
		{
			const FString File = FString::Printf(TEXT("A_%s_%s"), *Who, Name);
			if (UAnimSequence* Clip = LoadObject<UAnimSequence>(nullptr, *(Folder + File + TEXT(".") + File)))
			{
				Clips.Add(Name, Clip);
			}
		}
		return true;
	}

	/** Plays a clip unless it is already looping. Returns its length in seconds, 0 if missing. */
	float Play(FName Name, bool bLoop)
	{
		const TObjectPtr<UAnimSequence>* Clip = Clips.Find(Name);
		if (!Mesh || !Clip) return 0.f;
		if (!bLoop || Current != Name)
		{
			Current = Name;
			Mesh->PlayAnimation(*Clip, bLoop);
			if (Blender) ++Blender->ClipCount;
		}
		return (*Clip)->GetPlayLength();
	}

private:
	UPROPERTY() TObjectPtr<USkeletalMeshComponent> Mesh;
	UPROPERTY() TObjectPtr<UScytheAnimInstance> Blender;
	UPROPERTY() TMap<FName, TObjectPtr<UAnimSequence>> Clips;
	FName Current;
};
