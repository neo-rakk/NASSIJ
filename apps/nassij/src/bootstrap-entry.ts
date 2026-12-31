import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { createBootstrap } from './bootstrap.ts';
import { guidedConfiguration } from './installation-config.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const guided = await guidedConfiguration(process.env, root);
if (!guided) throw new Error('PRIVATE_INSTALL_HOME_REQUIRED');
const { home, configured } = guided;
if (configured) {
  Object.assign(process.env, configured);
  await import('./main.ts');
} else {
  const app = await createBootstrap(home, root, new URL('../migrations/', import.meta.url));
  const port = z.coerce.number().int().min(1).max(65535).parse(process.env.PORT ?? process.env.NASSIJ_PORT ?? 3000);
  await app.listen({ host: process.env.NASSIJ_HOST ?? '127.0.0.1', port });
  console.info('NASSIJ : préparation disponible sur /install');
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => void app.close().catch(() => { process.exitCode = 1; }));
  }
}
