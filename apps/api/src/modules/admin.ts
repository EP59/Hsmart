import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Report, StaffUser, User } from '@hsmart/contracts';
import { AccessGuard, AuthRequest, AuthService, Roles, hashPassword } from './auth';
import { AuditInterceptor } from './audit';
import { backup, listBackups } from './backup';
import { settings } from '../config';
import { Database } from './database';
import {
  parse,
  passwordSchema,
  rangeSchema,
  userCreateSchema,
  userUpdateSchema,
  uuid,
} from './validation';

type Row = { label: string; value: number };

@Injectable()
export class AdminService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(AuthService) private auth: AuthService,
  ) {}
  users() {
    return this.db.query<StaffUser>(
      'SELECT id,username,name,role,active FROM users ORDER BY active DESC,name',
    );
  }
  async createUser(actor: User, body: unknown) {
    const u = parse(userCreateSchema, body);
    if (u.role === 'admin' && actor.role !== 'admin')
      throw new ForbiddenException('Solo administración puede crear administradores.');
    const id = randomUUID();
    const [row] = await this.db.query(
      'INSERT INTO users(id,username,name,role,password_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT(username) DO NOTHING RETURNING id',
      [id, u.username, u.name.trim(), u.role, await hashPassword(u.password)],
    );
    if (!row) throw new ConflictException('Ese nombre de usuario ya existe.');
    return { id };
  }
  async updateUser(actor: User, id: string, body: unknown) {
    uuid(id);
    const u = parse(userUpdateSchema, body);
    if (id === actor.id)
      throw new ForbiddenException('No puedes modificar tu propia cuenta desde aquí.');
    const [target] = await this.db.query('SELECT role FROM users WHERE id=$1', [id]);
    if (!target) throw new NotFoundException('Usuario no encontrado.');
    if (actor.role !== 'admin' && (target.role === 'admin' || u.role === 'admin'))
      throw new ForbiddenException('Solo administración puede modificar administradores.');
    await this.db.query(
      'UPDATE users SET name=$2,role=$3,active=$4,password_hash=COALESCE($5,password_hash) WHERE id=$1',
      [id, u.name.trim(), u.role, u.active, u.password ? await hashPassword(u.password) : null],
    );
    return { id };
  }
  async changePassword(user: User, body: unknown) {
    const p = parse(passwordSchema, body);
    const [row] = await this.db.query('SELECT username FROM users WHERE id=$1', [user.id]);
    try {
      await this.auth.login(row.username, p.current);
    } catch {
      throw new ForbiddenException('La contraseña actual no es correcta.');
    }
    await this.db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [
      user.id,
      await hashPassword(p.next),
    ]);
    return { id: user.id };
  }
  /** Clinical content in `details` is deliberately left out of this listing. */
  audit(search = '') {
    return this.db.query(
      `SELECT l.id,u.name AS "actorName",l.action,l.occurred_at AS "occurredAt",
       COALESCE(p.record_number,p2.record_number)::int AS "recordNumber"
       FROM audit_log l JOIN users u ON u.id=l.actor_id
       LEFT JOIN patients p ON p.id=l.entity_id
       LEFT JOIN admissions a ON a.id=l.entity_id LEFT JOIN patients p2 ON p2.id=a.patient_id
       WHERE u.name ILIKE $1 OR l.action ILIKE $1 ORDER BY l.occurred_at DESC LIMIT 200`,
      [
        `%${search
          .trim()
          .slice(0, 100)
          .replace(/[\\%_]/g, '\\$&')}%`,
      ],
    );
  }
  async report(fromDay: string, toDay: string): Promise<Report> {
    const { from, to } = parse(rangeSchema, { from: fromDay, to: toDay });
    const p = [from, to];
    // Every range includes the whole last day.
    // The name comes from configuration; quotes are doubled because it is inlined in SQL.
    const zone = `'${settings.timeZone.replace(/'/g, "''")}'`;
    const during = (column: string) =>
      `${column} >= ($1::date)::timestamp AT TIME ZONE ${zone}
       AND ${column} < ($2::date+1)::timestamp AT TIME ZONE ${zone}`;
    const one = async (sql: string, params: string[] = p) => {
      const [row] = await this.db.query(sql, params);
      return row.v === null ? null : Number(row.v);
    };
    const rows = (sql: string) => this.db.query<Row>(sql, p);
    const count = (table: string, column: string, extra = '') =>
      one(`SELECT COUNT(*) v FROM ${table} WHERE ${during(column)} ${extra}`);
    const beds = { total: 0, occupied: 0, available: 0, cleaning: 0, reserved: 0 };
    for (const b of await this.db.query<{ status: keyof typeof beds; n: number }>(
      'SELECT status,COUNT(*)::int n FROM beds GROUP BY 1',
    )) {
      beds[b.status] = b.n;
      beds.total += b.n;
    }
    return {
      beds,
      admissions: (await count('admissions', 'admitted_at'))!,
      discharges: (await count('admissions', 'discharged_at'))!,
      avgStayDays: await one(
        `SELECT AVG(EXTRACT(EPOCH FROM discharged_at-admitted_at))/86400 v FROM admissions WHERE type<>'outpatient' AND ${during('discharged_at')}`,
      ),
      avgLabHours: await one(
        `SELECT AVG(EXTRACT(EPOCH FROM completed_at-ordered_at))/3600 v FROM lab_orders WHERE ${during('completed_at')}`,
      ),
      avgAlertMinutes: await one(
        `SELECT AVG(EXTRACT(EPOCH FROM ack_at-created_at))/60 v FROM clinical_alerts WHERE ${during('ack_at')}`,
      ),
      openAlerts: (await one('SELECT COUNT(*) v FROM clinical_alerts WHERE ack_at IS NULL', []))!,
      lowStock: (await one(
        'SELECT COUNT(*) v FROM medications WHERE stock<=min_stock OR expires_on<CURRENT_DATE',
        [],
      ))!,
      billed: (await one(
        `SELECT COALESCE(SUM(quantity*unit_price),0) v FROM charges WHERE NOT voided AND ${during('created_at')}`,
      ))!,
      collected: (await one(
        `SELECT COALESCE(SUM(amount),0) v FROM payments WHERE ${during('created_at')}`,
      ))!,
      byService: await rows(
        `SELECT service AS label,COUNT(*)::int AS value FROM admissions WHERE ${during('admitted_at')} GROUP BY 1 ORDER BY 2 DESC`,
      ),
      byDay: await rows(
        `SELECT to_char(d,'DD/MM') AS label,(SELECT COUNT(*)::int FROM admissions
         WHERE admitted_at>=d AT TIME ZONE ${zone} AND admitted_at<(d+INTERVAL '1 day') AT TIME ZONE ${zone}) AS value
         FROM generate_series(GREATEST($1::date,$2::date-30)::timestamp,($2::date)::timestamp,INTERVAL '1 day') d ORDER BY d`,
      ),
      triage: await rows(
        `SELECT level::text AS label,COUNT(*)::int AS value FROM triage_records WHERE ${during('assessed_at')} GROUP BY level ORDER BY level`,
      ),
      diagnoses: await rows(
        `SELECT MIN(concat_ws(' ',code,description)) AS label,COUNT(*)::int AS value FROM diagnoses WHERE ${during('recorded_at')}
         GROUP BY COALESCE(NULLIF(upper(code),''),lower(description)) ORDER BY 2 DESC LIMIT 8`,
      ),
      appointments: await rows(
        `SELECT status AS label,COUNT(*)::int AS value FROM appointments WHERE ${during('starts_at')} GROUP BY 1 ORDER BY 2 DESC`,
      ),
    };
  }
  async backup() {
    return { name: await backup(this.db) };
  }
}

@Controller('api')
@UseGuards(AccessGuard)
@UseInterceptors(AuditInterceptor)
export class AdminController {
  constructor(@Inject(AdminService) private admin: AdminService) {}
  @Get('admin/users') @Roles('admin', 'it') users() {
    return this.admin.users();
  }
  @Post('admin/users') @Roles('admin', 'it') create(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.admin.createUser(r.user, b);
  }
  @Put('admin/users/:id') @Roles('admin', 'it') update(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.admin.updateUser(r.user, id, b);
  }
  @Get('admin/audit') @Roles('admin', 'it') audit(@Query('search') search?: string) {
    return this.admin.audit(search);
  }
  @Get('admin/backups') @Roles('admin', 'it') backups() {
    return listBackups();
  }
  @Post('admin/backups') @Roles('admin', 'it') backup() {
    return this.admin.backup();
  }
  @Get('reports') @Roles('admin', 'director') report(
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    return this.admin.report(from, to);
  }
  @Post('auth/password') password(@Req() r: AuthRequest, @Body() b: unknown) {
    return this.admin.changePassword(r.user, b);
  }
}
