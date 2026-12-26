import { setTimeout as delay } from 'node:timers/promises';

// The previous step is only accepted while the current one lasts: never generate it just before a boundary.
export async function previousStepTimestamp() {
  const remaining = 30_000 - Date.now() % 30_000;
  if (remaining < 3_000) await delay(remaining + 50);
  return Date.now() - 30_000;
}
