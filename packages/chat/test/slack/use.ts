import { expect, vi } from 'vitest';
import { slack } from '#src/index';
import type { Platform } from '#src/index';
import { team } from '#test/slack/mock';
import type { SlackMock } from '#test/slack/mock';

export const wait = { timeout: 15_000 } as const;

export function platformof({ url }: Pick<SlackMock, 'url'>): Platform {
  return slack({ ...team, url, files: [url], pace: 50 });
}

// Waits until people see exactly these messages.
export async function shows(mock: SlackMock, texts: readonly string[]): Promise<void> {
  await vi.waitFor(() => {
    expect(mock.texts()).toStrictEqual(texts);
  }, wait);
}
