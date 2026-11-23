# Hsmart

Sistema integral de información hospitalaria: admisión, camas, expedientes clínicos con soporte de imágenes y estudios, triage con escala Manchester, laboratorio clínico y farmacia hospitalaria, con sincronización en tiempo real y una interfaz de diseño médico moderno.

## Ejecutar localmente

Requisitos: Node.js 22.12 o superior (probado con Node.js 24) y npm.

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

En macOS/Linux, usa `cp .env.example .env`. Si `.env` ya existe, conserva su configuración.

El frontend se actualiza automáticamente al editarlo. Reinicia `npm run dev` después de modificar el backend. Con PostgreSQL externo, `npm run dev:watch -w @hsmart/api` ofrece recarga rápida.

Abre **http://localhost:5173**. La API está en **http://localhost:3001/api/health**.

`npm run dev` también permite acceso desde otros dispositivos de la misma red en `http://IP-DE-TU-EQUIPO:5173`. En desarrollo, la API admite esas direcciones para iniciar sesión y sincronizar cambios.

### Base de datos PostgreSQL

La aplicación se conecta de forma nativa a PostgreSQL:

- Configuración en `.env`:
  ```env
  DATABASE_MODE=postgres
  DATABASE_URL=postgresql://USUARIO:CONTRASEÑA@localhost:5432/hsmart
  AUTO_MIGRATE=true
  DEMO_MODE=true
  ```
- Para inicializar o reiniciar las migraciones y datos de prueba:
  ```powershell
  npm run db:migrate
  npm run db:seed
  ```

### Cuentas de demostración

Todas usan la contraseña `DemoHsmart2026!`. El formulario de acceso permite escoger el perfil:

| Usuario       | Rol          | Permisos y funciones                                                               |
| ------------- | ------------ | ---------------------------------------------------------------------------------- |
| `admin`       | Coordinación | Acceso completo a todos los módulos: camas, admisión, expedientes, lab y farmacia |
| `doctor`      | Médico       | Expedientes clínicos, notas de evolución, diagnósticos, triage, órdenes y recetas  |
| `enfermeria`  | Enfermería   | Consulta y asignación de camas, registro de signos vitales, altas y triage         |
| `admision`    | Admisión     | Directorio de pacientes, registro de ingresos y asignación de camas                |
| `laboratorio` | Laboratorio  | Recepción de órdenes de laboratorio, ingreso y validación de resultados            |
| `farmacia`    | Farmacia     | Dispensación de medicamentos y gestión de recetas activas                          |
| `limpieza`    | Limpieza     | Estado operativo y preparación de camas; sin datos sensibles de pacientes          |

### Módulos del sistema

1. **Gestión de Camas y Admisión**: Ocupación en tiempo real por servicio (Medicina Interna, Cirugía, Urgencias), tiempos de limpieza y preparación de camas.
2. **Casos y Expedientes Clínicos**:
   - Historial médico completo e historial de ingresos.
   - Registro de notas clínicas: Anamnesis, Exploración física, Notas de evolución y Resumen de alta.
   - Monitoreo histórico de signos vitales (Temp, FC, PA sistólica/diastólica, FR, SpO₂, peso, talla).
   - Diagnósticos clasificados (CIE-10, diagnóstico principal, de trabajo o confirmado).
3. **Soporte de Imágenes y Estudios Médicos**:
   - Visualización de radiografías, tomografías y estudios en galería con visor Lightbox a pantalla completa.
   - Soporte para subir archivos (imágenes, PDF, documentos) mediante selector o Drag & Drop con descripción clínica.
4. **Triage / Urgencias (Manchester)**:
   - Clasificación de pacientes en 5 niveles de prioridad con código de colores oficial.
   - Evaluación de signos vitales, estado de conciencia y motivo de consulta.
   - Acceso directo al expediente clínico desde la cola de triage.
5. **Laboratorio Clínico**:
   - Órdenes diagnósticas con prioridad (Rutina, Urgente, STAT).
   - Captura de resultados analíticos, valores de referencia y resaltado automático de anomalías.
6. **Farmacia Hospitalaria**:
   - Prescripciones médicas con fármaco, concentración, dosis, vía de administración, frecuencia y duración.
   - Flujo de confirmación y dispensación de medicamentos.

## Verificación

```powershell
npm run typecheck
npm test
npm run build
```

`npm test` levanta la API con una base PGlite en memoria; no modifica `.data/`.

## Estructura

```text
apps/api/src/
  modules/          Base de datos, autenticación, historias clínicas, laboratorio, farmacia
  main.ts           Inicio de la API NestJS y Socket.io
  seed.ts           Datos ficticios de demostración
apps/web/src/
  App.tsx           Navegación principal y vistas
  clinical.tsx      Expediente clínico, visor de estudios/imágenes, signos vitales y triage
  labpharmacy.tsx   Módulos de laboratorio clínico y farmacia hospitalaria
  forms.tsx         Pacientes, admisión, camas y altas
  styles.css        Sistema de diseño y tokens visuales
packages/contracts/ Tipos e interfaces TypeScript compartidos
database/migrations/ Esquema SQL y migraciones
```
