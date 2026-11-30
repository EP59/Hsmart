import {
  Body,
  ConflictException,
  Controller,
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
import type { Account, AccountSummary, Patient, User } from '@hsmart/contracts';
import { AccessGuard, AuthRequest, Roles } from './auth';
import { AuditInterceptor } from './audit';
import { addCharge } from './care-rules';
import { Database, Sql } from './database';
import { patientExtra } from './hospital';
import {
  chargeSchema,
  claimSchema,
  claimStatusSchema,
  parse,
  paymentSchema,
  priceSchema,
  uuid,
} from './validation';

const cents = (n: number) => Math.round(n * 100);

@Injectable()
export class BillingService {
  constructor(@Inject(Database) private db: Database) {}
  accounts(search = '') {
    const value = search.trim().slice(0, 100);
    return this.db.query<AccountSummary>(
      `SELECT * FROM (SELECT p.id AS "patientId",concat_ws(' ',p.given_name,p.family_name) AS "patientName",
       p.record_number::int AS "recordNumber",p.insurer,COALESCE(c.total,0)::float AS total,
       COALESCE(m.paid,0)::float AS paid,(COALESCE(c.total,0)-COALESCE(m.paid,0))::float AS balance
       FROM patients p
       LEFT JOIN (SELECT patient_id,SUM(quantity*unit_price) total FROM charges WHERE NOT voided GROUP BY 1) c ON c.patient_id=p.id
       LEFT JOIN (SELECT patient_id,SUM(amount) paid FROM payments GROUP BY 1) m ON m.patient_id=p.id) x
       WHERE ("patientName" ILIKE $1 OR "recordNumber"::text=$2) AND ($2<>'' OR total>0 OR paid>0)
       ORDER BY balance DESC,"patientName" LIMIT 100`,
      [`%${value.replace(/[\\%_]/g, '\\$&')}%`, value.replace(/^0+(?=\d)/, '')],
    );
  }
  async account(id: string, db: Sql = this.db): Promise<Account> {
    uuid(id);
    const [patient] = await db.query<Patient>(
      `SELECT id,record_number::int AS "recordNumber",given_name AS "givenName",family_name AS "familyName",
       birth_date::text AS "birthDate",provisional,created_at AS "createdAt",${patientExtra} FROM patients WHERE id=$1`,
      [id],
    );
    if (!patient) throw new NotFoundException('Paciente no encontrado.');
    const charges = await db.query<Account['charges'][0]>(
      `SELECT id,code,concept,quantity,unit_price::float AS "unitPrice",(quantity*unit_price)::float AS total,
       voided,created_at AS "createdAt" FROM charges WHERE patient_id=$1 ORDER BY created_at DESC`,
      [id],
    );
    const payments = await db.query<Account['payments'][0]>(
      'SELECT id,amount::float AS amount,method,created_at AS "createdAt" FROM payments WHERE patient_id=$1 ORDER BY created_at DESC',
      [id],
    );
    const claims = await db.query<Account['claims'][0]>(
      `SELECT id,insurer,policy_number AS "policyNumber",amount::float AS amount,status,
       authorization_code AS "authorizationCode",created_at AS "createdAt"
       FROM claims WHERE patient_id=$1 ORDER BY created_at DESC`,
      [id],
    );
    const total = charges.reduce((s, c) => s + (c.voided ? 0 : cents(c.total)), 0);
    const paid = payments.reduce((s, p) => s + cents(p.amount), 0);
    return {
      patient,
      charges,
      payments,
      claims,
      total: total / 100,
      paid: paid / 100,
      balance: (total - paid) / 100,
    };
  }
  /** Serializes money operations on one account so balances cannot be overspent. */
  private locked<T>(patientId: string, fn: (tx: Sql, account: Account) => Promise<T>) {
    uuid(patientId);
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT id FROM patients WHERE id=$1 FOR UPDATE', [patientId]);
      return fn(tx, await this.account(patientId, tx));
    });
  }
  prices() {
    return this.db.query(
      'SELECT code,name,price::float AS price FROM service_prices ORDER BY name',
    );
  }
  async setPrice(code: string, body: unknown) {
    const { price } = parse(priceSchema, body);
    const [row] = await this.db.query(
      'UPDATE service_prices SET price=$2 WHERE code=$1 RETURNING code',
      [code, price],
    );
    if (!row) throw new NotFoundException('Servicio no encontrado.');
    return row;
  }
  charge(user: User, patientId: string, body: unknown) {
    const c = parse(chargeSchema, body);
    return this.locked(patientId, async (tx) => {
      const [price] = await tx.query('SELECT code FROM service_prices WHERE code=$1', [c.code]);
      if (!price) throw new NotFoundException('Servicio no encontrado.');
      await addCharge(tx, user.id, patientId, c.code, null, { quantity: c.quantity });
      return { id: patientId };
    });
  }
  async voidCharge(id: string) {
    uuid(id);
    const [charge] = await this.db.query('SELECT patient_id FROM charges WHERE id=$1', [id]);
    if (!charge) throw new NotFoundException('Cargo no encontrado.');
    return this.locked(charge.patient_id, async (tx, account) => {
      const c = account.charges.find((x) => x.id === id)!;
      if (c.voided) throw new ConflictException('El cargo ya estaba cancelado.');
      if (cents(c.total) > cents(account.balance))
        throw new ConflictException('El cargo ya está pagado y no puede cancelarse.');
      await tx.query('UPDATE charges SET voided=true WHERE id=$1', [id]);
      return { id };
    });
  }
  pay(user: User, patientId: string, body: unknown) {
    const p = parse(paymentSchema, body);
    return this.locked(patientId, async (tx, account) => {
      if (cents(p.amount) > cents(account.balance))
        throw new ConflictException('El pago supera el saldo pendiente.');
      const id = randomUUID();
      await tx.query(
        'INSERT INTO payments(id,patient_id,amount,method,received_by) VALUES($1,$2,$3,$4,$5)',
        [id, patientId, p.amount, p.method, user.id],
      );
      return { id };
    });
  }
  claim(user: User, patientId: string, body: unknown) {
    const { amount } = parse(claimSchema, body);
    return this.locked(patientId, async (tx, account) => {
      const { insurer, policyNumber } = account.patient;
      if (!insurer || !policyNumber)
        throw new ConflictException(
          'Registra la aseguradora y la póliza en los datos del paciente.',
        );
      const open = account.claims
        .filter((c) => c.status === 'pending' || c.status === 'authorized')
        .reduce((s, c) => s + cents(c.amount), 0);
      if (cents(amount) + open > cents(account.balance))
        throw new ConflictException('La solicitud supera el saldo que aún no está en trámite.');
      const id = randomUUID();
      await tx.query(
        'INSERT INTO claims(id,patient_id,insurer,policy_number,amount,created_by) VALUES($1,$2,$3,$4,$5,$6)',
        [id, patientId, insurer, policyNumber, amount, user.id],
      );
      return { id };
    });
  }
  async claimStatus(user: User, id: string, body: unknown) {
    uuid(id);
    const input = parse(claimStatusSchema, body);
    const [row] = await this.db.query('SELECT patient_id FROM claims WHERE id=$1', [id]);
    if (!row) throw new NotFoundException('Solicitud no encontrada.');
    return this.locked(row.patient_id, async (tx, account) => {
      const claim = account.claims.find((c) => c.id === id)!;
      const allowed = {
        pending: ['authorized', 'rejected'],
        authorized: ['paid', 'rejected'],
        rejected: [],
        paid: [],
      };
      if (!(allowed[claim.status] as string[]).includes(input.status))
        throw new ConflictException('La solicitud no permite ese cambio.');
      if (input.status === 'authorized' && !input.authorizationCode?.trim())
        throw new ConflictException('Escribe el número de autorización.');
      if (input.status === 'paid') {
        if (cents(claim.amount) > cents(account.balance))
          throw new ConflictException('El pago de la aseguradora supera el saldo pendiente.');
        await tx.query(
          "INSERT INTO payments(id,patient_id,amount,method,claim_id,received_by) VALUES($1,$2,$3,'insurer',$4,$5)",
          [randomUUID(), row.patient_id, claim.amount, id, user.id],
        );
      }
      await tx.query(
        'UPDATE claims SET status=$2,authorization_code=COALESCE($3,authorization_code) WHERE id=$1',
        [id, input.status, input.authorizationCode],
      );
      return { id };
    });
  }
}

@Controller('api/billing')
@UseGuards(AccessGuard)
@UseInterceptors(AuditInterceptor)
@Roles('admin', 'billing')
export class BillingController {
  constructor(@Inject(BillingService) private billing: BillingService) {}
  @Get('accounts') accounts(@Query('search') search?: string) {
    return this.billing.accounts(search);
  }
  @Get('accounts/:id') account(@Param('id') id: string) {
    return this.billing.account(id);
  }
  @Get('prices') prices() {
    return this.billing.prices();
  }
  @Put('prices/:code') setPrice(@Param('code') code: string, @Body() b: unknown) {
    return this.billing.setPrice(code, b);
  }
  @Post('accounts/:id/charges') charge(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.billing.charge(r.user, id, b);
  }
  @Post('charges/:id/void') voidCharge(@Param('id') id: string) {
    return this.billing.voidCharge(id);
  }
  @Post('accounts/:id/payments') pay(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.billing.pay(r.user, id, b);
  }
  @Post('accounts/:id/claims') claim(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.billing.claim(r.user, id, b);
  }
  @Put('claims/:id') claimStatus(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Body() b: unknown,
  ) {
    return this.billing.claimStatus(r.user, id, b);
  }
}
