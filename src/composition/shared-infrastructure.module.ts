import { Module } from '@nestjs/common';
import { InProcessAsyncEventBusAdapter } from '../adapters/out/events/in-process-async-event-bus.adapter';
import { ConsoleLoggerAdapter } from '../adapters/out/system/console-logger.adapter';
import { SystemClockAdapter } from '../adapters/out/system/system-clock.adapter';
import { UuidCommandIdGeneratorAdapter } from '../adapters/out/system/uuid-command-id-generator.adapter';
import type { ClockPort } from '../ports/out/shared/clock.port';
import type { CommandIdGeneratorPort } from '../ports/out/shared/command-id-generator.port';
import type { LoggerPort } from '../ports/out/shared/logger.port';
import {
  CLOCK_PORT,
  COMMAND_ID_GENERATOR_PORT,
  DOMAIN_EVENT_PUBLISHER,
  IN_PROCESS_ASYNC_EVENT_BUS,
  LOGGER_PORT,
} from './tokens';

@Module({
  providers: [
    {
      provide: CLOCK_PORT,
      useFactory: (): ClockPort => new SystemClockAdapter(),
    },
    {
      provide: COMMAND_ID_GENERATOR_PORT,
      useFactory: (): CommandIdGeneratorPort =>
        new UuidCommandIdGeneratorAdapter(),
    },
    {
      provide: LOGGER_PORT,
      useFactory: (): LoggerPort => new ConsoleLoggerAdapter(),
    },
    {
      provide: IN_PROCESS_ASYNC_EVENT_BUS,
      inject: [LOGGER_PORT],
      useFactory: (logger: LoggerPort): InProcessAsyncEventBusAdapter =>
        new InProcessAsyncEventBusAdapter(logger),
    },
    {
      provide: DOMAIN_EVENT_PUBLISHER,
      useExisting: IN_PROCESS_ASYNC_EVENT_BUS,
    },
  ],
  exports: [
    CLOCK_PORT,
    COMMAND_ID_GENERATOR_PORT,
    LOGGER_PORT,
    IN_PROCESS_ASYNC_EVENT_BUS,
    DOMAIN_EVENT_PUBLISHER,
  ],
})
export class SharedInfrastructureModule {}
