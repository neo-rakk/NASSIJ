import { closeOnSignal, startRuntime } from './runtime-entry.ts';

try {
  if (process.env.NASSIJ_INSTALL_HOME) await import('./bootstrap-entry.ts');
  else closeOnSignal(await startRuntime());
} catch (error) {
  const message = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'CHECK_CONFIG_AND_DATABASE';
  console.error('NASSIJ : ' + message);
  process.exitCode = 1;
}
