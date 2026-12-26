// Entry file for hosts that load applications with require() (Passenger, cPanel "Setup Node.js App").
'use strict';
if (process.env.NASSIJ_ENV_FILE) process.loadEnvFile(process.env.NASSIJ_ENV_FILE);
import('./apps/nassij/src/main.js').catch(() => {
  console.error('NASSIJ : START_FAILED');
  process.exitCode = 1;
});
