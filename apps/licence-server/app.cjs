// Entry file for hosts that load applications with require() (Passenger, cPanel "Setup Node.js App").
'use strict';
if (process.env.NASSIJ_ENV_FILE) process.loadEnvFile(process.env.NASSIJ_ENV_FILE);
import('./apps/licence-server/src/main.js').catch(() => {
  console.error('Serveur de licences : START_FAILED');
  process.exitCode = 1;
});
