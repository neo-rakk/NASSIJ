import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { closeOnSignal, startRuntime } from './runtime-entry.ts';
import { clearDeploymentDraft, clearPendingDeployment, deployedEnvironment, readActiveDeployment, readDeploymentDraft, readPendingDeployment,
  setActiveDeployment, setPendingDeployment } from './update-deployment-state.ts';
import type { Deployment } from './update-deployment-state.ts';
import { deploymentGate, registerRuntime, requireStopped } from './update-runtime-registry.ts';

const same = (first: Deployment | undefined, second: Deployment) =>
  first?.directory === second.directory && first.version === second.version;

async function versionRuntime(home: string, base: NodeJS.ProcessEnv, chosen: Deployment, confirm?: () => Promise<void>) {
  const environment = await deployedEnvironment(home, base, chosen);
  const entry = pathToFileURL(join(chosen.directory, 'app', 'apps', 'nassij', 'src', 'runtime-entry.js'));
  const runtime = await import(entry.href) as typeof import('./runtime-entry.ts');
  return runtime.startRuntime(environment, confirm);
}

export async function bootInstalledDeployment(home: string, base: NodeJS.ProcessEnv) {
  const initial = await readActiveDeployment(home);
  const environment = initial ? await deployedEnvironment(home, base, initial) : base;
  await deploymentGate(environment, async () => {
    const active = await readActiveDeployment(home);
    const pending = await readPendingDeployment(home);
    if (pending) await requireStopped(home);
    if (await readDeploymentDraft(home)) {
      if (!pending) console.error('Mise à jour NASSIJ : préparation interrompue, reprise du service précédent');
      await clearDeploymentDraft(home);
    }
    const unregister = await registerRuntime(home);
    try {
      if (pending && !pending.trying && !same(active, pending)) {
        await setPendingDeployment(home, { ...pending, trying: true });
        const target = { directory: pending.directory, version: pending.version };
        let candidate: Awaited<ReturnType<typeof startRuntime>> | undefined;
        try {
          candidate = await versionRuntime(home, base, target, async () => {
            await setActiveDeployment(home, target);
            await clearPendingDeployment(home).catch(() => undefined);
          });
        } catch {
          if (same(await readActiveDeployment(home), target)) throw new Error('UPDATE_SERVICE_REQUIRES_RECOVERY');
        }
        if (candidate) {
          closeOnSignal(candidate, unregister);
          console.info('Mise à jour NASSIJ : version active ' + target.version);
          return;
        }
        console.error('Mise à jour NASSIJ : retour à la version précédente');
      } else if (pending && pending.trying && !same(active, pending)) {
        console.error('Mise à jour NASSIJ : démarrage interrompu, retour à la version précédente');
      }
      if (pending) await clearPendingDeployment(home);
      const runtime = active ? await versionRuntime(home, base, active) : await startRuntime(base);
      closeOnSignal(runtime, unregister);
    } catch (error) {
      await unregister();
      throw error;
    }
  });
}
