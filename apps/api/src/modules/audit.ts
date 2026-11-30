import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { from, mergeMap } from 'rxjs';
import type { AuthRequest } from './auth';
import { Database } from './database';

const VERSIONED: Record<string, string> = {
  notes: 'clinical_notes',
  vitals: 'vital_signs',
  diagnoses: 'diagnoses',
  triage: 'triage_records',
  items: 'lab_order_items',
  orders: 'radiology_orders',
  users: 'users',
  prices: 'service_prices',
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Records who changed or opened clinical data, keeping the version that was replaced. */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(@Inject(Database) private db: Database) {}
  async intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const path = req.path.replace(/^\/api\//, '');
    const parts = path.split('/');
    const isRead = req.method === 'GET';
    if (isRead && !/^patients\/[^/]+\/(record|fhir)$|^billing\/accounts\/./.test(path))
      return next.handle();
    const id = parts.find((p) => UUID.test(p));
    const table = VERSIONED[parts[parts.findIndex((p) => p === id) - 1]];
    let previous: unknown;
    if (req.method === 'PUT' && id && table && table !== 'service_prices') {
      const [row] = await this.db.query(`SELECT * FROM ${table} WHERE id=$1`, [id]);
      if (row) delete row.password_hash;
      previous = row;
    }
    return next.handle().pipe(
      mergeMap((response) =>
        from(
          this.db
            .query(
              'INSERT INTO audit_log(id,actor_id,action,entity_id,request_id,details) VALUES($1,$2,$3,$4,$5,$6)',
              [
                randomUUID(),
                req.user.id,
                `${req.method} ${parts.map((p) => (UUID.test(p) ? ':id' : p)).join('/')}`,
                UUID.test(response?.id || '') ? response.id : id || req.user.id,
                randomUUID(),
                JSON.stringify(previous ? { previous } : {}),
              ],
            )
            // The operation already committed; failing here would invite a duplicate retry.
            .catch((e) => console.error('No se pudo registrar la bitácora:', e.message))
            .then(() => response),
        ),
      ),
    );
  }
}
