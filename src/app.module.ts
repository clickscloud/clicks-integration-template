import { ConfigModule } from '@nestjs/config';
import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ClicksExceptionFilter, ClicksIntegrationModule } from '@clickscloud/integration-sdk-nestjs';
import { LoggerModule } from 'nestjs-pino';
import { CATALOG, CatalogModule } from './catalog';
import { AppConfig, AppConfigModule, validateEnv } from './config';
import { HealthModule } from './health';
import { LaunchModule } from './launch';
import { loggerOptions } from './logging';
import { integrationOptions, OsbModule, OsbService } from './osb';
import { ProductModule } from './product';
import { Store, StoreModule } from './store';
import { UsageModule } from './usage';
import { WelcomeModule } from './welcome';

/** The integration: configuration, logging, store, your product and the Clicks feature modules. */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv, ignoreEnvFile: true, cache: true }),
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
