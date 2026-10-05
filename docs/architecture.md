# Arquitectura de Hsmart

## Decisión inicial

Monorepo TypeScript con React y NestJS como monolito modular. Pacientes, ingresos, camas y limpieza comparten transacciones y restricciones en PostgreSQL. Esta elección mantiene el despliegue pequeño y evita transacciones distribuidas para procesos estrechamente relacionados.

```mermaid
flowchart LR
  UI[React PWA] -->|REST con cookie HttpOnly| API[NestJS]
  API --> AUTH[Permisos por rol]
  API --> DOMAIN[Pacientes, ingresos, camas y limpieza]
  DOMAIN --> DB[(PostgreSQL)]
  DB --> OUT[Outbox persistido]
  OUT --> WS[Socket.IO]
  WS -->|Invalidar y volver a consultar| UI
  DOMAIN -. Fase posterior .-> INTEROP[HL7/FHIR]
  INTEROP -.-> LIS[Laboratorio y RIS/PACS]
```

## Consistencia

- Una asignación activa por cama y por ingreso: índices únicos parciales.
- Un ingreso activo por paciente: índice único parcial.
- Las transacciones bloquean primero el ingreso y después la cama para mantener el orden de bloqueos.
- Cada cambio de cama incrementa su versión. Un comando con versión antigua devuelve HTTP 409.
- Al dar de alta, se cierra la asignación y se crea la tarea de limpieza en la misma transacción.
- Una tarea debe iniciarse antes de completarse. Completarla cambia la cama a disponible.
- Cada comando lleva una clave de idempotencia UUID. La clave, el usuario, el resumen criptográfico de la solicitud, la respuesta, la auditoría y los eventos se confirman juntos.
- La interfaz conserva la clave de un intento fallido mientras el formulario y sus datos no cambien. Reintentar no duplica una operación confirmada cuya respuesta se haya perdido.
- Cerrar un formulario descarta su clave local. Ante una respuesta incierta, debe revisarse el registro antes de iniciar otra operación nueva.

## Tiempo real

El despliegue de pruebas en Vercel usa una función HTTP reutilizable y consultas del cliente cada 10 segundos, con indicador explícito de actualización periódica. En ese entorno no se inicia el gateway ni el publicador permanente. Los detalles siguientes describen la ejecución local y Docker con WebSockets. Consulta [Vercel](vercel.md) para configuración y límites de las pruebas alojadas.

Un publicador consulta el outbox cada 750 ms y emite eventos sin datos identificativos. El cliente vuelve a consultar la vista autorizada, tanto al recibir eventos como al reconectar. Además, consulta cada 20 segundos para recuperar posibles pérdidas. Los eventos pueden repetirse: invalidar y consultar resulta idempotente.

Publicar no implica que todos los navegadores hayan recibido el evento. La consulta completa al reconectar resuelve esa diferencia. No se promete entrega instantánea durante cortes de red. El publicador inicial está pensado para una sola instancia; varias instancias requieren coordinación y un adaptador compartido.

La pantalla muestra conexión, hora de última consulta y estados de actualización/error. Una acción muestra inmediatamente que está pendiente y solo se confirma visualmente tras la respuesta de la API. Las acciones quedan deshabilitadas sin conexión o con una consulta fallida.

## Datos y privacidad

El frontend instala únicamente el shell de la PWA: HTML, JavaScript, CSS e iconos. La API devuelve `Cache-Control: no-store`; los datos clínicos no se guardan en la caché del service worker ni en localStorage. La única preferencia persistida en el navegador es el tema visual.

Las cookies de sesión son HttpOnly, SameSite=Strict y Secure en producción. Las solicitudes mutables verifican el origen. La firma JWT expira a las ocho horas y el estado/rol del usuario se consulta en servidor. La contraseña usa scrypt y sal individual.

El perfil de limpieza recibe camas sin nombres, expedientes, ingresos ni prioridad clínica. El backend aplica permisos; ocultar botones es solo una adaptación visual.

## Guía Healthcare UX/UI aplicada

| Señal             | Tratamiento                                                |
| ----------------- | ---------------------------------------------------------- |
| Normal/disponible | Verde, texto e icono                                       |
| En preparación    | Ámbar, texto e icono                                       |
| Ocupación normal  | Azul/gris                                                  |
| Prioridad crítica | Rojo, icono de alerta y bloque prioritario                 |
| Cargando          | Skeleton o texto con indicador                             |
| Error             | Mensaje humano y reintento; se conserva la última consulta |
| Vacío             | Explicación y acción pertinente                            |
| Interacción       | Hover, foco visible, pulsación y estado pendiente          |

Texto base de 16 px, datos principales de camas de 24–26 px, botones táctiles, navegación por teclado, diálogo nativo con foco contenido y Escape, y respeto a `prefers-reduced-motion`. El modo nocturno conserva los significados de color. Las pruebas automáticas se complementarán con validación de personal clínico y tecnologías de asistencia.

En tablet y teléfono, la navegación lateral se convierte en un menú desplegable para reservar espacio a las tarjetas. El menú mantiene el foco en sus controles, se cierra con Escape y devuelve el foco al botón que lo abrió.

## Integraciones posteriores

FHIR se integrará mediante un adaptador con perfiles y versión acordados con cada sistema: Patient, Encounter, Location, ServiceRequest, Observation y DiagnosticReport son candidatos iniciales. HL7 v2 dependerá del catálogo y capacidades del LIS/RIS concreto. Habrá registro de mensajes, validación, ACK, reintentos, conciliación de identidad y cola de errores.

PACS administrará imágenes DICOM. S3/MinIO almacenará documentos y archivos vinculados por metadatos; un almacén de objetos por sí solo no sustituye PACS. Redis se incorporará cuando haya varias instancias o colas distribuidas; Kubernetes dependerá de los requisitos operativos y del equipo que lo mantenga.
