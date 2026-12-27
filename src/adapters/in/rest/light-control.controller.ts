import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
} from '@nestjs/common';
import type {
  components,
  operations,
} from '../../../../generated/openapi/midi-server-api';

type CommandAcceptedResponsePayload =
  components['schemas']['CommandAcceptedResponsePayload'];

type LightControlApiContract = {
  [K in keyof operations]: (
    payload: unknown,
  ) => Promise<operations[K]['responses'][202]['content']['application/json']>;
};
import { InvalidIntensityDirectionError } from '../../../domain/model/light-control/errors';
import { IntensityDirection } from '../../../domain/model/light-control/intensity-direction.vo';
import { ButtonId } from '../../../domain/model/shared/button-id.vo';
import { InvalidButtonIdError } from '../../../domain/model/shared/errors';
import {
  SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE,
  type SubmitAdjustLightIntensityCommandUseCase,
} from '../../../ports/in/light-control/submit-adjust-light-intensity-command.use-case';
import {
  SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE,
  type SubmitToggleLightCommandUseCase,
} from '../../../ports/in/light-control/submit-toggle-light-command.use-case';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertValidPayloadObject(
  payload: unknown,
  allowedKey: string,
): Record<string, unknown> {
  if (!isRecord(payload)) {
    throw new BadRequestException('Request payload must be a JSON object.');
  }

  const unknownProperties = Object.keys(payload).filter(
    (key) => key !== allowedKey,
  );
  if (unknownProperties.length > 0) {
    throw new BadRequestException(
      `Unknown request payload property(ies): ${unknownProperties.join(', ')}.`,
    );
  }

  return payload;
}

/**
 * Driving HTTP REST adapter implementing the OpenAPI LightControlApiContract.
 * Translates REST request payloads <-> domain value objects and delegates strictly to ports/in.
 */
@Controller()
export class LightControlRestController implements LightControlApiContract {
  public constructor(
    @Inject(SUBMIT_TOGGLE_LIGHT_COMMAND_USE_CASE)
    private readonly submitToggleLightCommandUseCase: SubmitToggleLightCommandUseCase,
    @Inject(SUBMIT_ADJUST_LIGHT_INTENSITY_COMMAND_USE_CASE)
    private readonly submitAdjustLightIntensityCommandUseCase: SubmitAdjustLightIntensityCommandUseCase,
  ) {}

  @Post('midi/flip')
  @HttpCode(HttpStatus.ACCEPTED)
  public async submitToggleLightCommand(
    @Body() payload: unknown,
  ): Promise<CommandAcceptedResponsePayload> {
    const validatedPayload = assertValidPayloadObject(payload, 'buttonId');

    const rawButtonId = validatedPayload.buttonId;
    if (typeof rawButtonId !== 'number') {
      throw new InvalidButtonIdError(
        `Button identifier must be an integer between ${ButtonId.MIN_VALUE} and ${ButtonId.MAX_VALUE} inclusive`,
      );
    }

    const buttonId = ButtonId.create(rawButtonId);
    const accepted = await this.submitToggleLightCommandUseCase.execute({
      buttonId,
    });

    return {
      commandId: accepted.commandId.value,
      timestamp: accepted.timestamp.toISOString(),
    };
  }

  @Post('midi/intensity')
  @HttpCode(HttpStatus.ACCEPTED)
  public async submitAdjustLightIntensityCommand(
    @Body() payload: unknown,
  ): Promise<CommandAcceptedResponsePayload> {
    const validatedPayload = assertValidPayloadObject(payload, 'direction');

    const rawDirection = validatedPayload.direction;
    if (typeof rawDirection !== 'string') {
      throw new InvalidIntensityDirectionError(
        `Intensity direction must be either 'INCREASE' or 'DECREASE'`,
      );
    }

    const direction = IntensityDirection.fromString(rawDirection);
    const accepted =
      await this.submitAdjustLightIntensityCommandUseCase.execute({
        direction,
      });

    return {
      commandId: accepted.commandId.value,
      timestamp: accepted.timestamp.toISOString(),
    };
  }
}
