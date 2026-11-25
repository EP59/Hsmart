// Integration tests: boots the real controllers, guards and services against an
// in-memory PGlite database (the local .data directory is never touched).
import 'reflect-metadata';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
  for (const u of ['admin', 'doctor', 'enfermeria', 'limpieza', 'laboratorio', 'farmacia'])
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
