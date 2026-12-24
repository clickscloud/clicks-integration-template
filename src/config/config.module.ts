import { Global, Module } from '@nestjs/common';
import { AppConfig } from './app-config';

/** Provides {@link AppConfig} everywhere, from the environment `AppModule` validated. */
@Global()
@Module({
  providers: [AppConfig],
  exports: [AppConfig],
})
export class AppConfigModule {}
