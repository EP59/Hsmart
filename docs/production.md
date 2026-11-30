# Despliegue y trabajo pendiente

## Entrega actual

Esta entrega es una base ejecutable para evaluación; el despliegue hospitalario requiere completar los elementos siguientes.

## Preparar un entorno sin demostración

1. Crear una base PostgreSQL nueva y sus respaldos, con acceso restringido.
2. Definir `NODE_ENV=production`, `DEMO_MODE=false`, `DATABASE_MODE=postgres`, un `JWT_SECRET` aleatorio de al menos 32 caracteres y credenciales propias de base de datos.
3. Configurar `WEB_ORIGIN=https://dominio-del-hospital` y terminar TLS en un proxy o balanceador delante del servicio web. El proxy debe admitir WebSockets. La cookie Secure requiere HTTPS.
4. Aprovisionar una instancia PostgreSQL, aplicar la migración con `npm run db:migrate` y configurar `AUTO_MIGRATE=false` para el arranque habitual.
5. Aprovisionar usuarios y catálogo mediante un proceso administrativo controlado. La integración con un proveedor de identidad aún está pendiente; el seed de demostración no se utiliza para esto.
6. Levantar API y web, comprobar `/api/health`, verificar acceso por rol, realizar una restauración de respaldo y ensayar el procedimiento de contingencia.

El repositorio no incluye contenedores, certificados, balanceador, alta disponibilidad ni aprovisionamiento de usuarios; esos elementos deben definirse para el entorno de despliegue.

## Antes de producción

- Identidad: proveedor OAuth2/OIDC, MFA, ciclo de vida de usuarios, revocación de sesiones y recuperación de acceso. El logout actual elimina la cookie; no revoca un JWT que ya haya sido copiado.
- Permisos: ampliar RBAC por servicio, ámbito hospitalario y relación asistencial; registrar accesos a expedientes además de mutaciones.
- Auditoría: almacenamiento protegido contra modificaciones, retención y revisión; las tablas actuales registran cambios, pero no constituyen una bitácora inmutable certificada.
- Datos: detección y conciliación de duplicados, edición con historial, validación de identidad, consentimientos, catálogo de camas y áreas, reserva, bloqueo por mantenimiento y transferencias.
- Operación: políticas de respaldo, recuperación comprobada, objetivos RPO/RTO, cifrado de discos/respaldos, secretos administrados, gestión de incidentes y continuidad sin red.
- Observabilidad: métricas y alertas, seguimiento del outbox, límites distribuidos de intentos, depuración programada de claves de idempotencia y eventos publicados, correlación de errores.
- Escala: pruebas con PostgreSQL real y múltiples conexiones; coordinación del publicador, adaptador Socket.IO compartido y balanceador antes de añadir réplicas.
- Calidad: validación con personal clínico, lector de pantalla, navegación táctil real, pruebas de carga, penetración y recuperación. Los protocolos de triage y alertas deben ser acordados y validados por el hospital.
- Integración: acuerdos HL7/FHIR, LIS y RIS/PACS, identidad maestra, vocabularios, reconciliación, validación y monitoreo de mensajes.
- Cumplimiento: identificar jurisdicción y obligaciones aplicables con responsables clínicos, de privacidad y jurídicos. Este repositorio no declara cumplimiento regulatorio.

## Estado de los módulos

Usuarios, agenda, alergias y antecedentes, alertas, inventario, administración de medicamentos, reservas de cama, consentimientos, facturación básica, indicadores, bitácora, respaldos y exportación FHIR están implementados (ver README). Siguen pendientes los puntos de «Antes de producción» que dependen de infraestructura, proveedores o validación clínica.
