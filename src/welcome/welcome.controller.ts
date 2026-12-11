import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { renderPage } from '../launch/launch-page';
import { PAGE_HEADERS } from '../launch/launch.service';

const MAX_TENANT_LENGTH = 64;

/** `GET /welcome`: where {@link DemoProduct} sends a member after a launch. Remove it with the demo product. */
@Controller('welcome')
export class WelcomeController {
  /**
   * Confirms the launch worked.
   * @param tenant - The demo tenant id from the launch redirect.
   * @param response - The Express response.
   */
  @Get()
  show(@Query('tenant') tenant: unknown, @Res() response: Response): void {
    const name = typeof tenant === 'string' && tenant ? ` for ${tenant.slice(0, MAX_TENANT_LENGTH)}` : '';
    const message = `Clicks signed you in${name}. This is the template's demo page: replace src/product/demo-product.ts to send members to your own app.`;
    response
      .status(200)
      .set(PAGE_HEADERS)
      .send(renderPage({ title: 'Launch successful', message }));
  }
}
