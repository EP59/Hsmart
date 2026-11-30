import 'reflect-metadata';
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { json, Request, Response, NextFunction } from 'express';
import { allowedOrigins, isAllowedOrigin, production, settings } from './config';
import { Database } from './modules/database';
import { AccessGuard, AuthService } from './modules/auth';
import { HospitalService } from './modules/hospital';
import { AuthController, HospitalController } from './modules/controllers';
import { ClinicalService, LabService, PharmacyService } from './modules/clinical';
import {
  ClinicalController,
  LabController,
  PharmacyController,
  RadiologyController,
} from './modules/clinical-controllers';
import { RadiologyService } from './modules/radiology';
import { RealtimeGateway } from './modules/realtime';
import { AuditInterceptor } from './modules/audit';
import { CareService, CareController } from './modules/care';
import { BillingService, BillingController } from './modules/billing';
import { AdminService, AdminController } from './modules/admin';
import { startBackups } from './modules/backup';
import { seed } from './seed';

@Catch()
class HumanErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException) {
      const response = error.getResponse();
      res
        .status(error.getStatus())
        .json(typeof response === 'string' ? { message: response } : response);
    } else {
      console.error('Error de operación:', error instanceof Error ? error.message : 'desconocido');
      res.status(500).json({
        message:
          !production && error instanceof Error
            ? `No se pudo completar la operación: ${error.message}`
            : 'No se pudo completar la operación. Tus datos capturados se conservaron; vuelve a intentarlo.',
      });
    }
  }
}
@Module({
  controllers: [
    AuthController,
    HospitalController,
    ClinicalController,
    LabController,
    PharmacyController,
    RadiologyController,
    CareController,
    BillingController,
    AdminController,
  ],
  providers: [
    {
      provide: Database,
      useFactory: async () => {
        const db = await new Database().open();
        if (settings.autoMigrate) await db.migrate();
        if (settings.demo) await seed(db);
        return db;
      },
    },
    AuthService,
    AccessGuard,
    HospitalService,
    ClinicalService,
    LabService,
    PharmacyService,
    RadiologyService,
    AuditInterceptor,
    CareService,
    BillingService,
    AdminService,
    RealtimeGateway,
  ],
})
class AppModule {}
async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use(helmet());
  // Attachments up to 8 MB travel as base64 data URLs (~10.7 MB) inside JSON.
  app.use(json({ limit: '12mb' }));
  app.use(cookieParser());
  app.enableCors({
    origin: !production ? true : allowedOrigins,
    credentials: true,
  });
  const attempts = new Map<string, { count: number; expires: number }>();
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    if (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
      !isAllowedOrigin(req.headers.origin)
    ) {
      res.status(403).json({ message: 'El origen de la solicitud no está permitido.' });
      return;
    }
    if (req.path === '/api/auth/login' && req.method === 'POST') {
      const now = Date.now();
      for (const [key, value] of attempts) if (value.expires < now) attempts.delete(key);
      const key = req.ip || 'local';
      const entry = attempts.get(key) || { count: 0, expires: now + 5 * 60_000 };
      entry.count++;
      attempts.set(key, entry);
      if (entry.count > 20) {
        res.status(429).json({
          message: 'Demasiados intentos. Espera cinco minutos antes de volver a intentar.',
        });
        return;
      }
    }
    next();
  });
  app.useGlobalFilters(new HumanErrorFilter());
  app.enableShutdownHooks();
  await app.listen(settings.port, '0.0.0.0');
  startBackups(app.get(Database));
  console.log(
    `Hsmart API lista en http://localhost:${settings.port}/api/health (${settings.databaseMode})`,
  );
}
void bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
