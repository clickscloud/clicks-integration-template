import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService, type HealthCheckResult } from '@nestjs/terminus';
import { StoreHealthIndicator } from './store.health';

/** `GET /health`: 200 when the store answers, 503 otherwise. */
@Controller('health')
export class HealthController {
  /**
   * @param health - Terminus runner.
   * @param store - Store indicator.
   */
  constructor(
    private readonly health: HealthCheckService,
    private readonly store: StoreHealthIndicator,
  ) {}

  /**
   * Runs the checks.
   * @returns The terminus result.
   */
  @Get()
  @HealthCheck()
  check(): Promise<HealthCheckResult> {
    return this.health.check([() => this.store.check('store')]);
  }
}
