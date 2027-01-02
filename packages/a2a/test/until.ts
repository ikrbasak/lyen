import { vi } from 'vitest';

// Waits for what must happen. Only the time limit of the test ends this, because a busy machine can
// take long. It gives up right before that, so that the failure says what was missing.
export async function until(check: () => unknown): Promise<void> {
  await vi.waitFor(check, { timeout: 19_000 });
}
