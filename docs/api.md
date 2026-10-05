# Contrato HTTP inicial

Base: `/api`. Todas las respuestas son JSON. Las rutas de negocio requieren la cookie `hsmart_session`. Todas las solicitudes POST requieren el encabezado `Origin` igual a `WEB_ORIGIN`. Los comandos de dominio también requieren `Idempotency-Key`, un UUID nuevo por operación lógica.

| Método | Ruta                          | Acceso                                               |
| ------ | ----------------------------- | ---------------------------------------------------- |
| GET    | `/health`                     | Público, disponibilidad del servidor y base de datos |
| GET    | `/config`                     | Público, indica si el entorno es de demostración     |
| POST   | `/auth/login`                 | Usuario y contraseña; crea cookie de sesión          |
| POST   | `/auth/logout`                | Elimina cookie del navegador                         |
| GET    | `/auth/me`                    | Usuario autenticado                                  |
| GET    | `/snapshot`                   | Todos los roles; respuesta reducida para limpieza    |
| GET    | `/patients?search=`           | Administración, admisión, enfermería                 |
| POST   | `/patients`                   | Administración, admisión                             |
| POST   | `/admissions`                 | Administración, admisión                             |
| POST   | `/beds/:id/assign`            | Administración, admisión, enfermería                 |
| POST   | `/admissions/:id/discharge`   | Administración, enfermería                           |
| POST   | `/beds/:id/cleaning/start`    | Administración, enfermería, limpieza                 |
| POST   | `/beds/:id/cleaning/complete` | Administración, enfermería, limpieza                 |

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
