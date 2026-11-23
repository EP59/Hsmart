# Verificación de la primera entrega

Este documento conserva el registro histórico de la primera entrega. Las suites automatizadas y Playwright se retiraron posteriormente al simplificar el proyecto; los resultados siguientes no representan pruebas ejecutables en la versión actual. La verificación actual usa `npm run typecheck`, `npm test` (pruebas de integración de la API sobre PGlite en memoria, en `apps/api/test`), `npm run build` y el recorrido manual del README.

## Entorno

- Windows, Node.js 24.13.0, npm 11.6.2.
- API NestJS y frontend Vite ejecutados localmente.
- PostgreSQL embebido PGlite para persistencia y pruebas de dominio.
- Chromium de Playwright para flujos y revisión visual.

## Resultados

- Nueve pruebas de backend: validación de fechas, identidad provisional, idempotencia, ingreso único, conflicto de asignación, ciclo de alta/limpieza, reversión de transacciones, privacidad por rol, autenticación y persistencia al reabrir. Algunos casos agrupan varias comprobaciones.
- Cinco pruebas de navegador: ciclo completo con dos sesiones, permisos de limpieza, error/reintento/vacío/desconexión, tamaños de pantalla con accesibilidad y formulario con conservación de datos/foco.
- Revisión visual de capturas de escritorio (1512 px), tablet (820 px), teléfono (390 px) y modo oscuro.
- Análisis automático con axe-core para reglas WCAG A/AA y WCAG 2.1 AA: sin infracciones detectadas en las vistas comprobadas. Esto no equivale a una certificación completa de accesibilidad.
- Compilación TypeScript y generación del frontend/PWA verificadas.
- Instalación de dependencias: auditoría npm sin vulnerabilidades reportadas en la instalación efectuada.

## Límites de lo comprobado

Docker no está instalado en este equipo, por lo que los contenedores y PostgreSQL como servidor externo no se ejecutaron aquí. Los archivos de despliegue se revisaron, pero requieren validación en un entorno con Docker.

La prueba de asignaciones simultáneas comprueba resultados y restricciones sobre PGlite, cuyo acceso local se serializa. Queda pendiente comprobar bloqueos, aislamiento y carga con múltiples conexiones contra PostgreSQL externo.

No se probaron integraciones HL7/FHIR, equipos médicos, certificados HTTPS, disponibilidad de múltiples réplicas ni operación clínica real. Esos componentes pertenecen a fases posteriores.

## Particularidad de Windows/OneDrive

El directorio sincronizado marcó carpetas de datos como de solo lectura. Windows permite operar sobre esas carpetas, pero el sistema virtual de archivos de PostgreSQL embebido interpretaba el atributo como falta de permisos de escritura al reabrir. El arranque local normaliza ese atributo exclusivamente en directorios propios de la base, conservando archivos y ACL. Se verificó el cierre y reapertura con datos persistidos.
