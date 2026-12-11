import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { OsbService } from './osb.service';
import { ParameterValidator } from './parameter-validator';

/** The OSB operations; `ClicksIntegrationModule` serves them at `/v2/*`. */
@Module({
  imports: [CatalogModule],
  providers: [OsbService, ParameterValidator],
  exports: [OsbService],
})
export class OsbModule {}
