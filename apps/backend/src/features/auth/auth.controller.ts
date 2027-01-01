import { Controller, Get, HttpStatus, NotFoundException, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { User } from '@supabase/supabase-js';
import { Response } from 'express';

import { CurrentUser, Public } from './auth.decorator';
import { createLocalLoginLink, getLocalLoginEmail } from './local-login';

@ApiBearerAuth()
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  @Get('me')
  @ApiOperation({
    summary: 'Get the currently authenticated user',
    description:
      'Resolves the current Supabase user from the Bearer token and returns it as-is, including fields such as id, email and metadata. Requires a valid Authorization header.',
  })
  getMe(@CurrentUser() user: User) {
    return user;
  }

  /**
   * Self-host only (see ./local-login.ts): 404 unless LOCAL_LOGIN_EMAIL is set.
   * `@Res({ passthrough: false })` because the global inbound interceptor would
   * otherwise wrap the response in the JSON envelope instead of redirecting
   * (same escape hatch as job-filter-watchlist/controller.ts).
   */
  @Public()
  @Get('local-login')
  @ApiExcludeEndpoint()
  async localLogin(
    @Query('redirect_to') redirectTo: string | undefined,
    @Res({ passthrough: false }) res: Response,
  ): Promise<void> {
    const email = getLocalLoginEmail();
    if (!email) throw new NotFoundException();

    const link = await createLocalLoginLink(email, redirectTo);
    res.redirect(HttpStatus.FOUND, link);
  }
}
