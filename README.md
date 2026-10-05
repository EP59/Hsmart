# Hsmart

Primera entrega funcional del sistema de información hospitalaria: admisión, pacientes, camas, altas y limpieza, con eventos en tiempo real y una interfaz en español.

## Ejecutar localmente

Requisitos: Node.js 24 y npm.

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

En macOS/Linux, usa `cp .env.example .env`. Si `.env` ya existe, conserva su configuración.

El frontend se actualiza automáticamente al editarlo. Reinicia `npm run dev` después de modificar el backend. El modo embebido evita reinicios automáticos de la API para permitir un cierre ordenado de sus archivos; `npm run dev:watch -w @hsmart/api` está disponible al trabajar con PostgreSQL externo.

Abre **http://localhost:5173**. La API está en **http://localhost:3001/api/health**.

El modo local usa **PGlite**, PostgreSQL embebido con persistencia en `.data/postgres`. La API inicializa el esquema y, con `DEMO_MODE=true`, los datos ficticios. Una sola instancia de la API puede abrir este directorio. Detén `npm run dev` antes de ejecutar tareas de base de datos en este modo. PGlite permite probar el producto sin instalar Docker; el despliegue del servidor usa PostgreSQL.

### Cuentas de demostración

Todas usan la contraseña `DemoHsmart2026!`. El formulario de acceso permite escoger el perfil.

| Usuario      | Permisos                                                  |
| ------------ | --------------------------------------------------------- |
| `admin`      | Todos los flujos de la primera entrega                    |
| `admision`   | Pacientes, ingresos, consulta y asignación de camas       |
| `enfermeria` | Consulta, asignación, altas y preparación de camas        |
| `limpieza`   | Estado operativo y limpieza; sin identidades de pacientes |

La bandera `DEMO_MODE` es explícita. Una demostración alojada requiere además `APP_ENV=demo`; cualquier despliegue requiere un secreto propio y PostgreSQL externo.

## Desplegar las pruebas en Vercel

Sigue [Desplegar Hsmart en Vercel](docs/vercel.md). La configuración incluye frontend y API en el mismo proyecto, PostgreSQL externo y actualización cada 10 segundos. Selecciona la raíz del repositorio como Root Directory.

## Ejecutar con PostgreSQL y Docker Compose

Requiere Docker Desktop con Compose y contenedores Linux.

```powershell
Copy-Item .env.example .env
docker compose up --build -d
docker compose logs -f api
```

Abre **http://localhost:8080**. Compose configura el origen y las conexiones entre servicios. PostgreSQL conserva sus datos en el volumen `postgres_data`. No expone la base de datos al host. El frontend sirve de proxy para API y Socket.IO.

El primer arranque aplica el esquema y los datos ficticios. También puedes ejecutarlos explícitamente:

```powershell
docker compose exec api npm run db:migrate
docker compose exec api npm run db:seed
docker compose down
```

`docker compose down` conserva el volumen. Los datos locales de PGlite y los del contenedor PostgreSQL son independientes.

## Recorrido de prueba

1. Entra como `admin` y abre **Admisión y pacientes**.
2. Busca el paciente. Si no existe, pulsa **Registrar paciente** y luego confirma su ingreso.
3. En **Gestión de camas**, elige una disponible y pulsa **Asignar cama**.
4. Abre otra sesión del navegador: el cambio aparece sin recargar.
5. Registra el alta. La cama pasa a **En limpieza**.
6. Inicia la limpieza y confirma la preparación. Solo entonces vuelve a **Disponible**.
7. Prueba el perfil `limpieza`: recibe estados de camas, pero no nombres, expedientes ni ingresos.

## Verificación

```powershell
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Las pruebas de dominio ejecutan SQL real sobre PostgreSQL embebido y cubren concurrencia lógica, transacciones, restricciones, idempotencia y autenticación. La serialización del modo embebido no sustituye una prueba de carga de PostgreSQL con múltiples conexiones.

Las pruebas de navegador cubren el ciclo completo con dos sesiones, permisos de API, desconexión, error/reintento, vacío, validación, foco y accesibilidad automática AA en escritorio, tablet, teléfono y modo oscuro. Usan datos ficticios y generan un expediente de prueba persistente por ejecución. Las capturas se guardan en `test-results/`.

## Estructura

```text
apps/api/src/
  modules/          Base de datos, autenticación, dominio, validación, HTTP y eventos
  main.ts           Inicio de la API
  seed.ts           Datos ficticios
apps/web/src/
  App.tsx           Navegación y pantallas
  forms.tsx         Pacientes, admisión, asignación, alta y limpieza
  useHospital.ts    Sincronización y recuperación de conexión
  styles.css        Sistema visual y responsive
packages/contracts/ Tipos compartidos
database/migrations/ Esquema y restricciones
infrastructure/     Contenedores y proxy
docs/               Arquitectura, API y siguientes fases
tests/              Pruebas de navegador
```

## Alcance y siguientes fases

Esta entrega permite operar los flujos descritos con datos de demostración. El catálogo inicial de camas se carga mediante el seed; su edición desde la interfaz queda pendiente. Consulta [arquitectura y decisiones](docs/architecture.md), [contrato HTTP](docs/api.md) y [preparación para producción](docs/production.md).

Las pantallas de triage, historia clínica, estudios, farmacia, facturación e indicadores avanzados corresponden a las siguientes fases. La marca de prioridad crítica se captura manualmente según indicación del equipo clínico; no calcula triage ni recomendaciones médicas.
