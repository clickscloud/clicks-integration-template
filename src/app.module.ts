import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ClicksExceptionFilter, ClicksIntegrationModule } from '@clickscloud/integration-sdk-nestjs';
import { LoggerModule } from 'nestjs-pino';
import { CATALOG, CatalogModule } from './catalog/catalog.module';
import { AppConfig } from './config/app-config';
import { AppConfigModule } from './config/config.module';
import { HealthModule } from './health/health.module';
import { LaunchModule } from './launch/launch.module';
import { loggerOptions } from './logging';
import { integrationOptions } from './osb/integration-options';
import { OsbModule } from './osb/osb.module';
import { OsbService } from './osb/osb.service';
import { ProductModule } from './product/product.module';
import { Store } from './store/store';
import { StoreModule } from './store/store.module';
import { UsageModule } from './usage/usage.module';
import { WelcomeModule } from './welcome/welcome.module';

/** The integration: configuration, logging, store, your product and the Clicks feature modules. */
@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRootAsync({ inject: [AppConfig], useFactory: loggerOptions }),
    ScheduleModule.forRoot(),
    StoreModule,
    ProductModule,
    ClicksIntegrationModule.forRootAsync({
      imports: [OsbModule, CatalogModule],
      inject: [AppConfig, Store, CATALOG],
      useFactory: integrationOptions,
      osbHandlers: OsbService,
    }),
    LaunchModule,
    UsageModule,
    HealthModule,
    WelcomeModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: ClicksExceptionFilter }],
})
export class AppModule {}
