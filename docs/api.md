# Contrato HTTP inicial

Base: `/api`. Todas las respuestas son JSON. Las rutas de negocio requieren la cookie `hsmart_session`. Las solicitudes POST, PUT, PATCH y DELETE requieren un encabezado `Origin` permitido (`WEB_ORIGIN`; en desarrollo también localhost y la red local). Los comandos de camas, pacientes e ingresos requieren `Idempotency-Key`, un UUID nuevo por operación lógica.

Roles: `admin`, `admission`, `nursing`, `cleaning`, `doctor`, `lab`, `pharmacy`.

| Método | Ruta                          | Acceso                                               |
| ------ | ----------------------------- | ---------------------------------------------------- |
| GET    | `/health`                     | Público, disponibilidad del servidor y base de datos |
| GET    | `/config`                     | Público, indica si el entorno es de demostración     |
| POST   | `/auth/login`                 | Usuario y contraseña; crea cookie de sesión          |
| POST   | `/auth/logout`                | Elimina cookie del navegador                         |
| GET    | `/auth/me`                    | Usuario autenticado                                  |
| GET    | `/snapshot`                   | Todos los roles; respuesta reducida para limpieza    |
| GET    | `/patients?search=`           | Todos excepto limpieza                               |
| POST   | `/patients`                   | admin, admission, doctor, nursing                    |
| PUT    | `/patients/:id`               | admin, admission, doctor, nursing                    |
| POST   | `/admissions`                 | admin, admission, doctor, nursing                    |
| PUT    | `/admissions/:id`             | admin, admission, doctor, nursing                    |
| POST   | `/beds/:id/assign`            | Todos excepto limpieza, laboratorio y farmacia       |
| POST   | `/admissions/:id/discharge`   | admin, admission, doctor, nursing                    |
| POST   | `/beds/:id/cleaning/start`    | admin, nursing, cleaning                             |
| POST   | `/beds/:id/cleaning/complete` | admin, nursing, cleaning                             |

Expediente clínico, laboratorio y farmacia (`:id` de ingreso acepta también el ID de un paciente; si no tiene ingreso activo se abre uno de consulta externa):

| Método   | Ruta                                               | Acceso                                                                                 |
| -------- | -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| GET      | `/patients/:id/record`                             | Todos excepto limpieza (incluye notas, signos, diagnósticos, laboratorio y radiología) |
| POST     | `/admissions/:id/notes` · `PUT /notes/:id`         | admin, doctor, nursing, admission                                                      |
| POST     | `/admissions/:id/vitals` · `PUT /vitals/:id`       | admin, doctor, nursing, admission                                                      |
| POST     | `/admissions/:id/diagnoses` · `PUT /diagnoses/:id` | admin, doctor, nursing, admission                                                      |
| GET/POST | `/triage` · `PUT /triage/:id`                      | admin, doctor, nursing, admission                                                      |
| GET/POST | `/media/:entityType/:entityId`                     | Lectura: además pharmacy. Escritura: admin, doctor, nursing, lab, admission            |
| GET/POST | `/lab/orders` · `PUT /lab/items/:id/result`        | Órdenes: admin, doctor, nursing, lab. Resultados: admin, lab, doctor                   |
| GET/POST | `/pharmacy/prescriptions`                          | Lectura: admin, doctor, pharmacy, nursing. Alta: admin, doctor, pharmacy               |
| POST     | `/pharmacy/prescriptions/:id/dispense`             | admin, pharmacy, doctor                                                                |
| GET/POST | `/radiology/orders?status=`                        | Lectura: admin, doctor, lab, nursing. Solicitud: admin, doctor, nursing, lab           |
| PUT      | `/radiology/orders/:id/report`                     | admin, lab, doctor (registra hallazgos e impresión; marca el estudio como informado)   |

`:entityType` es `patient`, `clinical_note`, `lab_result` o `radiology_study` (imágenes de un estudio radiológico). Los adjuntos viajan como data URL (`data:…`) de hasta 8 MB.

Ejemplo de paciente:

```json
{ "givenName": "María", "familyName": "Ejemplo", "birthDate": "1990-03-21", "provisional": false }
```

Ejemplo de ingreso:

```json
{ "patientId": "UUID", "type": "hospitalization", "service": "Medicina interna", "critical": false }
```

Tipos: `hospitalization`, `emergency`, `outpatient`. Servicios iniciales: Medicina interna, Cirugía general, Urgencias y Pediatría. Consulta externa no admite cama en este flujo.

Asignación:

```json
{ "admissionId": "UUID", "version": 1 }
```

Limpieza: `{"version":2}`. Alta: `{}`.

Errores: HTTP 400 para validación, 401 para sesión, 403 para permisos/origen, 404 para registros ausentes, 409 para conflictos, 429 para límite de acceso y 500 para fallos internos. El cuerpo tiene `message`; los errores de validación incluyen `fields` por nombre de campo. El servidor no envía errores SQL al cliente.

Socket.IO usa la misma cookie y origen. Evento `hospital.changed`:

```json
{ "id": "UUID", "type": "bed.updated", "entityId": "UUID", "occurredAt": "ISO-8601" }
```

Tipos: `patient.created`, `admission.created`, `bed.updated`, `admission.discharged`. El rol limpieza recibe únicamente `bed.updated`. El cliente debe consultar `/snapshot` al conectar/reconectar y al recibir eventos; no debe interpretar un evento como un registro clínico completo.
