import { LightCatalog } from '../../../domain/model/light-control/light-catalog.aggregate';
import type { LightCatalogRepository } from '../../../ports/out/light-control/light-catalog.repository';

/**
 * Per-instance in-memory Aggregate Root repository for the active LightCatalog.
 */
export class InMemoryLightCatalogRepository implements LightCatalogRepository {
  private catalog: LightCatalog = LightCatalog.empty();

  public save(catalog: LightCatalog): Promise<void> {
    this.catalog = catalog;
    return Promise.resolve();
  }

  public get(): Promise<LightCatalog> {
    return Promise.resolve(this.catalog);
  }
}
