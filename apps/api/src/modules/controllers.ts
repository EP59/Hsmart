import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AccessGuard, AuthRequest, AuthService, Roles } from './auth';
import { HospitalService } from './hospital';
import { Database } from './database';
import { loginSchema, parse } from './validation';
import { production, settings } from '../config';

const cookieOptions = {
  httpOnly: true,
  secure: production,
  sameSite: 'strict' as const,
  path: '/',
};
@Controller('api')
export class AuthController {
  constructor(
    @Inject(AuthService) private auth: AuthService,
    @Inject(Database) private db: Database,
  ) {}
  @Get('health') async health() {
    await this.db.query('SELECT 1');
    return { status: 'ok' };
  }
  @Get('config') config() {
    return {
      demo: settings.demo,
      realtime: settings.realtime,
      pollIntervalMs: settings.realtime === 'polling' ? 10000 : 20000,
    };
  }
  @Post('auth/login') async login(
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const input = parse(loginSchema, body);
    const { token, user } = await this.auth.login(input.username, input.password);
    res.cookie('hsmart_session', token, { ...cookieOptions, maxAge: 8 * 60 * 60 * 1000 });
    return user;
  }
  @Post('auth/logout') logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('hsmart_session', cookieOptions);
    return { ok: true };
  }
  @UseGuards(AccessGuard)
  @Get('auth/me')
  me(@Req() req: AuthRequest) {
    return req.user;
  }
}
@Controller('api')
@UseGuards(AccessGuard)
export class HospitalController {
  constructor(@Inject(HospitalService) private hospital: HospitalService) {}
  @Get('snapshot') snapshot(@Req() req: AuthRequest) {
    return this.hospital.snapshot(req.user);
  }
  @Get('patients') @Roles('admin', 'admission', 'nursing') patients(
    @Query('search') search?: string,
  ) {
    return this.hospital.patients(search);
  }
  @Post('patients') @Roles('admin', 'admission') patient(
    @Req() req: AuthRequest,
    @Headers('idempotency-key') key: string,
    @Body() body: unknown,
  ) {
    return this.hospital.createPatient(req.user, key, body);
  }
  @Post('admissions') @Roles('admin', 'admission') admission(
    @Req() req: AuthRequest,
    @Headers('idempotency-key') key: string,
    @Body() body: unknown,
  ) {
    return this.hospital.createAdmission(req.user, key, body);
  }
  @Post('beds/:id/assign') @Roles('admin', 'admission', 'nursing') assign(
    @Req() req: AuthRequest,
    @Headers('idempotency-key') key: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.hospital.assign(req.user, key, id, body);
  }
  @Post('admissions/:id/discharge') @Roles('admin', 'nursing') discharge(
    @Req() req: AuthRequest,
    @Headers('idempotency-key') key: string,
    @Param('id') id: string,
  ) {
    return this.hospital.discharge(req.user, key, id);
  }
  @Post('beds/:id/cleaning/start') @Roles('admin', 'cleaning', 'nursing') start(
    @Req() req: AuthRequest,
    @Headers('idempotency-key') key: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.hospital.cleaning(req.user, key, id, body, false);
  }
  @Post('beds/:id/cleaning/complete') @Roles('admin', 'cleaning', 'nursing') complete(
    @Req() req: AuthRequest,
    @Headers('idempotency-key') key: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.hospital.cleaning(req.user, key, id, body, true);
  }
}
