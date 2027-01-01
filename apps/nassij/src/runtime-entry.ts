import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { createAssociationApp } from './app.ts';
import { associationConfig, associationDatabase } from './config.ts';

export async function startRuntime(environment = process.env, confirm?: () => Promise<void>) {
  const database = openDatabase(associationDatabase(environment));
  let app: Awaited<ReturnType<typeof createAssociationApp>> | undefined;
  let starting = Boolean(confirm);
  let listening = false;
  try {
    app = await createAssociationApp(database, await associationConfig(environment), {
      appRoot: fileURLToPath(new URL('../', import.meta.url)),
      migrations: new URL('../migrations/', import.meta.url),
      starting: () => starting,
      checkingStartup: () => !listening,
      environment,
    });
    if (confirm) {
      const result = await app.inject('/health');
      if (result.statusCode !== 200 || result.json().status !== 'ready') throw new Error('UPDATE_HEALTH_FAILED');
    }
    const port = z.coerce.number().int().min(1).max(65535).parse(environment.PORT ?? environment.NASSIJ_PORT ?? 3000);
    listening = true;
    await app.listen({ host: environment.NASSIJ_HOST ?? '127.0.0.1', port });
    if (confirm) await confirm();
    starting = false;
    console.info('NASSIJ prêt sur le port ' + port);
    const active = app;
    return {
      async close() { try { await active.close(); } finally { await database.end(); } },
    };
  } catch (error) {
    await app?.close().catch(() => undefined);
    await database.end().catch(() => undefined);
    throw error;
  }
}

export function closeOnSignal(runtime: { close(): Promise<void> }, after?: () => Promise<void>) {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void runtime.close().finally(() => after?.()).catch(() => { process.exitCode = 1; });
    });
  }
}
