#include "ScytheAnimSet.h"
#include "Animation/AnimSingleNodeInstanceProxy.h"

namespace
{
	struct FScytheAnimProxy : public FAnimSingleNodeInstanceProxy
	{
		explicit FScytheAnimProxy(UAnimInstance* Instance) : FAnimSingleNodeInstanceProxy(Instance) {}

		virtual void PreUpdate(UAnimInstance* Instance, float DeltaSeconds) override
		{
			FAnimSingleNodeInstanceProxy::PreUpdate(Instance, DeltaSeconds);
			const UScytheAnimInstance* Owner = CastChecked<UScytheAnimInstance>(Instance);
			if (Owner->ClipCount != Seen)
			{
				Seen = Owner->ClipCount;
				From = Last;
				Blend = 0;
			}
			Blend = FMath::Min(Blend + DeltaSeconds / FMath::Max(Owner->BlendTime, 0.01f), 1.f);
		}

		virtual bool Evaluate(FPoseContext& Output) override
		{
			const bool bDone = FAnimSingleNodeInstanceProxy::Evaluate(Output);
			const int32 Count = Output.Pose.GetNumBones();
			if (Blend < 1 && From.Num() == Count)
			{
				const float Alpha = FMath::SmoothStep(0.f, 1.f, Blend);
				for (const FCompactPoseBoneIndex Bone : Output.Pose.ForEachBoneIndex())
				{
					FTransform Mixed;
					Mixed.Blend(From[Bone.GetInt()], Output.Pose[Bone], Alpha);
					Output.Pose[Bone] = Mixed;
				}
			}
			Last.SetNum(Count);
			for (const FCompactPoseBoneIndex Bone : Output.Pose.ForEachBoneIndex()) Last[Bone.GetInt()] = Output.Pose[Bone];
			return bDone;
		}

		TArray<FTransform> From, Last;
		float Blend = 1;
		int32 Seen = 0;
	};
}

FAnimInstanceProxy* UScytheAnimInstance::CreateAnimInstanceProxy()
{
	return new FScytheAnimProxy(this);
}
