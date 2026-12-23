import { LightCatalog } from '../../domain/model/light-catalog.aggregate';

export const LIGHT_CATALOG_REPOSITORY = Symbol('LIGHT_CATALOG_REPOSITORY');

/**
 * Outbound Aggregate Root repository for the loaded LightCatalog.
 */
export interface LightCatalogRepository {
  save(catalog: LightCatalog): Promise<void>;
  get(): Promise<LightCatalog>;
}
