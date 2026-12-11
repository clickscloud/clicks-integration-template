import { Module } from '@nestjs/common';
import { WelcomeController } from './welcome.controller';

/** The demo landing page. Remove it when you replace the demo product. */
@Module({ controllers: [WelcomeController] })
export class WelcomeModule {}
