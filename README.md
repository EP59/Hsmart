# Hsmart

Sistema integral de información hospitalaria: admisión, camas, expedientes clínicos con soporte de imágenes y estudios, triage con escala Manchester, laboratorio clínico, radiología y farmacia hospitalaria, con sincronización en tiempo real y una interfaz de diseño médico moderno.

---

## Guía rápida (para quien nunca ha ejecutado el proyecto)

Si solo quieres verlo funcionando, sigue estos pasos en orden. **No necesitas instalar ninguna base de datos**: el proyecto trae una base PostgreSQL embebida que se crea sola.

### Paso 1. Instalar los programas necesarios

| Programa    | Para qué sirve                      | Dónde descargarlo                                                    |
| ----------- | ----------------------------------- | -------------------------------------------------------------------- |
| **Node.js** | Ejecuta el proyecto (incluye `npm`) | https://nodejs.org → descarga la versión **24 LTS** e instálala      |
| **Git**     | Descarga el código desde GitHub     | https://git-scm.com/downloads (opcional si bajas el proyecto en ZIP) |

Durante la instalación de Node.js deja todas las opciones por defecto.

Para comprobar que quedaron instalados, abre una terminal (en Windows: tecla Windows → escribe **PowerShell** → Enter) y ejecuta:

```powershell
node -v
npm -v
git --version
```

Cada comando debe mostrar un número de versión. `node -v` debe mostrar `v24.x.x`. Si dice que el comando no existe, cierra y vuelve a abrir la terminal (o reinicia el equipo) después de instalar.

### Paso 2. Descargar el proyecto

Con Git:

```powershell
cd $HOME\Desktop
git clone https://github.com/EP59/Hsmart.git
cd Hsmart
```

Sin Git: en la página de GitHub del proyecto pulsa **Code → Download ZIP**, descomprime el archivo y abre una terminal dentro de la carpeta `Hsmart` (en el Explorador de archivos: clic derecho dentro de la carpeta → **Abrir en Terminal**).

> Todos los comandos siguientes se ejecutan **dentro de la carpeta `Hsmart`** (la que contiene `package.json`).

### Paso 3. Instalar las dependencias

```powershell
npm ci
```

Tarda unos minutos la primera vez. Descarga todas las librerías en la carpeta `node_modules`.

### Paso 4. Crear el archivo de configuración

```powershell
Copy-Item .env.example .env
```

En macOS/Linux: `cp .env.example .env`. Si `.env` ya existe, no lo sobrescribas.

El archivo `.env` trae `DATABASE_MODE=embedded`, que usa la base de datos embebida. No hace falta cambiar nada.

### Paso 5. Iniciar el sistema

```powershell
npm run dev
```

La primera vez, la API crea automáticamente la base de datos en la carpeta `.data/postgres`, aplica las tablas (migraciones) y carga datos ficticios de demostración. Cuando en la terminal aparezca `Hsmart API lista en http://localhost:3001/api/health`, ya está listo.

**No cierres esa terminal**: mientras esté abierta, el sistema está funcionando. Para detenerlo pulsa `Ctrl + C`.

### Paso 6. Abrir la aplicación

Abre en el navegador **http://localhost:5173** e inicia sesión con, por ejemplo:

- Usuario: `admin`
- Contraseña: `DemoHsmart2026!`

Más usuarios en [Cuentas de demostración](#cuentas-de-demostración).

### Las siguientes veces

Solo necesitas abrir una terminal en la carpeta `Hsmart` y ejecutar `npm run dev`. Los datos que registres se conservan en `.data/postgres`.

---

## Base de datos

El sistema funciona con PostgreSQL y admite dos modos, configurados en el archivo `.env` con `DATABASE_MODE`:

| Modo       | Qué es                                                                                | Cuándo usarlo                                            |
| ---------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `embedded` | PostgreSQL embebido (PGlite) guardado en `.data/postgres`. No requiere instalar nada. | Pruebas, desarrollo, presentaciones. **Por defecto.**    |
| `postgres` | Un servidor PostgreSQL real instalado en tu equipo o en otro servidor.                | Uso multiusuario, ver los datos con pgAdmin, producción. |

En ambos casos las tablas se crean solas al iniciar (`AUTO_MIGRATE=true`) a partir de los archivos SQL de [database/migrations/](database/migrations/), y los datos de demostración se cargan si `DEMO_MODE=true`.

### Opción A: base embebida (recomendada para empezar)

No hay que hacer nada: es la configuración de `.env.example`.

- **Reiniciar la base desde cero** (borra todos los datos): detén el sistema con `Ctrl + C`, elimina la carpeta `.data` y vuelve a ejecutar `npm run dev`.
  ```powershell
  Remove-Item -Recurse -Force .data
  ```

### Opción B: PostgreSQL instalado

1. **Instalar PostgreSQL** (versión 15 o superior) desde https://www.postgresql.org/download/. En Windows, el instalador pide una contraseña para el usuario `postgres`: anótala. Deja el puerto en `5432`. Puedes incluir **pgAdmin** para ver las tablas de forma gráfica.

2. **Crear el usuario y la base de datos.** Abre **SQL Shell (psql)** o el Query Tool de pgAdmin conectado como `postgres` y ejecuta:

   ```sql
   CREATE USER hsmart WITH PASSWORD 'hsmart_local';
   CREATE DATABASE hsmart OWNER hsmart;
   ```

   (Si usas otro usuario o contraseña, cámbialos también en el paso 3.)

3. **Editar `.env`** (ábrelo con cualquier editor de texto) y deja estas líneas así:

   ```env
   DATABASE_MODE=postgres
   DATABASE_URL=postgresql://hsmart:hsmart_local@localhost:5432/hsmart
   AUTO_MIGRATE=true
   DEMO_MODE=true
   ```

   El formato de `DATABASE_URL` es `postgresql://USUARIO:CONTRASEÑA@SERVIDOR:PUERTO/NOMBRE_BASE`. Si la contraseña tiene caracteres especiales (`@`, `:`, `/`, `#`), escríbelos codificados (por ejemplo `@` → `%40`).

4. **Crear las tablas y cargar los datos de prueba:**

   ```powershell
   npm run db:migrate
   npm run db:seed
   ```

   Debe aparecer `Base de datos preparada.`. Este paso es opcional si `AUTO_MIGRATE=true`, porque `npm run dev` también lo hace al iniciar, pero sirve para comprobar que la conexión funciona.

5. **Iniciar:** `npm run dev`. En la terminal debe aparecer `... /api/health (postgres)`.

> **Importante:** en desarrollo, si la API no logra conectarse a PostgreSQL (contraseña incorrecta, servicio detenido, etc.), muestra el aviso `No se pudo conectar a PostgreSQL externo; usando base de datos local embebida` y sigue funcionando con la base embebida. Si ves ese mensaje, revisa `DATABASE_URL` y que el servicio de PostgreSQL esté encendido.

#### Alternativa con Docker

Si tienes Docker Desktop, puedes levantar PostgreSQL sin instalarlo:

```powershell
docker run -d --name hsmart-db -e POSTGRES_USER=hsmart -e POSTGRES_PASSWORD=hsmart_local -e POSTGRES_DB=hsmart -p 5432:5432 postgres:16
```

Después sigue desde el paso 3 de la opción B. Para detenerlo: `docker stop hsmart-db`; para volver a iniciarlo: `docker start hsmart-db`.

### Variables del archivo `.env`

| Variable        | Valor por defecto                                        | Descripción                                                              |
| --------------- | -------------------------------------------------------- | ------------------------------------------------------------------------ |
| `NODE_ENV`      | `development`                                            | Entorno. En `production` se exige PostgreSQL real.                       |
| `PORT`          | `3001`                                                   | Puerto de la API.                                                        |
| `WEB_ORIGIN`    | `http://localhost:5173`                                  | Dirección desde la que se abre la web.                                   |
| `DATABASE_MODE` | `embedded`                                               | `embedded` o `postgres`.                                                 |
| `DATABASE_URL`  | `postgresql://hsmart:hsmart_local@localhost:5432/hsmart` | Conexión a PostgreSQL (solo en modo `postgres`).                         |
| `AUTO_MIGRATE`  | `true`                                                   | Crea/actualiza las tablas al iniciar la API.                             |
| `DEMO_MODE`     | `true`                                                   | Carga usuarios y datos ficticios de demostración.                        |
| `JWT_SECRET`    | valor de desarrollo                                      | Clave para firmar sesiones. Cámbiala por una aleatoria fuera de pruebas. |

---

## Cuentas de demostración

Todas usan la contraseña `DemoHsmart2026!`. El formulario de acceso permite escoger el perfil:

| Usuario       | Rol          | Permisos y funciones                                                                          |
| ------------- | ------------ | --------------------------------------------------------------------------------------------- |
| `admin`       | Coordinación | Acceso completo a todos los módulos: camas, admisión, expedientes, lab, radiología y farmacia |
| `doctor`      | Médico       | Expedientes clínicos, notas de evolución, diagnósticos, triage, órdenes, informes y recetas   |
| `enfermeria`  | Enfermería   | Consulta y asignación de camas, registro de signos vitales, altas y triage                    |
| `admision`    | Admisión     | Directorio de pacientes, registro de ingresos y asignación de camas                           |
| `laboratorio` | Laboratorio  | Órdenes de laboratorio y radiología, captura y validación de resultados e informes            |
| `farmacia`    | Farmacia     | Dispensación de medicamentos y gestión de recetas activas                                     |
| `limpieza`    | Limpieza     | Estado operativo y preparación de camas; sin datos sensibles de pacientes                     |

## Módulos del sistema

1. **Gestión de Camas y Admisión**:
   - Ocupación en tiempo real por servicio (Medicina Interna, Cirugía, Urgencias), tiempos de limpieza y preparación de camas.
   - Directorio de pacientes con búsqueda por nombre o expediente y filtro **Todos / Con ingreso activo / Sin ingreso activo**.
   - Cada paciente muestra si tiene un ingreso activo, en qué servicio y en qué cama. El botón "Registrar ingreso" solo aparece en pacientes sin ingreso activo.
2. **Casos y Expedientes Clínicos**:
   - Pestañas: Resumen, Historial, Notas clínicas, Signos vitales, Imágenes, Laboratorio, Radiología y Triage.
   - Registro de notas clínicas: Anamnesis, Exploración física, Notas de evolución y Resumen de alta.
   - Monitoreo histórico de signos vitales (Temp, FC, PA sistólica/diastólica, FR, SpO₂, peso, talla).
   - Diagnósticos clasificados (CIE-10, diagnóstico principal, de trabajo o confirmado).
   - Resultados de laboratorio del paciente (solo lectura), con aviso de resultados fuera de rango.
   - **Historial por ingreso**: dar de alta no borra nada. Si el paciente vuelve a ingresar, la pestaña **Historial** muestra una tarjeta por cada ingreso con fechas, días de estancia, cama, diagnósticos, resumen de alta y cuántas notas, signos y estudios tuvo.
   - **Selector de ingreso**: en Resumen, Notas, Signos, Laboratorio y Radiología se puede ver el ingreso actual, uno anterior o todos juntos. Los ingresos con alta se muestran en solo lectura; los registros nuevos siempre se guardan en el ingreso actual.
3. **Soporte de Imágenes y Estudios Médicos**:
   - Visualización de radiografías, tomografías y estudios en galería con visor a pantalla completa.
   - Subida de archivos (imágenes, PDF, documentos) mediante selector o arrastrar y soltar, con descripción clínica.
4. **Triage / Urgencias (Manchester)**:
   - Clasificación de pacientes en 5 niveles de prioridad con código de colores oficial.
   - Evaluación de signos vitales, estado de conciencia y motivo de consulta.
   - Acceso directo al expediente clínico desde la cola de triage.
5. **Laboratorio Clínico**:
   - Órdenes diagnósticas con prioridad (Rutina, Urgente, STAT).
   - Captura de resultados analíticos, valores de referencia y resaltado automático de anomalías.
6. **Radiología e Imagenología**:
   - Solicitud de estudios (radiografía, TC, RM, ultrasonido, mastografía, fluoroscopía) con prioridad, región e indicación clínica.
   - Informe con hallazgos e impresión diagnóstica e imágenes adjuntas al estudio.
7. **Farmacia Hospitalaria**:
   - Prescripciones médicas con fármaco, concentración, dosis, vía de administración, frecuencia y duración.
   - Flujo de confirmación y dispensación de medicamentos.

---

## Uso desde otros dispositivos de la red

`npm run dev` también permite abrir el sistema desde otro equipo o celular conectado a la misma red Wi-Fi:

1. Averigua la IP de tu equipo: en PowerShell ejecuta `ipconfig` y busca **Dirección IPv4** (por ejemplo `192.168.1.50`).
2. En el otro dispositivo abre `http://192.168.1.50:5173`.
3. Si no carga, permite Node.js en el Firewall de Windows (redes privadas).

## Comandos disponibles

| Comando                            | Qué hace                                                            |
| ---------------------------------- | ------------------------------------------------------------------- |
| `npm run dev`                      | Inicia API (puerto 3001) y web (puerto 5173) juntas                 |
| `npm run db:migrate`               | Crea o actualiza las tablas de la base de datos                     |
| `npm run db:seed`                  | Aplica migraciones y carga datos de demostración (`DEMO_MODE=true`) |
| `npm run typecheck`                | Revisa errores de tipos TypeScript                                  |
| `npm test`                         | Ejecuta las pruebas de la API (base en memoria, no toca `.data/`)   |
| `npm run build`                    | Compila API y web para producción                                   |
| `npm run dev:watch -w @hsmart/api` | Solo la API, con recarga automática                                 |

El frontend se recarga solo al editarlo. Si modificas el backend y no ves los cambios, reinicia `npm run dev`.

## Solución de problemas

| Problema                                                     | Solución                                                                                            |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `node` o `npm` "no se reconoce como comando"                 | Instala Node.js 24, cierra y vuelve a abrir la terminal.                                            |
| `npm ci` falla o avisa de versión del motor (`EBADENGINE`)   | Verifica `node -v`; debe ser 24.x.                                                                  |
| En PowerShell: "la ejecución de scripts está deshabilitada"  | Ejecuta `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` y confirma con `S`.                   |
| `Port 5173 is already in use` / `EADDRINUSE :3001`           | Ya hay otra copia del sistema abierta. Ciérrala con `Ctrl + C` o cierra esa terminal.               |
| La web abre pero no deja iniciar sesión                      | Confirma que la terminal muestra `Hsmart API lista`. Revisa que `.env` exista.                      |
| Aviso "usando base de datos local embebida" en modo postgres | PostgreSQL no está encendido o `DATABASE_URL` es incorrecta (usuario, contraseña, puerto o nombre). |
| Quiero borrar todo y empezar de nuevo                        | Modo embebido: borra la carpeta `.data`. Modo postgres: `DROP DATABASE hsmart;` y créala otra vez.  |

## Estructura

```text
apps/api/src/
  modules/          Base de datos, autenticación, historias clínicas, laboratorio, radiología, farmacia
  main.ts           Inicio de la API NestJS y Socket.io
  cli.ts            Comandos db:migrate y db:seed
  seed.ts           Datos ficticios de demostración
apps/web/src/
  App.tsx           Navegación principal y vistas
  clinical.tsx      Expediente clínico: historial por ingreso, notas, signos vitales y triage
  media.tsx         Visor y carga de imágenes/documentos
  labpharmacy.tsx   Laboratorio clínico (también su vista en el expediente) y farmacia
  radiology.tsx     Órdenes e informes de radiología
  forms.tsx         Directorio de pacientes con filtro de ingreso, admisión, camas y altas
  styles.css        Sistema de diseño y tokens visuales
packages/contracts/ Tipos e interfaces TypeScript compartidos
database/migrations/ Esquema SQL y migraciones (001 inicial, 002 clínico, 003 radiología)
docs/               API, arquitectura, despliegue a producción y verificación
.data/postgres/     Base de datos embebida (se crea sola; no se sube a Git)
```

Para desplegar en un entorno real consulta [docs/production.md](docs/production.md).
