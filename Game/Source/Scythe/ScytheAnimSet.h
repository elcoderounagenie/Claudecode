#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimSequence.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "ScytheAnimSet.generated.h"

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

		Mesh = InMesh;
		Mesh->SetSkeletalMeshAsset(Asset);
		Mesh->SetAnimationMode(EAnimationMode::AnimationSingleNode);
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
		}
		return (*Clip)->GetPlayLength();
	}

private:
	UPROPERTY() TObjectPtr<USkeletalMeshComponent> Mesh;
	UPROPERTY() TMap<FName, TObjectPtr<UAnimSequence>> Clips;
	FName Current;
};
