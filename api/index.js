// Compile Nest with tsc before Vercel packages this function so decorator metadata
// is preserved. No server port or permanent background worker is opened here.
process.env.HSMART_SERVERLESS = '1';
const { createHandler } = require('../infrastructure/serverless-handler.cjs');
module.exports = createHandler(async () => {
  const { createApplication } = require('../apps/api/dist/apps/api/src/application.js');
  return createApplication();
});
