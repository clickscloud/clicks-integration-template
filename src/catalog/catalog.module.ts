import { Module } from '@nestjs/common';
import type { Catalog } from '@clickscloud/integration-sdk';
import { AppConfig } from '../config';
import { buildCatalog } from './catalog';

/** Injection token of the {@link Catalog}. */
export const CATALOG = Symbol('CATALOG');

/** Provides the catalogue, built once from the configuration. */
@Module({
  providers: [
    {
      provide: CATALOG,
      inject: [AppConfig],
      useFactory: (config: AppConfig): Catalog => buildCatalog(config.publicUrl, config.slug),
    },
  ],
  exports: [CATALOG],
})
export class CatalogModule {}
