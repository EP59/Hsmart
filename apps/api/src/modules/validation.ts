import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException({
      message: 'Revisa los campos indicados.',
      code: 'VALIDATION',
      fields: Object.fromEntries(result.error.issues.map((i) => [i.path.join('.'), i.message])),
    });
  return result.data;
}
const uuidString = z
  .string()
  .trim()
  .regex(
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    'Identificador inválido.',
  );
const name = z
  .string()
  .trim()
  .min(1, 'Este campo es obligatorio.')
  .max(100, 'Usa hasta 100 caracteres.');
const birthDate = z.preprocess(
  (val) => (val === '' || val === undefined || val === null ? null : String(val).slice(0, 10)),
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Escribe una fecha válida.')
    .refine((value) => {
      const d = new Date(`${value}T00:00:00Z`);
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
      return (
        !Number.isNaN(d.getTime()) &&
        d.toISOString().slice(0, 10) === value &&
        value <= tomorrow &&
        value >= '1880-01-01'
      );
    }, 'La fecha de nacimiento debe ser válida y no estar en el futuro.')
    .nullable()
    .default(null),
);
const extra = (max: number) =>
  z
    .preprocess(
      (value) => (typeof value === 'string' ? value.trim() || null : value),
      z.string().max(max, `Usa hasta ${max} caracteres.`).nullable(),
    )
    .optional();
export const patientSchema = z
  .object({
    givenName: name,
    familyName: z.string().trim().max(100).default(''),
    birthDate,
    provisional: z.boolean().default(false),
    sex: z.enum(['female', 'male', 'other']).nullish(),
    bloodType: z.enum(['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']).nullish(),
    phone: extra(40),
    emergencyContact: extra(200),
    insurer: extra(120),
    policyNumber: extra(80),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.provisional && !v.familyName)
      ctx.addIssue({
        code: 'custom',
        path: ['familyName'],
        message: 'Escribe los apellidos o activa identidad provisional.',
      });
  });
export const admissionSchema = z
  .object({
    patientId: uuidString,
    type: z.enum(['hospitalization', 'emergency', 'outpatient']),
    service: z.enum(['Medicina interna', 'Cirugía general', 'Urgencias', 'Pediatría']),
    critical: z.boolean().default(false),
  })
  .strict();
export const updateAdmissionSchema = z
  .object({
    type: z.enum(['hospitalization', 'emergency', 'outpatient']),
    service: z.enum(['Medicina interna', 'Cirugía general', 'Urgencias', 'Pediatría']),
    critical: z.boolean().default(false),
  })
  .strict();
export const assignSchema = z
  .object({
    admissionId: uuidString,
    version: z.coerce.number().int().positive().default(1),
  })
  .strict();
export const versionSchema = z
  .object({ version: z.coerce.number().int().positive().default(1) })
  .strict();
export const loginSchema = z
  .object({ username: z.string().trim().min(1).max(100), password: z.string().min(1).max(256) })
  .strict();
export const uuid = (value: unknown) => parse(uuidString, value);

// ── Clinical, laboratory and pharmacy payloads ───────────────────────────────
// These schemas accept exactly what the web forms send (optional fields may arrive
// as '', null or absent) and only reject values the database cannot store or that
// are clinically impossible, so invalid input yields a 400 instead of a SQL error.
const required = (max: number) =>
  z
    .string('Este campo es obligatorio.')
    .refine((value) => value.trim().length > 0, 'Este campo es obligatorio.')
    .refine((value) => value.length <= max, `Usa hasta ${max} caracteres.`);
const optionalText = (max: number) =>
  z
    .preprocess(
      (value) => (typeof value === 'number' ? String(value) : (value ?? null)),
      z.string().max(max, `Usa hasta ${max} caracteres.`).nullable(),
    )
    .transform((value) => value || null);
const measure = (min: number, max: number, integer = false) =>
  z
    .preprocess(
      (value) =>
        value === '' || value === undefined || value === null
          ? null
          : typeof value === 'string'
            ? Number(value)
            : value,
      (integer ? z.number().int('Usa un número entero.') : z.number('Escribe un número.'))
        .min(min, `Escribe un valor entre ${min} y ${max}.`)
        .max(max, `Escribe un valor entre ${min} y ${max}.`)
        .nullable(),
    )
    .transform((value) => value ?? null);
const optionalUuid = z
  .preprocess(
    (value) => (value === '' || value === undefined ? null : value),
    uuidString.nullable(),
  )
  .transform((value) => value ?? null);

export const noteSchema = z.object({
  type: z.enum(
    ['anamnesis', 'physical_exam', 'evolution', 'discharge_summary', 'emergency_note', 'procedure'],
    'Selecciona un tipo de nota válido.',
  ),
  content: required(50_000),
});
export const vitalsSchema = z.object({
  temperature: measure(0, 999.9),
  heartRate: measure(0, 1000, true),
  systolicBp: measure(0, 1000, true),
  diastolicBp: measure(0, 1000, true),
  respiratoryRate: measure(0, 1000, true),
  oxygenSaturation: measure(0, 100),
  weight: measure(0, 9999.99),
  height: measure(0, 9999.9),
  notes: optionalText(2000),
});
export const diagnosisSchema = z.object({
  description: required(500),
  code: optionalText(50),
  type: z
    .preprocess(
      (value) => value || 'working',
      z.enum(
        ['working', 'confirmed', 'differential', 'discharge'],
        'Tipo de diagnóstico inválido.',
      ),
    )
    .default('working'),
  isPrimary: z.boolean().nullish().transform(Boolean),
});
export const mediaEntitySchema = z.enum(
  ['clinical_note', 'lab_result', 'patient', 'radiology_study'],
  'Tipo de registro inválido.',
);
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
export const mediaSchema = z.object({
  filename: required(255),
  mimeType: z
    .string()
    .max(255)
    .nullish()
    .transform((value) => value || ''),
  sizeBytes: z.number().int().min(0).max(MAX_ATTACHMENT_BYTES, 'El archivo excede 8 MB.'),
  dataUrl: z
    .string('Selecciona un archivo.')
    .startsWith('data:', 'El archivo no tiene un formato válido.')
    // Base64 inflates the payload by 4/3; leave room for the data URL prefix.
    .max(Math.ceil((MAX_ATTACHMENT_BYTES * 4) / 3) + 1024, 'El archivo excede 8 MB.'),
  description: optionalText(500),
});
const triageFields = {
  admissionId: optionalUuid,
  level: z.coerce.number().int().min(1, 'Nivel 1 a 5.').max(5, 'Nivel 1 a 5.'),
  chiefComplaint: required(500),
  discriminator: required(500),
  temperature: measure(0, 999.9),
  heartRate: measure(0, 1000, true),
  systolicBp: measure(0, 1000, true),
  oxygenSaturation: measure(0, 100),
  consciousness: z
    .preprocess(
      (value) => value || null,
      z.enum(['alert', 'voice', 'pain', 'unresponsive'], 'Estado inválido.').nullable(),
    )
    .transform((value) => value ?? null),
  notes: optionalText(2000),
};
export const triageSchema = z.object({ patientId: uuidString, ...triageFields });
// Editing keeps the original patient and admission; the form still sends them.
export const triageUpdateSchema = z.object({ patientId: uuidString.optional(), ...triageFields });
export const labOrderSchema = z.object({
  admissionId: uuidString,
  priority: z
    .preprocess(
      (value) => value || 'routine',
      z.enum(['routine', 'urgent', 'stat'], 'Prioridad inválida.'),
    )
    .default('routine'),
  notes: optionalText(2000),
  items: z
    .array(
      z.object({
        testName: required(200),
        testCode: optionalText(50),
        sampleType: optionalText(100),
      }),
      'Agrega al menos un estudio.',
    )
    .min(1, 'Agrega al menos un estudio.')
    .max(50, 'Usa hasta 50 estudios por orden.'),
});
export const radiologyOrderSchema = z.object({
  admissionId: uuidString,
  modality: z.enum(
    ['xray', 'ct', 'mri', 'ultrasound', 'mammography', 'fluoroscopy', 'other'],
    'Selecciona una modalidad válida.',
  ),
  study: required(200),
  bodyRegion: optionalText(100),
  priority: z
    .preprocess(
      (value) => value || 'routine',
      z.enum(['routine', 'urgent', 'stat'], 'Prioridad inválida.'),
    )
    .default('routine'),
  clinicalIndication: optionalText(2000),
  contrast: z.boolean().nullish().transform(Boolean),
});
export const radiologyReportSchema = z.object({
  findings: required(20_000),
  impression: required(5000),
});
export const labResultSchema = z.object({
  resultValue: required(500),
  resultUnit: optionalText(50),
  referenceRange: optionalText(200),
  isAbnormal: z.boolean().nullish().transform(Boolean),
});
export const prescriptionSchema = z.object({
  admissionId: uuidString,
  notes: optionalText(2000),
  overrideReason: optionalText(500),
  items: z
    .array(
      z.object({
        drugName: required(200),
        concentration: optionalText(100),
        dose: required(100),
        route: required(100),
        frequency: required(100),
        // 0 or empty means "not specified", as before.
        durationDays: measure(0, 3650, true).transform((value) => value || null),
        instructions: optionalText(1000),
      }),
      'Agrega al menos un medicamento.',
    )
    .min(1, 'Agrega al menos un medicamento.')
    .max(50, 'Usa hasta 50 medicamentos por prescripción.'),
});

// ── Antecedentes, agenda, inventario, facturación y administración ───────────
const int = (min: number, max: number) =>
  z.coerce
    .number('Escribe un número.')
    .int('Usa un número entero.')
    .min(min, `El mínimo es ${min}.`)
    .max(max, `El máximo es ${max}.`);
const money = z.coerce
  .number('Escribe un monto.')
  .max(9_999_999, 'El monto es demasiado alto.')
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Usa hasta 2 decimales.');
const dateTime = z
  .string('Selecciona fecha y hora.')
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Selecciona una fecha y hora válidas.')
  .transform((v) => new Date(v).toISOString());
export const reserveSchema = z.object({ patientId: optionalUuid });
export const dischargeSchema = z.object({
  summary: optionalText(50_000),
  followUp: z.object({ startsAt: dateTime, doctorId: uuidString, room: required(60) }).nullish(),
});
export const healthSchema = z.object({
  kind: z.enum(['allergy', 'medication', 'condition', 'surgery', 'family']),
  description: required(200),
  detail: optionalText(500),
  severe: z.boolean().nullish().transform(Boolean),
});
export const activeSchema = z.object({ active: z.boolean() });
export const appointmentSchema = z.object({
  patientId: uuidString,
  doctorId: uuidString,
  kind: z.enum(['consult', 'followup', 'surgery']),
  specialty: required(100),
  room: required(60),
  startsAt: dateTime,
  durationMin: int(5, 720),
  reason: optionalText(500),
});
export const appointmentStatusSchema = z.object({
  status: z.enum(['scheduled', 'arrived', 'done', 'cancelled', 'no_show']),
});
const isoDate = z.preprocess(
  (v) => v || null,
  z
    .string()
    .refine((v) => {
      const d = new Date(`${v}T00:00:00Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
    }, 'Escribe una fecha válida.')
    .nullable(),
);
export const medicationSchema = z.object({
  name: required(150),
  presentation: required(150),
  minStock: int(0, 1_000_000),
  unitPrice: money.refine((v) => v >= 0, 'No uses montos negativos.'),
  expiresOn: isoDate,
});
export const stockSchema = z.object({
  quantity: int(-1_000_000, 1_000_000).refine((v) => v !== 0, 'Escribe una cantidad.'),
  reason: required(200),
});
export const dispenseSchema = z.object({
  overrideReason: optionalText(500),
  items: z
    .array(z.object({ itemId: uuidString, medicationId: uuidString, quantity: int(1, 10_000) }))
    .default([]),
});
export const administrationSchema = z
  .object({ status: z.enum(['given', 'refused', 'held']), notes: optionalText(500) })
  .refine((v) => v.status === 'given' || v.notes, {
    path: ['notes'],
    message: 'Explica por qué no se administró.',
  });
export const prescriptionStatusSchema = z.object({
  status: z.enum(['active', 'cancelled', 'suspended']),
});
export const consentSchema = z.object({
  title: required(200),
  signedBy: required(200),
  relationship: optionalText(100),
  mediaId: optionalUuid,
});
export const chargeSchema = z.object({ code: required(40), quantity: int(1, 1000) });
export const paymentSchema = z.object({
  amount: money.refine((v) => v > 0, 'Escribe un monto mayor a cero.'),
  method: z.enum(['cash', 'card', 'transfer']),
});
export const claimSchema = z.object({
  amount: money.refine((v) => v > 0, 'Escribe un monto mayor a cero.'),
});
export const claimStatusSchema = z.object({
  status: z.enum(['authorized', 'rejected', 'paid']),
  authorizationCode: optionalText(80),
});
export const priceSchema = z.object({ price: money.refine((v) => v >= 0, 'Monto inválido.') });
export const rangeSchema = z
  .object({ from: z.iso.date('Fecha inválida.'), to: z.iso.date('Fecha inválida.') })
  .refine((v) => v.from <= v.to, { path: ['to'], message: 'La fecha final debe ser posterior.' });
const role = z.enum([
  'admission',
  'nursing',
  'cleaning',
  'admin',
  'doctor',
  'lab',
  'pharmacy',
  'director',
  'billing',
  'imaging',
  'it',
]);
const password = z.string().min(10, 'La contraseña debe tener al menos 10 caracteres.').max(256);
export const userCreateSchema = z.object({
  username: z
    .string()
    .trim()
    .regex(/^[a-z0-9._-]{3,50}$/, 'Usa de 3 a 50 letras minúsculas, números, punto o guion.'),
  name: required(120),
  role,
  password,
});
export const userUpdateSchema = z.object({
  name: required(120),
  role,
  active: z.boolean(),
  password: z.preprocess((v) => v || undefined, password.optional()),
});
export const passwordSchema = z.object({ current: z.string().min(1), next: password });
