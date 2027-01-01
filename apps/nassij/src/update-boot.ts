import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { closeOnSignal, startRuntime } from './runtime-entry.ts';
import { clearDeploymentDraft, clearPendingDeployment, deployedEnvironment, readActiveDeployment, readDeploymentDraft, readPendingDeployment,
  setActiveDeployment, setPendingDeployment } from './update-deployment-state.ts';
import type { Deployment } from './update-deployment-state.ts';
import { deploymentGate, registerRuntime, requireStopped } from './update-runtime-registry.ts';
import { runningVersion } from './update-availability.ts';
import { finishScheduledUpdate, scheduledUpdate, updateRecoveryKey } from './update-plan.ts';
import { prepareSwitch } from './update-switch.ts';

const same = (first: Deployment | undefined, second: Deployment) =>
  first?.directory === second.directory && first.version === second.version;

async function versionRuntime(home: string, base: NodeJS.ProcessEnv, chosen: Deployment, confirm?: () => Promise<void>) {
  const environment = await deployedEnvironment(home, base, chosen);
  const entry = pathToFileURL(join(chosen.directory, 'app', 'apps', 'nassij', 'src', 'runtime-entry.js'));
  const runtime = await import(entry.href) as typeof import('./runtime-entry.ts');
  return runtime.startRuntime(environment, confirm);
}

function supervise(home: string, systemd: boolean, runtime: Awaited<ReturnType<typeof startRuntime>>, unregister: () => Promise<void>) {
  let closing = false;
  const timer = systemd ? setInterval(() => {
    void scheduledUpdate(home).then((plan) => {
      if (!closing && plan && plan.platform === 'vps' && Date.parse(plan.at) <= Date.now()) {
        closing = true;
        process.kill(process.pid, 'SIGTERM');
      }
    }).catch(() => console.error('Mise à jour NASSIJ : calendrier illisible'));
  }, 10_000).unref() : undefined;
  closeOnSignal({ async close() { closing = true; clearInterval(timer); await runtime.close(); } }, unregister);
}

async function pendingAtBoot(home: string, environment: NodeJS.ProcessEnv, active: Deployment | undefined) {
  const plan = await scheduledUpdate(home);
  let pending = await readPendingDeployment(home);
  if (plan && !pending && active?.version === plan.version) await finishScheduledUpdate(home, plan.version, 'applied');
  else if (plan && !pending && Date.parse(plan.at) <= Date.now()) {
    await requireStopped(home);
    try {
      if ((active?.version ?? await runningVersion()) !== plan.current) throw new Error('UPDATE_NOT_AVAILABLE');
      console.info('Mise à jour NASSIJ : préparation de la version ' + plan.version);
      const migrations = active ? pathToFileURL(join(active.directory, 'app', 'apps', 'nassij', 'migrations') + sep)
        : new URL('../migrations/', import.meta.url);
      await prepareSwitch(home, environment, { platform: plan.platform, target: plan.target, migrations,
        passphrase: await updateRecoveryKey(home), expected: plan });
    } catch (error) {
      if (!await readPendingDeployment(home)) {
        const reason = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : 'UPDATE_PREPARATION_FAILED';
        await finishScheduledUpdate(home, plan.version, 'failed', reason);
        console.error('Mise à jour NASSIJ : ' + reason);
      }
    }
    pending = await readPendingDeployment(home);
  }
  return { pending, plan };
}

export async function bootInstalledDeployment(home: string, base: NodeJS.ProcessEnv) {
  const initial = await readActiveDeployment(home);
  const environment = initial ? await deployedEnvironment(home, base, initial) : base;
  await deploymentGate(environment, async () => {
    const active = await readActiveDeployment(home);
    const source = active ? await deployedEnvironment(home, base, active) : base;
    const systemd = base.NASSIJ_SYSTEMD_GUIDED === '1';
    const { pending, plan } = await pendingAtBoot(home, source, active);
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
            if (plan) await finishScheduledUpdate(home, target.version, 'applied').catch(() => undefined);
            await clearPendingDeployment(home).catch(() => undefined);
          });
        } catch {
          if (same(await readActiveDeployment(home), target)) throw new Error('UPDATE_SERVICE_REQUIRES_RECOVERY');
        }
        if (candidate) {
          supervise(home, systemd, candidate, unregister);
          console.info('Mise à jour NASSIJ : version active ' + target.version);
          return;
        }
        console.error('Mise à jour NASSIJ : retour à la version précédente');
      } else if (pending && pending.trying && !same(active, pending)) {
        console.error('Mise à jour NASSIJ : démarrage interrompu, retour à la version précédente');
      }
      if (pending && plan) await finishScheduledUpdate(home, pending.version, same(active, pending) ? 'applied' : 'restored');
      if (pending) await clearPendingDeployment(home);
      const runtime = active ? await versionRuntime(home, base, active) : await startRuntime(base);
      supervise(home, systemd, runtime, unregister);
    } catch (error) {
      await unregister();
      throw error;
    }
  });
}
