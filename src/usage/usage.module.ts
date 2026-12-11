import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { UsageController } from './usage.controller';
import { UsageScheduler } from './usage.scheduler';
import { USAGE_CLOCK, UsageService } from './usage.service';

/** Usage reporting to Clicks: on a schedule and on demand. */
@Module({
  imports: [CatalogModule],
  controllers: [UsageController],
  providers: [UsageService, UsageScheduler, { provide: USAGE_CLOCK, useValue: () => new Date() }],
  exports: [UsageService],
})
export class UsageModule {}
