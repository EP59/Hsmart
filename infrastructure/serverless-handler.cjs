function restoreApiPath(req) {
  const url = new URL(req.url || '/', 'http://internal');
  const routedPath = url.searchParams.get('__hsmart_path') || req.query?.__hsmart_path;
  if (url.pathname === '/api/index' && typeof routedPath === 'string') {
    url.pathname = `/api/${routedPath.replace(/^\/+/, '')}`;
  }
  url.searchParams.delete('__hsmart_path');
  req.url = `${url.pathname}${url.search}`;
}

function createHandler(loadApplication) {
  let application;
  return async function handler(req, res) {
    try {
      restoreApiPath(req);
      if (!application) {
        application = Promise.resolve()
          .then(loadApplication)
          .catch((error) => {
            application = undefined;
            throw error;
          });
      }
      const app = await application;
      return app.getHttpAdapter().getInstance()(req, res);
    } catch (error) {
      console.error(
        'No se pudo iniciar Hsmart:',
        error instanceof Error ? error.message : 'Error de inicio',
      );
      res.setHeader('Cache-Control', 'no-store');
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          message:
            'El servicio no está disponible. Revisa la configuración de la API y la conexión PostgreSQL del despliegue.',
        }),
      );
    }
  };
}

module.exports = { createHandler, restoreApiPath };
