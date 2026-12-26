import type { ButtonMapping } from '../../domain/model/light-control/button-mapping.vo';
import type { LightId } from '../../domain/model/shared/light-id.vo';
import { MappedLightStateObservation } from '../../domain/model/shared/mapped-light-state-observation.vo';
import { MappedLightStatesSynchronizedEvent } from '../../domain/model/shared/mapped-light-states-synchronized.event';
import type {
  SynchronizeMappedLightStatesRequest,
  SynchronizeMappedLightStatesResult,
  SynchronizeMappedLightStatesUseCase,
} from '../../ports/in/light-control/synchronize-mapped-light-states.use-case';
import type { ActiveLightRepository } from '../../ports/out/light-control/active-light.repository';
import type { HueBridgePort } from '../../ports/out/light-control/hue-bridge.port';
import type { LightCatalogRepository } from '../../ports/out/light-control/light-catalog.repository';
import type { ClockPort } from '../../ports/out/shared/clock.port';
import type { DomainEventPublisher } from '../../ports/out/shared/domain-event-publisher.port';
import type { LoggerPort } from '../../ports/out/shared/logger.port';

/**
 * Inbound application service synchronizing observed Hue Bridge Light States for all actively mapped
 * Hue Lights, atomically updating Active Light tracking, and emitting MappedLightStatesSynchronizedEvent
 * for accepted non-stale observations.
 */
export class SynchronizeMappedLightStatesService
  implements SynchronizeMappedLightStatesUseCase
{
  private inProgress = false;

  public constructor(
    private readonly lightCatalogRepository: LightCatalogRepository,
    private readonly activeLightRepository: ActiveLightRepository,
    private readonly hueBridgePort: HueBridgePort,
    private readonly domainEventPublisher: DomainEventPublisher,
    private readonly clockPort: ClockPort,
    private readonly logger: LoggerPort,
  ) {}

  public async execute(
    request: SynchronizeMappedLightStatesRequest,
  ): Promise<SynchronizeMappedLightStatesResult> {
    if (this.inProgress) {
      this.logger.info(
        `[SynchronizeMappedLightStatesService] Skipping overlapping ${request.phase} synchronization cycle already in progress`,
      );
      return {
        outcome: 'SKIPPED_IN_PROGRESS',
        phase: request.phase,
      };
    }

    this.inProgress = true;
    try {
      const catalog = await this.lightCatalogRepository.get();
      if (catalog.mappings.length === 0) {
        const currentActiveLight = await this.activeLightRepository.get();
        return {
          outcome: 'COMPLETED',
          phase: request.phase,
          synchronizedObservations: Object.freeze([]),
          failedLightIds: Object.freeze([]),
          activeLightId: currentActiveLight.lightId,
        };
      }

      const preQueryToggleRevisions = (await this.activeLightRepository.get())
        .lightToggleRevisions;

      const sortedMappings = [...catalog.mappings].sort(
        (left, right) => left.buttonId.value - right.buttonId.value,
      );
      const mappingsByLightId = new Map<
        string,
        { readonly lightId: LightId; readonly mappings: ButtonMapping[] }
      >();
      for (const mapping of sortedMappings) {
        const key = mapping.lightId.value;
        const existing = mappingsByLightId.get(key);
        if (existing !== undefined) {
          existing.mappings.push(mapping);
        } else {
          mappingsByLightId.set(key, {
            lightId: mapping.lightId,
            mappings: [mapping],
          });
        }
      }

      const uniqueLightIds = Array.from(
        mappingsByLightId.values(),
        (group) => group.lightId,
      );
      const queryOutcomes =
        await this.hueBridgePort.queryLightStatesWithReachability(
          uniqueLightIds,
        );

      const observations: MappedLightStateObservation[] = [];
      const failedLightIds: LightId[] = [];

      for (const outcome of queryOutcomes) {
        switch (outcome.outcome) {
          case 'SUCCESS': {
            const group = mappingsByLightId.get(outcome.lightId.value);
            if (group === undefined) {
              break;
            }
            const observedState = outcome.reading.resolveObservedLightState();
            for (const mapping of group.mappings) {
              observations.push(
                MappedLightStateObservation.create(
                  mapping.buttonId,
                  mapping.lightId,
                  observedState,
                ),
              );
            }
            break;
          }
          case 'FAILED': {
            failedLightIds.push(outcome.lightId);
            this.logger.error(
              `[SynchronizeMappedLightStatesService] Failed to query Hue Bridge light state for lightId=${outcome.lightId.value} during ${request.phase} sync: ${outcome.errorMessage}`,
            );
            break;
          }
          default: {
            const exhaustiveCheck: never = outcome;
            throw new Error(
              `Unsupported HueLightSyncQueryOutcome: ${String(exhaustiveCheck)}`,
            );
          }
        }
      }

      observations.sort(
        (left, right) => left.buttonId.value - right.buttonId.value,
      );

      if (observations.length === 0) {
        const currentActiveLight = await this.activeLightRepository.get();
        return {
          outcome: 'COMPLETED',
          phase: request.phase,
          synchronizedObservations: Object.freeze([]),
          failedLightIds: Object.freeze([...failedLightIds]),
          activeLightId: currentActiveLight.lightId,
        };
      }

      const synchronizedAt = this.clockPort.now();
      const { acceptedObservations, activeLightId } =
        await this.activeLightRepository.update((activeLight) => ({
          acceptedObservations: activeLight.recordSynchronizedLightStates(
            observations,
            request.phase,
            synchronizedAt,
            preQueryToggleRevisions,
          ),
          activeLightId: activeLight.lightId,
        }));

      if (acceptedObservations.length > 0) {
        await this.domainEventPublisher.publish(
          MappedLightStatesSynchronizedEvent.create(
            request.phase,
            acceptedObservations,
            synchronizedAt,
          ),
        );
      }

      return {
        outcome: 'COMPLETED',
        phase: request.phase,
        synchronizedObservations: acceptedObservations,
        failedLightIds: Object.freeze([...failedLightIds]),
        activeLightId,
      };
    } finally {
      this.inProgress = false;
    }
  }
}
