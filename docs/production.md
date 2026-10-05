# Despliegue y trabajo pendiente

## Entrega actual

Se incluyen Dockerfiles, proxy Nginx y Compose con PostgreSQL. Compose arranca en modo de demostración para desarrollo. Esta entrega es una base ejecutable para evaluación; el despliegue hospitalario requiere completar los elementos siguientes.

## Preparar un entorno sin demostración

1. Crear una base PostgreSQL nueva y sus respaldos, con acceso restringido.
2. Definir `NODE_ENV=production`, `DEMO_MODE=false`, `DATABASE_MODE=postgres`, un `JWT_SECRET` aleatorio de al menos 32 caracteres y credenciales propias de base de datos.
3. Configurar `COMPOSE_WEB_ORIGIN=https://dominio-del-hospital` y terminar TLS en un proxy o balanceador delante del servicio web. El proxy debe admitir WebSockets. La cookie Secure requiere HTTPS.
4. Construir imágenes con `docker compose build` y levantar PostgreSQL con `docker compose up -d db`.
5. Aplicar la migración con `docker compose run --rm --no-deps api npm run db:migrate`. Configurar `AUTO_MIGRATE=false` para el arranque habitual.
6. Aprovisionar usuarios y catálogo mediante un proceso administrativo controlado. La consola de administración y la integración con el proveedor de identidad aún están pendientes; el seed de demostración no se utiliza para esto.
7. Levantar API y web, comprobar `/api/health`, verificar acceso por rol, realizar una restauración de respaldo y ensayar el procedimiento de contingencia.

El Compose de desarrollo no incluye certificados, balanceador, alta disponibilidad ni aprovisionamiento de usuarios. El contenedor de API incluye herramientas de migración; una fase de endurecimiento reducirá las dependencias y la superficie de ejecución.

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

## Siguientes módulos y esfuerzo

Rangos iniciales por persona con experiencia y disponibilidad de validación clínica; no son compromisos de calendario ni incluyen certificaciones o esperas de proveedores.

| Módulo                      | Trabajo restante                                                           | Estimación                |
| --------------------------- | -------------------------------------------------------------------------- | ------------------------- |
| Administración              | Usuarios, permisos por área, catálogo y reservas de camas                  | 2–4 semanas               |
| Urgencias y triage          | Evaluaciones, cola, reevaluación, asignación y protocolos configurables    | 3–5 semanas               |
| Consulta e historia clínica | Citas, notas versionadas, alergias, antecedentes, signos vitales           | 5–8 semanas               |
| Laboratorio e imagenología  | Órdenes, resultados, alertas confirmadas, documentos y conectores          | 4–8 semanas + proveedores |
| Farmacia                    | Catálogo, inventario, prescripción y administración con validación clínica | 4–8 semanas               |
| Facturación básica          | Cargos, cuentas, pagos y conciliación                                      | 3–5 semanas               |
| Indicadores                 | Definiciones, agregación, filtros y calidad de datos                       | 2–3 semanas               |
| Endurecimiento transversal  | Seguridad, disponibilidad, recuperación y validación de operación          | 4–8 semanas iniciales     |

La primera interfaz incluye conteos operativos derivados de la consulta actual. Los indicadores históricos requieren eventos y definiciones acordadas antes de calcular tiempos de espera, ocupación temporal o rotación de camas.
