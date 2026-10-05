export function readEnvironment(env: NodeJS.ProcessEnv) {
  const serverless = env.VERCEL === '1' || env.HSMART_SERVERLESS === '1';
  const production = env.NODE_ENV === 'production' || env.VERCEL === '1';
  const deploymentMode = env.APP_ENV || (production ? 'production' : 'development');
  if (!['production', 'development', 'demo'].includes(deploymentMode)) {
    throw new Error('APP_ENV debe ser production, development o demo.');
  }
  const allowedOrigins = [
    env.WEB_ORIGIN,
    ...(env.VERCEL === '1'
      ? [env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL]
          .filter(Boolean)
          .map((host) => `https://${host}`)
      : []),
  ].filter((value): value is string => Boolean(value));
  if (!allowedOrigins.length && !production) allowedOrigins.push('http://localhost:5173');
  for (const origin of allowedOrigins) {
    const parsed = new URL(origin);
    if (parsed.origin !== origin || (production && parsed.protocol !== 'https:')) {
      throw new Error('WEB_ORIGIN debe ser un origen exacto, sin ruta, y HTTPS en despliegues.');
    }
  }
  if (!allowedOrigins.length)
    throw new Error('Configura WEB_ORIGIN con el dominio de la aplicación.');
  const settings = {
    serverless,
    production,
    deploymentMode,
    port: Number(env.PORT || 3001),
    origin: allowedOrigins[0],
    allowedOrigins,
    databaseMode: env.DATABASE_MODE || (production || serverless ? 'postgres' : 'embedded'),
    databaseUrl: env.DATABASE_URL || env.POSTGRES_URL,
    autoMigrate: env.AUTO_MIGRATE === 'true' || (!production && env.AUTO_MIGRATE !== 'false'),
    demo: env.DEMO_MODE === 'true',
    realtime:
      serverless || env.REALTIME_MODE === 'polling' ? ('polling' as const) : ('websocket' as const),
    secret:
      env.JWT_SECRET ||
      (production ? '' : 'local-development-secret-replace-before-deployment-2026'),
  };
  if (production && (settings.secret.length < 32 || settings.secret.includes('development'))) {
    throw new Error('El despliegue requiere un JWT_SECRET propio de al menos 32 caracteres.');
  }
  if (production && settings.demo && deploymentMode !== 'demo') {
    throw new Error(
      'Las cuentas ficticias en un despliegue requieren APP_ENV=demo y DEMO_MODE=true.',
    );
  }
  if ((production || serverless) && settings.databaseMode !== 'postgres') {
    throw new Error(
      'El despliegue requiere DATABASE_MODE=postgres; la base local no es persistente en Vercel.',
    );
  }
  if (settings.databaseMode === 'postgres' && !settings.databaseUrl) {
    throw new Error('Configura DATABASE_URL con la conexión PostgreSQL del entorno.');
  }
  return settings;
}
