// Integration tests: boots the real controllers, guards and services against an
// in-memory PGlite database (the local .data directory is never touched).
import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, restore } from '../src/modules/backup';
import { labAlert, matchesAllergy } from '../src/modules/care-rules';
import type { AddressInfo } from 'node:net';
import { INestApplication, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { json } from 'express';
import { Database } from '../src/modules/database';
import { AccessGuard, AuthService } from '../src/modules/auth';
import { HospitalService } from '../src/modules/hospital';
import { AuthController, HospitalController } from '../src/modules/controllers';
import { ClinicalService, LabService, PharmacyService } from '../src/modules/clinical';
import {
  ClinicalController,
  LabController,
  PharmacyController,
  RadiologyController,
} from '../src/modules/clinical-controllers';
import { RadiologyService } from '../src/modules/radiology';
import { AuditInterceptor } from '../src/modules/audit';
import { CareService, CareController } from '../src/modules/care';
import { BillingService, BillingController } from '../src/modules/billing';
import { AdminService, AdminController } from '../src/modules/admin';
import { seed } from '../src/seed';

class TestModule {}
Module({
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
        const db = await new Database().open(true);
        await db.migrate();
        await seed(db);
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
  ],
})(TestModule);

let app: INestApplication;
let base = '';
const sessions: Record<string, string> = {};

async function call(
  user: string | null,
  method: string,
  path: string,
  body?: unknown,
  key: string = randomUUID(),
) {
  const response = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
      ...(user ? { Cookie: sessions[user] } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data: any = await response.json().catch(() => null);
  return { status: response.status, data };
}

async function login(username: string) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'DemoHsmart2026!' }),
  });
  assert.equal(response.status, 201, `login ${username}`);
  sessions[username] = response.headers.get('set-cookie')!.split(';')[0];
}

before(async () => {
  app = await NestFactory.create(TestModule, { bodyParser: false, logger: false });
  app.use(json({ limit: '12mb' }));
  app.use(cookieParser());
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  for (const u of [
    'admin',
    'doctor',
    'enfermeria',
    'limpieza',
    'laboratorio',
    'farmacia',
    'admision',
    'direccion',
    'facturacion',
    'imagenologia',
    'sistemas',
  ])
    await login(u);
});
after(async () => {
  await app?.close();
});

describe('autenticación y permisos', () => {
  test('rechaza credenciales incorrectas y sesiones ausentes', async () => {
    const bad = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'incorrecta' }),
    });
    assert.equal(bad.status, 401);
    assert.equal((await call(null, 'GET', '/snapshot')).status, 401);
  });
  test('limpieza no ve datos de pacientes ni puede registrar', async () => {
    const snap = await call('limpieza', 'GET', '/snapshot');
    assert.equal(snap.status, 200);
    assert.deepEqual(snap.data.admissions, []);
    assert.ok(snap.data.beds.every((b: any) => b.patientName === null));
    const create = await call('limpieza', 'POST', '/patients', {
      givenName: 'X',
      familyName: 'Y',
    });
    assert.equal(create.status, 403);
  });
});

describe('directorio de pacientes', () => {
  test('filtra por ingreso activo', async () => {
    const patient = await call('admin', 'POST', '/patients', {
      givenName: 'Filtro',
      familyName: 'Ingreso',
      birthDate: null,
      provisional: false,
    });
    assert.equal(patient.status, 201);
    const ids = async (admission: string) =>
      (await call('admin', 'GET', `/patients?search=Filtro&admission=${admission}`)).data.map(
        (p: any) => p.id,
      );
    assert.ok((await ids('inactive')).includes(patient.data.id));
    assert.ok(!(await ids('active')).includes(patient.data.id));
    const admission = await call('admin', 'POST', '/admissions', {
      patientId: patient.data.id,
      type: 'emergency',
      service: 'Urgencias',
      critical: false,
    });
    assert.equal(admission.status, 201);
    assert.ok((await ids('active')).includes(patient.data.id));
    assert.ok(!(await ids('inactive')).includes(patient.data.id));
    assert.ok((await ids('all')).includes(patient.data.id));
  });
});

describe('flujo de camas', () => {
  test('paciente → ingreso → cama → alta → limpieza → disponible', async () => {
    const patient = await call('admin', 'POST', '/patients', {
      givenName: 'Prueba',
      familyName: 'Flujo',
      birthDate: '1990-01-01',
      provisional: false,
    });
    assert.equal(patient.status, 201);
    const admission = await call('admin', 'POST', '/admissions', {
      patientId: patient.data.id,
      type: 'hospitalization',
      service: 'Medicina interna',
      critical: false,
    });
    assert.equal(admission.status, 201);
    const snap = (await call('admin', 'GET', '/snapshot')).data;
    const bed = snap.beds.find((b: any) => b.status === 'available');
    const assign = await call('admin', 'POST', `/beds/${bed.id}/assign`, {
      admissionId: admission.data.id,
      version: bed.version,
    });
    assert.equal(assign.status, 201);
    const discharge = await call('admin', 'POST', `/admissions/${admission.data.id}/discharge`, {});
    assert.equal(discharge.status, 201);
    assert.equal(
      (await call('admin', 'POST', `/admissions/${admission.data.id}/discharge`, {})).status,
      409,
    );
    const complete = await call('limpieza', 'POST', `/beds/${bed.id}/cleaning/complete`, {
      version: 1,
    });
    assert.equal(complete.status, 201);
    const after = (await call('admin', 'GET', '/snapshot')).data;
    assert.equal(after.beds.find((b: any) => b.id === bed.id).status, 'available');
  });
  test('un reingreso conserva el historial del ingreso anterior', async () => {
    const patient = await call('admin', 'POST', '/patients', {
      givenName: 'Prueba',
      familyName: 'Reingreso',
      birthDate: null,
      provisional: false,
    });
    const first = await call('admin', 'POST', '/admissions', {
      patientId: patient.data.id,
      type: 'hospitalization',
      service: 'Cirugía general',
      critical: false,
    });
    assert.equal(first.status, 201, JSON.stringify(first.data));
    const snap = (await call('admin', 'GET', '/snapshot')).data;
    const bed = snap.beds.find((b: any) => b.status === 'available');
    await call('admin', 'POST', `/beds/${bed.id}/assign`, {
      admissionId: first.data.id,
      version: bed.version,
    });
    const note = await call('doctor', 'POST', `/admissions/${first.data.id}/notes`, {
      type: 'discharge_summary',
      content: 'Alta por mejoría.',
    });
    assert.equal(note.status, 201, JSON.stringify(note.data));
    await call('admin', 'POST', `/admissions/${first.data.id}/discharge`, {});
    const second = await call('admin', 'POST', '/admissions', {
      patientId: patient.data.id,
      type: 'emergency',
      service: 'Urgencias',
      critical: false,
    });
    assert.equal(second.status, 201);
    const record = (await call('doctor', 'GET', `/patients/${patient.data.id}/record`)).data;
    assert.equal(record.admissions.length, 2);
    assert.equal(record.activeAdmission.id, second.data.id);
    const past = record.admissions.find((a: any) => a.id === first.data.id);
    assert.ok(past.dischargedAt);
    assert.equal(past.bedCode, bed.code);
    const kept = record.notes.find((n: any) => n.id === note.data.id);
    assert.equal(kept.admissionId, first.data.id);
  });
  test('la idempotencia devuelve la misma respuesta y detecta cambios', async () => {
    const key = randomUUID();
    const body = { givenName: 'Idem', familyName: 'Potente' };
    const first = await call('admin', 'POST', '/patients', body, key);
    const second = await call('admin', 'POST', '/patients', body, key);
    assert.equal(first.data.id, second.data.id);
    const changed = await call('admin', 'POST', '/patients', { ...body, familyName: 'Otro' }, key);
    assert.equal(changed.status, 409);
  });
  test('valida datos del paciente', async () => {
    const res = await call('admin', 'POST', '/patients', { givenName: '', familyName: '' });
    assert.equal(res.status, 400);
    assert.ok(res.data.fields.givenName);
  });
});

describe('expediente clínico', () => {
  let patientId = '';
  let admissionId = '';
  before(async () => {
    const snap = (await call('admin', 'GET', '/snapshot')).data;
    patientId = snap.admissions[0].patientId;
    admissionId = snap.admissions[0].id;
  });
  test('consulta el expediente', async () => {
    const res = await call('doctor', 'GET', `/patients/${patientId}/record`);
    assert.equal(res.status, 200);
    assert.equal(res.data.patient.id, patientId);
    assert.equal(res.data.activeAdmission.id, admissionId);
  });
  test('crea y edita notas, signos y diagnósticos', async () => {
    const note = await call('doctor', 'POST', `/admissions/${admissionId}/notes`, {
      type: 'evolution',
      content: 'Paciente estable.',
    });
    assert.equal(note.status, 201);
    assert.equal(note.data.content, 'Paciente estable.');
    const noteEdit = await call('doctor', 'PUT', `/notes/${note.data.id}`, {
      type: 'anamnesis',
      content: 'Editada',
    });
    assert.equal(noteEdit.status, 200);
    assert.equal(noteEdit.data.type, 'anamnesis');

    // The vitals form converts every numeric-looking field, including notes, to a number.
    const vitals = await call('enfermeria', 'POST', `/admissions/${admissionId}/vitals`, {
      temperature: 36.8,
      heartRate: 80,
      systolicBp: 120,
      diastolicBp: 80,
      respiratoryRate: null,
      oxygenSaturation: 97,
      weight: null,
      height: null,
      notes: 120,
    });
    assert.equal(vitals.status, 201);
    assert.equal(vitals.data.temperature, 36.8);
    assert.equal(vitals.data.notes, '120');
    const vitalsEdit = await call('enfermeria', 'PUT', `/vitals/${vitals.data.id}`, {
      temperature: 37.2,
      heartRate: null,
      systolicBp: null,
      diastolicBp: null,
      respiratoryRate: null,
      oxygenSaturation: null,
      weight: 70.5,
      height: null,
      notes: null,
    });
    assert.equal(vitalsEdit.status, 200);
    assert.equal(vitalsEdit.data.weight, 70.5);

    const diagnosis = await call('doctor', 'POST', `/admissions/${admissionId}/diagnoses`, {
      description: 'Hipertensión',
      code: 'I10',
      type: 'confirmed',
      isPrimary: true,
    });
    assert.equal(diagnosis.status, 201);
    assert.equal(diagnosis.data.isPrimary, true);
    const diagEdit = await call('doctor', 'PUT', `/diagnoses/${diagnosis.data.id}`, {
      description: 'Hipertensión arterial',
      code: '',
      type: 'working',
      isPrimary: false,
    });
    assert.equal(diagEdit.status, 200);
    assert.equal(diagEdit.data.code, null);
  });
  test('crear una nota con un ID de paciente sin ingreso abre consulta externa', async () => {
    const patient = await call('admin', 'POST', '/patients', {
      givenName: 'Sin',
      familyName: 'Ingreso',
    });
    const note = await call('doctor', 'POST', `/admissions/${patient.data.id}/notes`, {
      type: 'evolution',
      content: 'Primera consulta',
    });
    assert.equal(note.status, 201);
    const record = await call('doctor', 'GET', `/patients/${patient.data.id}/record`);
    assert.equal(record.data.activeAdmission.type, 'outpatient');
    assert.equal(record.data.notes.length, 1);
  });
  test('triage: crear, editar y cola', async () => {
    const triage = await call('doctor', 'POST', '/triage', {
      patientId,
      admissionId,
      level: 2,
      chiefComplaint: 'Dolor torácico',
      discriminator: 'Dolor',
      temperature: null,
      heartRate: 110,
      systolicBp: null,
      oxygenSaturation: 95,
      consciousness: 'alert',
      notes: null,
    });
    assert.equal(triage.status, 201);
    assert.equal(triage.data.level, 2);
    const edit = await call('doctor', 'PUT', `/triage/${triage.data.id}`, {
      patientId,
      admissionId: null,
      level: 3,
      chiefComplaint: 'Dolor torácico leve',
      discriminator: 'Dolor',
      temperature: 37,
      heartRate: null,
      systolicBp: null,
      oxygenSaturation: null,
      consciousness: 'voice',
      notes: 'Reevaluado',
    });
    assert.equal(edit.status, 200);
    assert.equal(edit.data.level, 3);
    const queue = await call('doctor', 'GET', '/triage');
    assert.ok(queue.data.some((t: any) => t.id === triage.data.id && t.givenName));
  });
  test('adjuntos: subir y listar por paciente', async () => {
    const upload = await call('doctor', 'POST', `/media/patient/${patientId}`, {
      filename: 'rx.png',
      mimeType: 'image/png',
      sizeBytes: 4,
      dataUrl: 'data:image/png;base64,AAAA',
      description: null,
    });
    assert.equal(upload.status, 201);
    const list = await call('doctor', 'GET', `/media/patient/${patientId}`);
    assert.ok(list.data.some((a: any) => a.id === upload.data.id));
  });
});

describe('laboratorio y farmacia', () => {
  let admissionId = '';
  before(async () => {
    admissionId = (await call('admin', 'GET', '/snapshot')).data.admissions[0].id;
  });
  test('orden de laboratorio: crear, resultados parciales y completa', async () => {
    const order = await call('doctor', 'POST', '/lab/orders', {
      admissionId,
      priority: 'urgent',
      notes: null,
      items: [
        { testName: 'Glucosa', testCode: 'GLU', sampleType: 'Sangre' },
        { testName: 'Urea', testCode: '', sampleType: '' },
      ],
    });
    assert.equal(order.status, 201);
    const listed = (await call('laboratorio', 'GET', '/lab/orders')).data.find(
      (o: any) => o.id === order.data.id,
    );
    assert.equal(listed.items.length, 2);
    assert.equal(listed.status, 'pending');
    const [first, second] = listed.items;
    const r1 = await call('laboratorio', 'PUT', `/lab/items/${first.id}/result`, {
      resultValue: '90',
      resultUnit: 'mg/dL',
      referenceRange: '70-100',
      isAbnormal: false,
    });
    assert.equal(r1.status, 200);
    let current = (await call('laboratorio', 'GET', '/lab/orders?status=in_progress')).data;
    assert.ok(current.some((o: any) => o.id === order.data.id));
    await call('laboratorio', 'PUT', `/lab/items/${second.id}/result`, {
      resultValue: '50',
      resultUnit: '',
      referenceRange: '',
      isAbnormal: true,
    });
    current = (await call('laboratorio', 'GET', '/lab/orders?status=completed')).data;
    const done = current.find((o: any) => o.id === order.data.id);
    assert.ok(done.completedAt);
    assert.equal(done.items.find((i: any) => i.id === second.id).isAbnormal, true);
    // The results are also part of the patient's clinical record.
    const patientId = (await call('admin', 'GET', '/snapshot')).data.admissions.find(
      (a: any) => a.id === admissionId,
    ).patientId;
    const record = (await call('doctor', 'GET', `/patients/${patientId}/record`)).data;
    const inRecord = record.lab.find((o: any) => o.id === order.data.id);
    assert.equal(inRecord.status, 'completed');
    assert.equal(inRecord.items.find((i: any) => i.id === first.id).resultValue, '90');
  });
  test('prescripción: crear, dispensar una sola vez', async () => {
    const rx = await call('doctor', 'POST', '/pharmacy/prescriptions', {
      admissionId,
      notes: null,
      items: [
        {
          drugName: 'Paracetamol',
          concentration: '500 mg',
          dose: '1 tableta',
          route: 'Oral',
          frequency: 'Cada 8 horas',
          durationDays: 5,
          instructions: '',
        },
      ],
    });
    assert.equal(rx.status, 201);
    const active = (await call('farmacia', 'GET', '/pharmacy/prescriptions?status=active')).data;
    const listed = active.find((p: any) => p.id === rx.data.id);
    assert.equal(listed.items[0].durationDays, 5);
    assert.equal(
      (await call('farmacia', 'POST', `/pharmacy/prescriptions/${rx.data.id}/dispense`, {})).status,
      201,
    );
    assert.equal(
      (await call('farmacia', 'POST', `/pharmacy/prescriptions/${rx.data.id}/dispense`, {})).status,
      409,
    );
  });
  test('farmacia no puede crear órdenes de laboratorio', async () => {
    const res = await call('farmacia', 'POST', '/lab/orders', { admissionId, items: [] });
    assert.equal(res.status, 403);
  });
});

describe('validación de entradas (400 en lugar de 500)', () => {
  let admissionId = '';
  before(async () => {
    admissionId = (await call('admin', 'GET', '/snapshot')).data.admissions[0].id;
  });
  test('identificadores inválidos en la ruta', async () => {
    for (const [method, path, body] of [
      ['GET', '/patients/no-es-uuid/record', undefined],
      ['PUT', '/notes/123', { type: 'evolution', content: 'x' }],
      ['PUT', '/vitals/abc', {}],
      ['PUT', '/lab/items/abc/result', { resultValue: '1' }],
      ['POST', '/pharmacy/prescriptions/abc/dispense', {}],
      ['GET', '/media/patient/abc', undefined],
    ] as const) {
      const res = await call('admin', method, path, body);
      assert.equal(res.status, 400, `${method} ${path}`);
    }
  });
  test('campos obligatorios y rangos', async () => {
    const note = await call('doctor', 'POST', `/admissions/${admissionId}/notes`, {
      type: 'otro',
      content: '',
    });
    assert.equal(note.status, 400);
    assert.ok(note.data.fields.type && note.data.fields.content);
    const vitals = await call('enfermeria', 'POST', `/admissions/${admissionId}/vitals`, {
      temperature: 1000,
      heartRate: 80.5,
    });
    assert.equal(vitals.status, 400);
    const triage = await call('doctor', 'POST', '/triage', {
      patientId: randomUUID(),
      level: 9,
      chiefComplaint: '',
      discriminator: 'x',
    });
    assert.equal(triage.status, 400);
    const rx = await call('doctor', 'POST', '/pharmacy/prescriptions', {
      admissionId,
      items: [{ drugName: 'X' }],
    });
    assert.equal(rx.status, 400);
    const lab = await call('doctor', 'POST', '/lab/orders', {
      admissionId,
      priority: 'ahora',
      items: [{ testName: 'Glucosa' }],
    });
    assert.equal(lab.status, 400);
  });
  test('adjuntos: tipo de entidad y data URL', async () => {
    const patientId = (await call('admin', 'GET', '/snapshot')).data.admissions[0].patientId;
    const badType = await call('doctor', 'POST', `/media/otro/${patientId}`, {
      filename: 'a.png',
      mimeType: 'image/png',
      sizeBytes: 1,
      dataUrl: 'data:image/png;base64,AA',
    });
    assert.equal(badType.status, 400);
    const badUrl = await call('doctor', 'POST', `/media/patient/${patientId}`, {
      filename: 'a.png',
      mimeType: 'image/png',
      sizeBytes: 1,
      dataUrl: 'javascript:alert(1)',
    });
    assert.equal(badUrl.status, 400);
  });
  test('una prescripción inválida no deja registros parciales', async () => {
    const before = (await call('farmacia', 'GET', '/pharmacy/prescriptions?status=all')).data
      .length;
    await call('doctor', 'POST', '/pharmacy/prescriptions', {
      admissionId,
      items: [
        { drugName: 'A', dose: '1', route: 'Oral', frequency: 'c/8h' },
        { drugName: 'B', dose: '1', route: 'Oral', frequency: 'c/8h', durationDays: 'muchos' },
      ],
    });
    const afterCount = (await call('farmacia', 'GET', '/pharmacy/prescriptions?status=all')).data
      .length;
    assert.equal(afterCount, before);
  });
  test('ingreso inexistente devuelve 404', async () => {
    const res = await call('doctor', 'POST', `/admissions/${randomUUID()}/notes`, {
      type: 'evolution',
      content: 'x',
    });
    assert.equal(res.status, 404);
  });
});

describe('radiología', () => {
  let admissionId = '';
  let patientId = '';
  before(async () => {
    const adm = (await call('admin', 'GET', '/snapshot')).data.admissions[0];
    admissionId = adm.id;
    patientId = adm.patientId;
  });
  test('el seed crea estudios de demostración con informe e imagen', async () => {
    const list = (await call('doctor', 'GET', '/radiology/orders?status=all')).data;
    assert.ok(list.length > 0);
    const reported = list.find((o: any) => o.status === 'completed');
    assert.ok(reported.findings && reported.impression && reported.reportedByName);
    assert.equal(reported.imageCount, 1);
  });
  test('solicitar, adjuntar imagen e informar un estudio', async () => {
    const order = await call('doctor', 'POST', '/radiology/orders', {
      admissionId,
      modality: 'xray',
      study: 'Rodilla AP y lateral',
      bodyRegion: 'Rodilla derecha',
      priority: 'urgent',
      clinicalIndication: 'Dolor tras caída',
      contrast: false,
    });
    assert.equal(order.status, 201);
    assert.equal(order.data.status, 'pending');
    assert.equal(order.data.imageCount, 0);
    assert.equal(order.data.patientId, patientId);

    const image = await call('laboratorio', 'POST', `/media/radiology_study/${order.data.id}`, {
      filename: 'rodilla.png',
      mimeType: 'image/png',
      sizeBytes: 4,
      dataUrl: 'data:image/png;base64,AAAA',
      description: 'AP',
    });
    assert.equal(image.status, 201);

    const report = await call('laboratorio', 'PUT', `/radiology/orders/${order.data.id}/report`, {
      findings: 'Sin trazos de fractura.',
      impression: 'Estudio normal.',
    });
    assert.equal(report.status, 200);
    assert.equal(report.data.status, 'completed');
    assert.equal(report.data.imageCount, 1);
    assert.ok(report.data.reportedAt);

    const record = (await call('doctor', 'GET', `/patients/${patientId}/record`)).data;
    assert.ok(record.radiology.some((r: any) => r.id === order.data.id));
    const gallery = (await call('doctor', 'GET', `/media/patient/${patientId}`)).data;
    assert.ok(gallery.some((a: any) => a.id === image.data.id));
  });
  test('valida la solicitud y el informe', async () => {
    const bad = await call('doctor', 'POST', '/radiology/orders', {
      admissionId,
      modality: 'rayos',
      study: '',
    });
    assert.equal(bad.status, 400);
    assert.ok(bad.data.fields.modality && bad.data.fields.study);
    const noReport = await call('doctor', 'PUT', `/radiology/orders/${randomUUID()}/report`, {
      findings: 'x',
      impression: 'y',
    });
    assert.equal(noReport.status, 404);
    const emptyReport = await call('doctor', 'PUT', `/radiology/orders/${randomUUID()}/report`, {
      findings: '',
      impression: '',
    });
    assert.equal(emptyReport.status, 400);
  });
  test('permisos: farmacia no accede, limpieza no informa', async () => {
    assert.equal((await call('farmacia', 'GET', '/radiology/orders')).status, 403);
    const order = (await call('doctor', 'GET', '/radiology/orders')).data[0];
    const res = await call('limpieza', 'PUT', `/radiology/orders/${order.id}/report`, {
      findings: 'x',
      impression: 'y',
    });
    assert.equal(res.status, 403);
  });
});

async function newPatient(extra: object = {}) {
  const r = await call('admin', 'POST', '/patients', {
    givenName: 'Caso',
    familyName: randomUUID().slice(0, 8),
    ...extra,
  });
  assert.equal(r.status, 201);
  return r.data.id as string;
}
const record = async (id: string) => (await call('doctor', 'GET', `/patients/${id}/record`)).data;
const rx = (admissionId: string, drugName: string, overrideReason?: string) =>
  call('doctor', 'POST', '/pharmacy/prescriptions', {
    admissionId,
    overrideReason,
    items: [{ drugName, dose: '1', route: 'Oral', frequency: 'Cada 8 horas' }],
  });

describe('alergias y reglas clínicas', () => {
  test('familias de alergias sin coincidencias parciales', () => {
    assert.ok(matchesAllergy('Penicilina', 'Amoxicilina 500 mg'));
    assert.ok(matchesAllergy('penicilinas', 'Ceftriaxona'));
    assert.ok(matchesAllergy('AINEs', 'Ibuprofeno'));
    assert.ok(!matchesAllergy('AINE', 'Lidocaína'));
    assert.ok(!matchesAllergy('Penicilina', 'Paracetamol'));
  });
  test('interpreta rangos de referencia', () => {
    const at = (resultValue: string, referenceRange: string) =>
      labAlert('X', { resultValue, referenceRange, resultUnit: null, isAbnormal: false });
    assert.equal(at('12,400', '4,500 - 11,000').abnormal, true);
    assert.equal(at('94', '70 - 100').abnormal, false);
    assert.equal(at('0,9', '0.6 - 1.2').abnormal, false);
    assert.equal(at('300', '70-100 mg/dL').critical, true);
    assert.equal(at('8', '<5').abnormal, true);
    assert.equal(at('Negativo', 'Negativo').abnormal, false);
  });
  test('una alergia bloquea la receta salvo justificación', async () => {
    const id = await newPatient();
    assert.equal((await call('doctor', 'POST', `/patients/${id}/no-allergies`, {})).status, 201);
    assert.equal((await record(id)).patient.noKnownAllergies, true);
    const allergy = await call('enfermeria', 'POST', `/patients/${id}/health`, {
      kind: 'allergy',
      description: 'Penicilina',
      severe: true,
    });
    assert.equal(allergy.status, 201);
    const r = await record(id);
    assert.equal(r.patient.noKnownAllergies, false);
    assert.equal((await call('doctor', 'POST', `/patients/${id}/no-allergies`, {})).status, 409);
    const blocked = await rx(id, 'Amoxicilina');
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, 'ALLERGY');
    assert.equal((await rx(id, 'Amoxicilina', 'Prueba cutánea negativa')).status, 201);
    assert.equal((await rx(id, 'Paracetamol')).status, 201);
  });
  test('la alergia se vuelve a revisar al dispensar', async () => {
    const id = await newPatient();
    const order = await rx(id, 'Ibuprofeno');
    await call('doctor', 'POST', `/patients/${id}/health`, {
      kind: 'allergy',
      description: 'AINE',
    });
    const path = `/pharmacy/prescriptions/${order.data.id}/dispense`;
    assert.equal((await call('farmacia', 'POST', path, {})).data.code, 'ALLERGY');
    assert.equal(
      (await call('farmacia', 'POST', path, { overrideReason: 'Confirmado con médico' })).status,
      201,
    );
  });
  test('signos críticos y laboratorio generan alertas que se atienden una vez', async () => {
    const id = await newPatient();
    const v = await call('enfermeria', 'POST', `/admissions/${id}/vitals`, {
      oxygenSaturation: 82,
    });
    assert.equal(v.status, 201);
    const mine = async () =>
      (await call('doctor', 'GET', '/snapshot')).data.alerts.filter((a: any) => a.patientId === id);
    assert.equal((await mine()).length, 1);
    // Correcting the record withdraws its alert.
    await call('enfermeria', 'PUT', `/vitals/${v.data.id}`, { oxygenSaturation: 97 });
    assert.equal((await mine()).length, 0);
    await call('doctor', 'POST', '/lab/orders', {
      admissionId: id,
      items: [{ testName: 'Glucosa' }],
    });
    const item = (await record(id)).lab[0].items[0].id;
    await call('laboratorio', 'PUT', `/lab/items/${item}/result`, {
      resultValue: '400',
      referenceRange: '70 - 100',
    });
    const [alert] = await mine();
    assert.equal(alert.critical, true);
    assert.equal((await record(id)).lab[0].items[0].isAbnormal, true);
    assert.equal((await call('doctor', 'POST', `/alerts/${alert.id}/ack`, {})).status, 201);
    assert.equal((await call('doctor', 'POST', `/alerts/${alert.id}/ack`, {})).status, 409);
    assert.equal((await call('laboratorio', 'GET', '/snapshot')).data.alerts.length, 0);
  });
  test('editar sin enviar datos adicionales los conserva', async () => {
    const id = await newPatient({ bloodType: 'O+', insurer: 'Seguro X' });
    await call('admin', 'PUT', `/patients/${id}`, { givenName: 'Otro', familyName: 'Nombre' });
    assert.equal((await record(id)).patient.bloodType, 'O+');
    await call('admin', 'PUT', `/patients/${id}`, {
      givenName: 'Otro',
      familyName: 'Nombre',
      insurer: null,
    });
    assert.equal((await record(id)).patient.insurer, null);
  });
});

describe('agenda y camas reservadas', () => {
  const slot = (h: number) => new Date(Date.now() + 10 * 86_400_000 + h * 3_600_000).toISOString();
  const book = async (patientId: string, startsAt: string, room = 'Consultorio 9') => {
    const [doctor] = (await call('admision', 'GET', '/doctors')).data;
    return call('admision', 'POST', '/appointments', {
      patientId,
      doctorId: doctor.id,
      kind: 'consult',
      specialty: 'Medicina interna',
      room,
      startsAt,
      durationMin: 30,
    });
  };
  test('impide empalmes y fechas pasadas; permite horarios contiguos', async () => {
    const [a, b] = [await newPatient(), await newPatient()];
    const start = slot(0);
    assert.equal((await book(a, start)).status, 201);
    assert.equal((await book(b, start, 'Otro')).status, 409);
    const next = new Date(Date.parse(start) + 30 * 60_000).toISOString();
    assert.equal((await book(b, next)).status, 201);
    assert.equal((await book(b, new Date(Date.now() - 86_400_000).toISOString())).status, 409);
  });
  test('atender genera un solo cargo y solo el médico puede hacerlo', async () => {
    const id = await newPatient();
    const a = await book(id, slot(5));
    const path = `/appointments/${a.data.id}/status`;
    assert.equal((await call('admision', 'PUT', path, { status: 'done' })).status, 409);
    assert.equal((await call('doctor', 'PUT', path, { status: 'done' })).status, 200);
    assert.equal((await call('doctor', 'PUT', path, { status: 'done' })).status, 409);
    const account = (await call('facturacion', 'GET', `/billing/accounts/${id}`)).data;
    assert.equal(account.charges.length, 1);
    assert.equal(account.balance, 600);
  });
  test('una cama reservada solo la ocupa su paciente; el alta cobra y agenda', async () => {
    const [a, b] = [await newPatient(), await newPatient()];
    const bed = (await call('admin', 'GET', '/snapshot')).data.beds.find(
      (x: any) => x.status === 'available',
    );
    assert.equal(
      (await call('admision', 'POST', `/beds/${bed.id}/reserve`, { patientId: a })).status,
      201,
    );
    const seen = (await call('limpieza', 'GET', '/snapshot')).data.beds.find(
      (x: any) => x.id === bed.id,
    );
    assert.equal(seen.status, 'reserved');
    assert.equal(seen.reservedForName, null);
    const assign = (p: string) =>
      call('admision', 'POST', `/beds/${bed.id}/assign`, { admissionId: p });
    assert.equal((await assign(b)).status, 409);
    assert.equal((await assign(a)).status, 201);
    const [doctor] = (await call('doctor', 'GET', '/doctors')).data;
    const admission = (await record(a)).activeAdmission.id;
    const out = await call('doctor', 'POST', `/admissions/${admission}/discharge`, {
      summary: 'Evolución favorable',
      followUp: { startsAt: slot(8), doctorId: doctor.id, room: 'Consultorio 3' },
    });
    assert.equal(out.status, 201);
    const r = await record(a);
    assert.equal(r.notes[0].type, 'discharge_summary');
    const account = (await call('facturacion', 'GET', `/billing/accounts/${a}`)).data;
    assert.equal(account.total, 1800);
    await call('limpieza', 'POST', `/beds/${bed.id}/cleaning/complete`, { version: 1 });
  });
});

describe('inventario y administración de medicamentos', () => {
  test('dispensar descuenta, cobra y habilita la administración', async () => {
    const id = await newPatient();
    const med = await call('farmacia', 'POST', '/pharmacy/medications', {
      name: 'Prueba',
      presentation: 'Tableta',
      minStock: 5,
      unitPrice: 2.5,
      expiresOn: null,
    });
    assert.equal(med.status, 201);
    const stock = (quantity: number) =>
      call('farmacia', 'POST', `/pharmacy/medications/${med.data.id}/stock`, {
        quantity,
        reason: 'Compra',
      });
    assert.equal((await stock(10)).status, 201);
    assert.equal((await stock(-11)).status, 409);
    const order = await rx(id, 'Prueba');
    const itemId = (await record(id)).prescriptions[0].items[0].id;
    const give = () =>
      call('enfermeria', 'POST', `/prescription-items/${itemId}/administrations`, {
        status: 'given',
      });
    assert.equal((await give()).status, 409);
    const dispense = (quantity: number) =>
      call('farmacia', 'POST', `/pharmacy/prescriptions/${order.data.id}/dispense`, {
        items: [{ itemId, medicationId: med.data.id, quantity }],
      });
    assert.equal((await dispense(50)).status, 409);
    assert.equal((await dispense(4)).status, 201);
    const left = (await call('farmacia', 'GET', '/pharmacy/medications')).data.find(
      (m: any) => m.id === med.data.id,
    );
    assert.equal(left.stock, 6);
    assert.equal((await give()).status, 201);
    assert.equal(
      (
        await call('enfermeria', 'POST', `/prescription-items/${itemId}/administrations`, {
          status: 'refused',
        })
      ).status,
      400,
    );
    assert.equal((await record(id)).administrations.length, 1);
    assert.equal((await call('facturacion', 'GET', `/billing/accounts/${id}`)).data.total, 10);
  });
});

describe('facturación', () => {
  test('cargos, pagos y aseguradora mantienen el saldo', async () => {
    const id = await newPatient({ insurer: 'Seguro X', policyNumber: 'P-1' });
    const base = `/billing/accounts/${id}`;
    const pay = (amount: number) =>
      call('facturacion', 'POST', `${base}/payments`, { amount, method: 'cash' });
    await call('facturacion', 'POST', `${base}/charges`, { code: 'CONSULTA', quantity: 1 });
    assert.equal((await pay(700)).status, 409);
    assert.equal((await pay(100.5)).status, 201);
    const claim = await call('facturacion', 'POST', `${base}/claims`, { amount: 499.5 });
    assert.equal(claim.status, 201);
    assert.equal((await call('facturacion', 'POST', `${base}/claims`, { amount: 1 })).status, 409);
    const step = (body: object) =>
      call('facturacion', 'PUT', `/billing/claims/${claim.data.id}`, body);
    assert.equal((await step({ status: 'paid' })).status, 409);
    assert.equal((await step({ status: 'authorized' })).status, 409);
    assert.equal((await step({ status: 'authorized', authorizationCode: 'A1' })).status, 200);
    assert.equal((await step({ status: 'paid' })).status, 200);
    const account = (await call('facturacion', 'GET', base)).data;
    assert.equal(account.balance, 0);
    assert.equal(
      (await call('facturacion', 'POST', `/billing/charges/${account.charges[0].id}/void`, {}))
        .status,
      409,
    );
    assert.equal((await call('doctor', 'GET', base)).status, 403);
  });
});

describe('dirección, sistemas e interoperabilidad', () => {
  test('cada perfil ve solo lo suyo', async () => {
    const id = await newPatient();
    for (const u of ['direccion', 'facturacion', 'sistemas', 'imagenologia', 'limpieza'])
      assert.equal((await call(u, 'GET', `/patients/${id}/record`)).status, 403, u);
    for (const u of ['direccion', 'facturacion', 'sistemas']) {
      const s = (await call(u, 'GET', '/snapshot')).data;
      assert.deepEqual(s.admissions, []);
      assert.ok(s.beds.every((b: any) => b.patientName === null));
    }
    assert.equal((await call('imagenologia', 'GET', '/radiology/orders')).status, 200);
    assert.equal((await call('imagenologia', 'GET', '/lab/orders')).status, 403);
  });
  test('indicadores', async () => {
    const day = (offset: number) =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const r = await call('direccion', 'GET', `/reports?from=${day(-7)}&to=${day(1)}`);
    assert.equal(r.status, 200);
    assert.ok(r.data.admissions > 0 && r.data.beds.total === 12 && r.data.byDay.length === 9);
    assert.equal((await call('direccion', 'GET', `/reports?from=x&to=y`)).status, 400);
    assert.equal(
      (await call('enfermeria', 'GET', `/reports?from=${day(-7)}&to=${day(1)}`)).status,
      403,
    );
  });
  test('los indicadores respetan el día local del hospital', async () => {
    const id = await newPatient();
    await call('admin', 'POST', '/admissions', {
      patientId: id,
      type: 'emergency',
      service: 'Urgencias',
    });
    // 23:30 on March 1 in Mexico City is already March 2 in UTC.
    await app
      .get(Database)
      .query("UPDATE admissions SET admitted_at='2020-03-02T05:30:00Z' WHERE patient_id=$1", [id]);
    const on = async (day: string) =>
      (await call('direccion', 'GET', `/reports?from=${day}&to=${day}`)).data;
    assert.equal((await on('2020-03-01')).admissions, 1);
    assert.equal((await on('2020-03-01')).byDay[0].value, 1);
    assert.equal((await on('2020-03-02')).admissions, 0);
  });
  test('sistemas administra usuarios sin escalar privilegios', async () => {
    const user = { username: 'nuevo.usuario', name: 'Nuevo', password: 'Segura-2026-x' };
    const make = (role: string) => call('sistemas', 'POST', '/admin/users', { ...user, role });
    assert.equal((await make('admin')).status, 403);
    const created = await make('nursing');
    assert.equal(created.status, 201);
    assert.equal((await make('nursing')).status, 409);
    const path = `/admin/users/${created.data.id}`;
    const edit = { name: 'Nuevo', active: true };
    assert.equal((await call('sistemas', 'PUT', path, { ...edit, role: 'admin' })).status, 403);
    assert.equal(
      (await call('sistemas', 'PUT', path, { ...edit, role: 'nursing', active: false })).status,
      200,
    );
    const off = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: user.username, password: user.password }),
    });
    assert.equal(off.status, 401);
    const users = (await call('sistemas', 'GET', '/admin/users')).data;
    assert.ok(users.every((u: any) => !('password_hash' in u)));
  });
  test('la bitácora registra consultas y conserva la versión anterior', async () => {
    const id = await newPatient();
    const note = await call('doctor', 'POST', `/admissions/${id}/notes`, {
      type: 'evolution',
      content: 'Original',
    });
    await call('doctor', 'PUT', `/notes/${note.data.id}`, {
      type: 'evolution',
      content: 'Corregida',
    });
    await record(id);
    const [row] = await app
      .get(Database)
      .query("SELECT details FROM audit_log WHERE entity_id=$1 AND action LIKE 'PUT%'", [
        note.data.id,
      ]);
    assert.equal(row.details.previous.content, 'Original');
    const log = (await call('sistemas', 'GET', '/admin/audit')).data;
    assert.ok(log.some((l: any) => l.action === 'GET patients/:id/record'));
    assert.ok(!JSON.stringify(log).includes('Original'));
  });
  test('exporta FHIR R4 con alergias', async () => {
    const id = await newPatient({ sex: 'female' });
    await call('doctor', 'POST', `/patients/${id}/health`, {
      kind: 'allergy',
      description: 'Látex',
    });
    const r = await call('doctor', 'GET', `/patients/${id}/fhir`);
    assert.equal(r.data.resourceType, 'Bundle');
    const types = r.data.entry.map((e: any) => e.resource.resourceType);
    assert.ok(types.includes('Patient') && types.includes('AllergyIntolerance'));
  });
  test('consentimientos, cierre de triage y migración repetible', async () => {
    const id = await newPatient();
    const consent = await call('enfermeria', 'POST', `/patients/${id}/consents`, {
      title: 'Cirugía',
      signedBy: 'Paciente',
    });
    assert.equal(consent.status, 201);
    assert.equal((await record(id)).consents.length, 1);
    const t = await call('enfermeria', 'POST', '/triage', {
      patientId: id,
      level: 3,
      chiefComplaint: 'Fiebre',
      discriminator: 'Fiebre',
    });
    assert.equal((await call('doctor', 'POST', `/triage/${t.data.id}/close`, {})).status, 201);
    const queue = (await call('doctor', 'GET', '/triage')).data;
    assert.ok(!queue.some((q: any) => q.id === t.data.id));
    // Migrations run at every start, with the new roles and bed states already stored.
    await app.get(Database).migrate();
  });
  test('un respaldo se restaura completo en otra base', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'hsmart-'));
    const source = app.get(Database);
    const name = await backup(source, dir);
    const copy = await new Database().open(true);
    try {
      await copy.migrate();
      await restore(copy, join(dir, name));
      for (const t of [
        'users',
        'patients',
        'charges',
        'audit_log',
        'health_items',
        'lab_order_items',
      ]) {
        const sql = `SELECT COUNT(*)::int n, md5(string_agg(t::text,'|' ORDER BY t::text)) h FROM ${t} t`;
        assert.deepEqual(await copy.query(sql), await source.query(sql), t);
      }
    } finally {
      await copy.onModuleDestroy();
      await rm(dir, { recursive: true });
    }
  });
});
