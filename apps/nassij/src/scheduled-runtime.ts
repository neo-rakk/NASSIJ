import { fileURLToPath } from 'node:url';
import { guidedConfiguration, scheduledEnvironment } from './installation-config.ts';
import { readDeploymentDraft, readPendingDeployment } from './update-deployment-state.ts';
import { deploymentGate, registerRuntime } from './update-runtime-registry.ts';

export async function scheduledRuntime(): Promise<{ environment: NodeJS.ProcessEnv; unregister?: () => Promise<void> }> {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const guided = await guidedConfiguration(process.env, root);
  if (!guided) return { environment: process.env };
  const configured = await scheduledEnvironment();
  return deploymentGate(configured, async () => {
    if (await readPendingDeployment(guided.home) || await readDeploymentDraft(guided.home)) throw new Error('UPDATE_PENDING');
    const environment = await scheduledEnvironment();
    return { environment, unregister: await registerRuntime(guided.home) };
  });
}
