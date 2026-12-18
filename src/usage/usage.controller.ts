import { Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ClicksSignatureGuard } from '@clickscloud/integration-sdk-nestjs';
import { type PushSummary, UsageService } from './usage.service';

/** `POST /clicks/usage/push`: a signed request that pushes usage now (conformance runs use it). */
@Controller('clicks/usage')
export class UsageController {
  /**
   * @param usage - Runs the push.
   */
  constructor(private readonly usage: UsageService) {}

  /**
   * Pushes usage now.
   * @returns The push summary.
   */
  @Post('push')
  @HttpCode(200)
  @UseGuards(ClicksSignatureGuard)
  push(): Promise<PushSummary> {
    return this.usage.push();
  }
}
