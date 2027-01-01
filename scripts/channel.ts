const channels = ['alpha', 'beta', 'latest'] as const;

export type Channel = (typeof channels)[number];

export function parse(text: string | undefined): Channel {
  const channel = channels.find((one) => one === text);
  if (!channel) {
    throw new Error(`Name a channel: ${channels.join(', ')}`);
  }
  return channel;
}

export function belongs(version: string, channel: Channel): void {
  const { kind = 'latest' } = /^\d+\.\d+\.\d+(?:-(?<kind>.+)\.\d+)?$/u.exec(version)?.groups ?? {
    kind: 'unknown',
  };
  if (kind !== channel) {
    throw new Error(`${version} is not a version for ${channel}`);
  }
}
