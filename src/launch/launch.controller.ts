import { Body, Controller, HttpCode, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { LAUNCH_TOKEN_FIELD } from '@clickscloud/integration-sdk';
import { LaunchService, PAGE_HEADERS } from './launch.service';

/** `POST /clicks/launch`: the `launch_url` in the catalogue. Clicks form-POSTs `launch_token` here. */
@Controller('clicks/launch')
export class LaunchController {
  /**
   * @param launch - Verifies the token and picks the page.
   */
  constructor(private readonly launch: LaunchService) {}

  /**
   * Signs the member in or shows why not.
   * @param form - The urlencoded form.
   * @param response - The Express response.
   */
  @Post()
  @HttpCode(200)
  async open(@Body() form: Record<string, unknown>, @Res() response: Response): Promise<void> {
    const token = form[LAUNCH_TOKEN_FIELD];
    const page = await this.launch.open(typeof token === 'string' ? token : undefined);
    response.status(page.status).set(PAGE_HEADERS);
    if (page.location) response.location(page.location);
    response.send(page.html);
  }
}
