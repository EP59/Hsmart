import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { scrypt as scryptCallback, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { SignJWT, jwtVerify } from 'jose';
import type { Request } from 'express';
import type { Role, User } from '@hsmart/contracts';
import { Database } from './database';
import { settings } from '../config';

const scrypt = promisify(scryptCallback);
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const hash = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${hash.toString('hex')}`;
}
async function matches(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  const expected = Buffer.from(hash, 'hex');
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}
export type AuthRequest = Request & { user: User };
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
@Injectable()
export class AuthService {
  constructor(@Inject(Database) private db: Database) {}
  async login(username: string, password: string) {
    const [row] = await this.db.query('SELECT * FROM users WHERE username=$1 AND active=true', [
      username,
    ]);
    if (!row || !(await matches(password, row.password_hash)))
      throw new UnauthorizedException('Usuario o contraseña incorrectos.');
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(row.id)
      .setIssuer('hsmart')
      .setAudience('hsmart-web')
      .setIssuedAt()
      .setExpirationTime('8h')
      .sign(new TextEncoder().encode(settings.secret));
    return { token, user: { id: row.id, name: row.name, role: row.role } as User };
  }
  async verify(token?: string): Promise<User> {
    if (!token) throw new UnauthorizedException('Inicia sesión para continuar.');
    try {
      const { payload } = await jwtVerify(token, new TextEncoder().encode(settings.secret), {
        algorithms: ['HS256'],
        issuer: 'hsmart',
        audience: 'hsmart-web',
      });
      const [row] = await this.db.query(
        'SELECT id,name,role FROM users WHERE id=$1 AND active=true',
        [payload.sub],
      );
      if (!row) throw new Error('Inactive user');
      return row as User;
    } catch {
      throw new UnauthorizedException('Tu sesión terminó. Inicia sesión nuevamente.');
    }
  }
}
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private auth: AuthService,
    @Inject(Reflector) private reflector: Reflector,
  ) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    req.user = await this.auth.verify(req.cookies?.hsmart_session);
    const roles = this.reflector.getAllAndOverride<Role[]>('roles', [
      context.getHandler(),
      context.getClass(),
    ]);
    if (roles && !roles.includes(req.user.role))
      throw new ForbiddenException('Tu rol no tiene permiso para esta acción.');
    return true;
  }
}
