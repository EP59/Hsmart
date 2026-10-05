import 'reflect-metadata';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chmod, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from '../src/modules/database';
import { HospitalService } from '../src/modules/hospital';
import { AuthService } from '../src/modules/auth';
import { seed } from '../src/seed';
import type { Bed, User } from '@hsmart/contracts';

let db: Database, service: HospitalService, admin: User;
before(async () => {
  db = await new Database().open(true);
  await db.migrate();
  await seed(db);
  service = new HospitalService(db);
  [admin] = await db.query<User>("SELECT id,name,role FROM users WHERE username='admin'");
});
after(async () => {
  await db.onModuleDestroy();
});
const newPatient = () =>
  service.createPatient(admin, randomUUID(), {
    givenName: 'Prueba',
    familyName: randomUUID(),
    birthDate: '1990-01-01',
    provisional: false,
  });
async function newAdmission() {
  const patient = await newPatient();
  return service.createAdmission(admin, randomUUID(), {
    patientId: patient.id,
    type: 'hospitalization',
    service: 'Medicina interna',
    critical: false,
  });
}
test('valida fechas imposibles y permite identidad provisional', async () => {
  assert.throws(() =>
    service.createPatient(admin, randomUUID(), {
      givenName: 'Ana',
      familyName: 'Prueba',
      birthDate: '2025-02-30',
    }),
  );
  assert.throws(() =>
    service.createPatient(admin, randomUUID(), { givenName: '', familyName: 'Prueba' }),
  );
  const p = await service.createPatient(admin, randomUUID(), {
    givenName: 'Desconocido 01',
    provisional: true,
  });
  assert.equal(p.provisional, true);
});
test('reintentos concurrentes con la misma clave generan un solo paciente y evento', async () => {
  const key = randomUUID(),
    body = { givenName: 'Idempotencia', familyName: 'Prueba' };
  const results = await Promise.all([
    service.createPatient(admin, key, body),
    service.createPatient(admin, key, body),
  ]);
  assert.equal(results[0].id, results[1].id);
  const rows = await db.query('SELECT * FROM outbox WHERE entity_id=$1', [results[0].id]);
  assert.equal(rows.length, 1);
  await assert.rejects(
    service.createPatient(admin, key, { ...body, givenName: 'Cambio' }),
    /solicitud cambió/,
  );
});
test('impide dos ingresos activos para el mismo paciente', async () => {
  const patient = await newPatient(),
    input = { patientId: patient.id, type: 'emergency', service: 'Urgencias' };
  await service.createAdmission(admin, randomUUID(), input);
  await assert.rejects(service.createAdmission(admin, randomUUID(), input), /asignación activa/);
});
test('dos asignaciones simultáneas no pueden ocupar la misma cama', async () => {
  const bed = (await service.snapshot(admin)).beds.find((b) => b.status === 'available')!;
  const [first, second] = await Promise.all([newAdmission(), newAdmission()]);
  const results = await Promise.allSettled([
    service.assign(admin, randomUUID(), bed.id, { admissionId: first.id, version: bed.version }),
    service.assign(admin, randomUUID(), bed.id, { admissionId: second.id, version: bed.version }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
  const active = await db.query('SELECT * FROM assignments WHERE bed_id=$1 AND ended_at IS NULL', [
    bed.id,
  ]);
  assert.equal(active.length, 1);
});
test('alta → inicio de limpieza → preparación confirmada → disponible; rechaza versiones obsoletas', async () => {
  let bed = (await service.snapshot(admin)).beds.find((b) => b.status === 'occupied')!;
  const id = bed.id;
  await service.discharge(admin, randomUUID(), bed.admissionId!);
  bed = (await service.snapshot(admin)).beds.find((b) => b.id === id)!;
  assert.equal(bed.status, 'cleaning');
  assert.equal(bed.patientName, null);
  await assert.rejects(
    service.cleaning(admin, randomUUID(), id, { version: bed.version }, true),
    /etapa de limpieza/,
  );
  await service.cleaning(admin, randomUUID(), id, { version: bed.version }, false);
  await assert.rejects(
    service.cleaning(admin, randomUUID(), id, { version: bed.version }, true),
    /cama cambió/,
  );
  bed = (await service.snapshot(admin)).beds.find((b) => b.id === id)!;
  assert.ok(bed.cleaningStartedAt);
  await service.cleaning(admin, randomUUID(), id, { version: bed.version }, true);
  bed = (await service.snapshot(admin)).beds.find((b) => b.id === id)!;
  assert.equal(bed.status, 'available');
  assert.equal(bed.cleaningStartedAt, null);
  const audit = await db.query('SELECT action FROM audit_log WHERE entity_id=$1', [id]);
  assert.deepEqual(audit.map((a) => a.action).sort(), ['cleaning.completed', 'cleaning.started']);
});
test('una admisión no puede tener dos camas activas y el intento fallido revierte todos sus cambios', async () => {
  const admission = await newAdmission();
  const available = (await service.snapshot(admin)).beds.filter((b) => b.status === 'available');
  assert.ok(available.length >= 2);
  await service.assign(admin, randomUUID(), available[0].id, {
    admissionId: admission.id,
    version: available[0].version,
  });
  const key = randomUUID();
  await assert.rejects(
    service.assign(admin, key, available[1].id, {
      admissionId: admission.id,
      version: available[1].version,
    }),
  );
  const [unchanged] = await db.query<Bed>('SELECT * FROM beds WHERE id=$1', [available[1].id]);
  assert.equal(unchanged.status, 'available');
  assert.equal((await db.query('SELECT * FROM idempotency WHERE key=$1', [key])).length, 0);
});
test('limpieza recibe estados operativos sin identidades ni ingresos', async () => {
  const [user] = await db.query<User>("SELECT id,name,role FROM users WHERE username='limpieza'");
  const result = await service.snapshot(user);
  assert.equal(result.admissions.length, 0);
  assert.ok(
    result.beds.every(
      (b) =>
        b.patientName === null && b.recordNumber === null && b.admissionId === null && !b.critical,
    ),
  );
});
test('autenticación valida contraseña, firma y usuario activo', async () => {
  const auth = new AuthService(db);
  await assert.rejects(auth.login('admin', 'incorrecta'));
  const session = await auth.login('admin', 'DemoHsmart2026!');
  assert.equal((await auth.verify(session.token)).role, 'admin');
  await assert.rejects(auth.verify(session.token + 'alterado'));
  await db.query("UPDATE users SET active=false WHERE username='admin'");
  await assert.rejects(auth.verify(session.token));
  await db.query("UPDATE users SET active=true WHERE username='admin'");
});

test('la base local conserva los datos al cerrar y reabrir en Windows', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'hsmart-restart-'));
  const first = await new Database().open(false, directory);
  await first.query('CREATE TABLE restart_probe (value TEXT)');
  await first.query('INSERT INTO restart_probe VALUES ($1)', ['persistido']);
  await first.onModuleDestroy();
  if (process.platform === 'win32') await chmod(directory, 0o444);
  const second = await new Database().open(false, directory);
  try {
    assert.deepEqual(await second.query('SELECT value FROM restart_probe'), [
      { value: 'persistido' },
    ]);
  } finally {
    await second.onModuleDestroy();
  }
});
