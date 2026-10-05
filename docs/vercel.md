# Probar Hsmart en Vercel

El repositorio incluye frontend React y API NestJS en **un solo proyecto de Vercel**. La API se ejecuta como función Node.js y conserva los datos en PostgreSQL externo. El modo local con WebSockets sigue disponible.

## 1. Crear una base para las pruebas

En Vercel, abre **Storage / Marketplace** y conecta una base PostgreSQL, por ejemplo Neon, o utiliza una base externa existente. Usa una base exclusiva para datos ficticios.

Copia la cadena de conexión del proveedor, preferiblemente la conexión agrupada (_pooled_) para funciones. Conserva los parámetros de TLS entregados por el proveedor, por ejemplo `sslmode=require`. Esta conexión se guarda únicamente en las variables del servidor.

## 2. Importar el repositorio

En **Add New → Project**, importa tu repositorio con estos ajustes:

| Ajuste           | Valor                     |
| ---------------- | ------------------------- |
| Root Directory   | Raíz del repositorio, `.` |
| Framework Preset | Other                     |
| Node.js          | 24.x                      |
| Install Command  | `npm ci`                  |
| Build Command    | `npm run build`           |
| Output Directory | `apps/web/dist`           |

`vercel.json` contiene los comandos, rutas y configuración de la función. No selecciones `apps/web` como raíz: se debe compilar y empaquetar también el backend.

El script `vercel-build` compila la API antes de empaquetar la función de `api/index.js`, conservando los metadatos de los decoradores de NestJS. El comando general `build` genera además el frontend.

## 3. Configurar variables de entorno

En **Settings → Environment Variables**, configura estos valores en los entornos donde harás pruebas (Preview y/o Production de Vercel):

| Variable        | Valor para la demostración                             |
| --------------- | ------------------------------------------------------ |
| `DATABASE_URL`  | Conexión PostgreSQL entregada por el proveedor         |
| `DATABASE_MODE` | `postgres`                                             |
| `JWT_SECRET`    | Un secreto aleatorio propio, de al menos 32 caracteres |
| `APP_ENV`       | `demo`                                                 |
| `DEMO_MODE`     | `true`                                                 |
| `AUTO_MIGRATE`  | `true` para preparar una base nueva                    |

Genera el secreto en tu terminal:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

No guardes ese secreto en archivos versionados ni uses el secreto de desarrollo. No se requiere ninguna variable `VITE_`: el navegador utiliza `/api` en el mismo dominio.

Vercel proporciona `VERCEL_URL`, `VERCEL_BRANCH_URL` y `VERCEL_PROJECT_PRODUCTION_URL`; Hsmart admite esos orígenes exactos. Mantén habilitada la exposición de las variables de sistema de Vercel. Para un dominio personalizado añade `WEB_ORIGIN=https://tu-dominio`, sin ruta ni barra final.

El entorno Production de Vercel puede alojar la demostración: `APP_ENV=demo` identifica que se trata de pruebas. La configuración habitual para uso real continúa rechazando cuentas ficticias.

## 4. Desplegar y entrar

Pulsa **Deploy**. La primera solicitud prepara el esquema y carga los datos ficticios si la base está vacía. Después puedes cambiar `AUTO_MIGRATE=false` y volver a desplegar. El seed conserva los cambios de tus pruebas y está protegido frente a arranques simultáneos.

Comprueba en el dominio asignado:

- `/api/health` devuelve `{"status":"ok"}`.
- `/api/config` indica `demo: true` y `realtime: "polling"`.
- `/` muestra el acceso con el logo grande centrado.

Acceso: usuario `admin`, contraseña `DemoHsmart2026!`. También están disponibles `admision`, `enfermeria` y `limpieza` con esa contraseña. Los usuarios de esta demostración comparten los datos de la misma base.

También puedes vincular el proyecto desde la raíz del repositorio:

```powershell
npx vercel
```

Configura las variables anteriores en Vercel y vuelve a desplegar. Ese comando crea un despliegue Preview; `npx vercel --prod` actualiza el dominio principal de las pruebas.

## Actualización de datos

Esta configuración consulta los cambios cada **10 segundos**. La pantalla muestra “Actualiza cada 10 s” y la hora de la última consulta. Las acciones propias se reflejan después de la confirmación de la API. La función no inicia Socket.IO ni un publicador permanente de eventos.

Vercel dispone de WebSockets en beta, con conexiones asociadas a instancias y su duración máxima. Para estas pruebas elegimos consulta periódica, evitando coordinación entre instancias. No se presenta como actualización instantánea. El servidor local y Docker conservan Socket.IO.

## Resolver problemas

| Síntoma                                         | Revisar                                                                 |
| ----------------------------------------------- | ----------------------------------------------------------------------- |
| Error 503                                       | Function Logs: conexión PostgreSQL, `JWT_SECRET` y variables requeridas |
| Tabla inexistente                               | Activar `AUTO_MIGRATE=true` para el primer arranque                     |
| Login con error de origen                       | Variables de sistema habilitadas o `WEB_ORIGIN` exacto                  |
| Sin perfiles de prueba                          | `APP_ENV=demo` y `DEMO_MODE=true`; volver a desplegar                   |
| API devuelve HTML/404                           | Root Directory en la raíz del repositorio y `vercel.json` incluido      |
| Preview comparte datos con el dominio principal | Configurar distintas `DATABASE_URL` si necesitas bases aisladas         |

Los cambios de variables requieren un nuevo despliegue. La base local `.data/postgres` no se sube a Vercel. El límite de intentos de login es por instancia en esta versión; antes de un uso real debe centralizarse y completarse lo indicado en [producción](production.md).

## Referencias

- [NestJS en Vercel](https://vercel.com/docs/frameworks/backend/nestjs).
- [Configuración de funciones y rutas](https://vercel.com/docs/project-configuration/vercel-json).
- [Ciclo de vida de WebSockets en Vercel](https://vercel.com/docs/functions/websockets).

La preparación del repositorio y las pruebas locales no equivalen a una publicación en tu cuenta. Para publicar se necesita conectar el repositorio y aportar la conexión PostgreSQL y el secreto del entorno.
