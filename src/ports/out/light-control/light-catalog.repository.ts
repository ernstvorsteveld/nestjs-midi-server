import { LightCatalog } from '../../../domain/model/light-control/light-catalog.aggregate';

/**
 * Outbound Aggregate Root repository for the loaded LightCatalog.
 */
export interface LightCatalogRepository {
  save(catalog: LightCatalog): Promise<void>;
  get(): Promise<LightCatalog>;
}
