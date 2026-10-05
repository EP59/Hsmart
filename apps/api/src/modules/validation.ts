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
const name = z
  .string()
  .trim()
  .min(1, 'Este campo es obligatorio.')
  .max(100, 'Usa hasta 100 caracteres.');
const birthDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Escribe una fecha válida.')
  .refine((value) => {
    const d = new Date(`${value}T00:00:00Z`);
    return (
      !Number.isNaN(d.getTime()) &&
      d.toISOString().slice(0, 10) === value &&
      value <= new Date().toISOString().slice(0, 10) &&
      value >= '1880-01-01'
    );
  }, 'La fecha de nacimiento debe ser válida y no estar en el futuro.');
export const patientSchema = z
  .object({
    givenName: name,
    familyName: z.string().trim().max(100).default(''),
    birthDate: birthDate.nullable().default(null),
    provisional: z.boolean().default(false),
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
    patientId: z.uuid(),
    type: z.enum(['hospitalization', 'emergency', 'outpatient']),
    service: z.enum(['Medicina interna', 'Cirugía general', 'Urgencias', 'Pediatría']),
    critical: z.boolean().default(false),
  })
  .strict();
export const assignSchema = z
  .object({ admissionId: z.uuid(), version: z.int().positive() })
  .strict();
export const versionSchema = z.object({ version: z.int().positive() }).strict();
export const loginSchema = z
  .object({ username: z.string().trim().min(1).max(100), password: z.string().min(1).max(256) })
  .strict();
export const uuid = (value: unknown) => parse(z.uuid(), value);
