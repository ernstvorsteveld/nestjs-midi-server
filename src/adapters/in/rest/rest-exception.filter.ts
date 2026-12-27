import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { components } from '../../../../generated/openapi/midi-server-api';

type ErrorResponsePayload = components['schemas']['ErrorResponsePayload'];
import {
  ButtonMappingNotFoundError,
  InvalidIntensityDirectionError,
  LightNotDimmableError,
  NoActiveLightSelectedError,
} from '../../../domain/model/light-control/errors';
import { InvalidButtonIdError } from '../../../domain/model/shared/errors';

interface JsonHttpResponse {
  status(statusCode: number): {
    json(body: ErrorResponsePayload): void;
  };
}

interface HttpStatusErrorLike {
  readonly status?: unknown;
  readonly statusCode?: unknown;
  readonly message?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBadRequestSyntaxError(exception: unknown): boolean {
  if (!isRecord(exception) && !(exception instanceof Error)) {
    return false;
  }
  const candidate = exception as HttpStatusErrorLike;
  const hasBadRequestStatus =
    candidate.status === HttpStatus.BAD_REQUEST ||
    candidate.statusCode === HttpStatus.BAD_REQUEST;
  return hasBadRequestStatus && exception instanceof SyntaxError;
}

function extractHttpExceptionDescription(exception: HttpException): string {
  const response = exception.getResponse();
  if (typeof response === 'string' && response.trim().length > 0) {
    return response.trim();
  }
  if (isRecord(response)) {
    const message = response.message;
    if (typeof message === 'string' && message.trim().length > 0) {
      return message.trim();
    }
    if (Array.isArray(message)) {
      const joined = message
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
        .join('; ');
      if (joined.length > 0) {
        return joined;
      }
    }
  }
  if (exception.message.trim().length > 0) {
    return exception.message.trim();
  }
  return 'Invalid request payload.';
}

/**
 * Global NestJS exception filter translating domain, validation, and unexpected errors
 * into contract-compliant OpenAPI ErrorResponsePayload responses.
 */
@Catch()
export class RestExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(RestExceptionFilter.name);

  public catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<JsonHttpResponse>();
    const timestamp = new Date().toISOString();

    if (exception instanceof InvalidButtonIdError) {
      this.sendError(
        response,
        HttpStatus.BAD_REQUEST,
        exception.errorCode,
        this.nonEmpty(
          exception.message,
          'Button Identifier must be an integer between 0 and 127 inclusive.',
        ),
        timestamp,
      );
      return;
    }

    if (exception instanceof InvalidIntensityDirectionError) {
      this.sendError(
        response,
        HttpStatus.BAD_REQUEST,
        exception.errorCode,
        this.nonEmpty(
          exception.message,
          'Intensity Direction must be either INCREASE or DECREASE.',
        ),
        timestamp,
      );
      return;
    }

    if (exception instanceof ButtonMappingNotFoundError) {
      this.sendError(
        response,
        HttpStatus.NOT_FOUND,
        exception.errorCode,
        this.nonEmpty(
          exception.message,
          'No active Button Mapping found for the provided Button Identifier.',
        ),
        timestamp,
      );
      return;
    }

    if (exception instanceof NoActiveLightSelectedError) {
      this.sendError(
        response,
        HttpStatus.CONFLICT,
        exception.errorCode,
        this.nonEmpty(
          exception.message,
          'No Active Light is currently selected for intensity adjustment.',
        ),
        timestamp,
      );
      return;
    }

    if (exception instanceof LightNotDimmableError) {
      this.sendError(
        response,
        HttpStatus.CONFLICT,
        exception.errorCode,
        this.nonEmpty(
          exception.message,
          'Active Light is not a Dimmable Light and does not support intensity adjustment.',
        ),
        timestamp,
      );
      return;
    }

    if (
      exception instanceof HttpException &&
      exception.getStatus() === HttpStatus.BAD_REQUEST
    ) {
      this.sendError(
        response,
        HttpStatus.BAD_REQUEST,
        'INVALID_REQUEST_PAYLOAD',
        extractHttpExceptionDescription(exception),
        timestamp,
      );
      return;
    }

    if (isBadRequestSyntaxError(exception)) {
      this.sendError(
        response,
        HttpStatus.BAD_REQUEST,
        'INVALID_REQUEST_PAYLOAD',
        'Malformed JSON request payload.',
        timestamp,
      );
      return;
    }

    const detail =
      exception instanceof Error ? exception.message : String(exception);
    this.logger.error(`Unexpected REST error: ${detail}`);

    this.sendError(
      response,
      HttpStatus.INTERNAL_SERVER_ERROR,
      'INTERNAL_SERVER_ERROR',
      'An unexpected internal error occurred.',
      timestamp,
    );
  }

  private sendError(
    response: JsonHttpResponse,
    statusCode: number,
    errorCode: string,
    errorDescription: string,
    timestamp: string,
  ): void {
    const payload: ErrorResponsePayload = {
      errors: [
        {
          errorCode,
          timestamp,
          errorDescription,
        },
      ],
    };
    response.status(statusCode).json(payload);
  }

  private nonEmpty(value: string, fallback: string): string {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }
}
