// Entry file for hosts that load applications with require() (Passenger, cPanel "Setup Node.js App").
'use strict';
const guided = Boolean(process.env.NASSIJ_INSTALL_HOME);
if (process.env.NASSIJ_ENV_FILE && !guided) process.loadEnvFile(process.env.NASSIJ_ENV_FILE);
const entry = guided ? import('./apps/nassij/src/bootstrap-entry.js') : import('./apps/nassij/src/main.js');
entry.catch(() => {
  console.error('NASSIJ : START_FAILED');
  process.exitCode = 1;
});
