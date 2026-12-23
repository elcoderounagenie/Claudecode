#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ScytheCharacter.generated.h"

/** Lyra placeholder: over-the-shoulder camera, WASD and mouse. */
UCLASS()
class AScytheCharacter : public ACharacter
{
	GENERATED_BODY()

public:
	AScytheCharacter();
	virtual void Tick(float DeltaSeconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* Input) override;

private:
	void Turn(float Value) { AddControllerYawInput(Value); }
	void LookUp(float Value) { AddControllerPitchInput(Value); }
};
