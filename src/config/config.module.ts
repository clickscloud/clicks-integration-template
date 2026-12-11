import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppConfig } from './app-config';
import { validateEnv } from './env.schema';

/** Validates the environment once at boot and provides {@link AppConfig} everywhere. */
@Global()
@Module({
  imports: [ConfigModule.forRoot({ validate: validateEnv, ignoreEnvFile: true, cache: true })],
  providers: [AppConfig],
  exports: [AppConfig],
})
export class AppConfigModule {}
