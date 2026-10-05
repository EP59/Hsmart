import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readEnvironment } from '../src/environment';

const requireFromTest = createRequire(__filename);
const { createHandler, restoreApiPath } = requireFromTest(
  '../../../infrastructure/serverless-handler.cjs',
);
const cloud = {
  VERCEL: '1',
  NODE_ENV: 'production',
  VERCEL_URL: 'hsmart-preview.vercel.app',
  VERCEL_PROJECT_PRODUCTION_URL: 'hsmart.vercel.app',
  DATABASE_URL: 'postgresql://test:test@database.example/hsmart?sslmode=require',
  JWT_SECRET: 'test-only-secret-abcdefghijklmnopqrstuvwxyz-123456',
};

test('Vercel usa PostgreSQL, consultas periódicas y orígenes exactos', () => {
  const settings = readEnvironment(cloud);
  assert.equal(settings.databaseMode, 'postgres');
  assert.equal(settings.realtime, 'polling');
  assert.equal(settings.production, true);
  assert.deepEqual(settings.allowedOrigins, [
    'https://hsmart-preview.vercel.app',
    'https://hsmart.vercel.app',
  ]);
  assert.equal(settings.allowedOrigins.includes('https://otro-proyecto.vercel.app'), false);
  assert.equal(settings.autoMigrate, false);
});

test('un despliegue rechaza base efímera, secreto débil y demostración no autorizada', () => {
  assert.throws(() => readEnvironment({ ...cloud, DATABASE_MODE: 'embedded' }), /DATABASE_MODE/);
  assert.throws(() => readEnvironment({ ...cloud, JWT_SECRET: 'corto' }), /JWT_SECRET/);
  assert.throws(() => readEnvironment({ ...cloud, DATABASE_URL: '' }), /DATABASE_URL/);
  assert.throws(() => readEnvironment({ ...cloud, DEMO_MODE: 'true' }), /APP_ENV=demo/);
  assert.throws(() => readEnvironment({ ...cloud, WEB_ORIGIN: 'http://hsmart.example' }), /HTTPS/);
  assert.throws(
    () => readEnvironment({ ...cloud, WEB_ORIGIN: 'https://hsmart.example/ruta' }),
    /sin ruta/,
  );
  assert.equal(readEnvironment({ ...cloud, APP_ENV: 'demo', DEMO_MODE: 'true' }).demo, true);
});

test('la ejecución local mantiene WebSockets y la base embebida', () => {
  const settings = readEnvironment({ NODE_ENV: 'development' });
  assert.equal(settings.realtime, 'websocket');
  assert.equal(settings.databaseMode, 'embedded');
  assert.equal(settings.origin, 'http://localhost:5173');
});

test('el adaptador recupera rutas anidadas y conserva parámetros de búsqueda', () => {
  const req = { url: '/api/index?__hsmart_path=patients&search=Mar%C3%ADa' };
  restoreApiPath(req);
  assert.equal(req.url, '/api/patients?search=Mar%C3%ADa');
  const nested = { url: '/api/index', query: { __hsmart_path: 'auth/login' } };
  restoreApiPath(nested);
  assert.equal(nested.url, '/api/auth/login');
  const original = { url: '/api/beds/123/assign?__hsmart_path=beds%2F123%2Fassign' };
  restoreApiPath(original);
  assert.equal(original.url, '/api/beds/123/assign');
});

test('solicitudes simultáneas comparten una inicialización de Nest', async () => {
  let boots = 0;
  const calls: string[] = [];
  const handler = createHandler(async () => {
    boots++;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return {
      getHttpAdapter: () => ({ getInstance: () => (req: { url: string }) => calls.push(req.url) }),
    };
  });
  await Promise.all([handler({ url: '/api/health' }, {}), handler({ url: '/api/config' }, {})]);
  assert.equal(boots, 1);
  assert.deepEqual(calls, ['/api/health', '/api/config']);
});

test('un fallo de arranque se devuelve como 503 y el siguiente intento puede recuperarse', async () => {
  let boots = 0;
  const handler = createHandler(async () => {
    if (++boots === 1) throw new Error('Fallo de conexión de prueba');
    return {
      getHttpAdapter: () => ({
        getInstance: () => (_req: unknown, res: { statusCode: number }) => {
          res.statusCode = 200;
        },
      }),
    };
  });
  const response = {
    statusCode: 0,
    body: '',
    headers: {} as Record<string, string>,
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
    end(value: string) {
      this.body = value;
    },
  };
  await handler({ url: '/api/health' }, response);
  assert.equal(response.statusCode, 503);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.ok(!response.body.includes('Fallo de conexión de prueba'));
  await handler({ url: '/api/health' }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(boots, 2);
});
