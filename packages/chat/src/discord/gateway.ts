import { setTimeout as sleep } from 'node:timers/promises';
import type { Logger } from '@lyen/core';
import { part, size, text } from '#src/data';
import type { Data } from '#src/data';
import { dial } from '#src/discord/socket';
import type { Socket } from '#src/discord/socket';
import { PlatformError } from '#src/error';

// https://docs.discord.com/developers/topics/opcodes-and-status-codes#gateway
const ops = { event: 0, beat: 1, identify: 2, resume: 6, again: 7, invalid: 9, hello: 10, ack: 11 };

const cfg = {
  query: '?v=10&encoding=json',
  // A bot may begin 1000 sessions a day, so many failures must not come fast.
  delay: { first: 1000, last: 120_000, grow: 2 },
  // After these, trying again would fail in the same way.
  // https://docs.discord.com/developers/topics/opcodes-and-status-codes#gateway-gateway-close-event-codes
  final: { token: 4004, least: 4010, most: 4014 },
} as const;

function isfinal(code: number): boolean {
  const { token, least, most } = cfg.final;
  return code === token || (code >= least && code <= most);
}

/** What a connection needs to know. */
export type Line = {
  readonly token: string;
  readonly intents: number;
  /** Which part of the servers this connection gets, and of how many. */
  readonly shard: readonly [shard: number, count: number];
  readonly signal: AbortSignal;
  readonly log: Logger;
  /** Asks Discord where to connect. */
  readonly where: () => Promise<string>;
  /** Saves an event. If it fails, Discord sends the event again. */
  readonly hear: (name: string, data: Data) => Promise<void>;
};

/** What is needed to go on where a connection broke. */
type Session = { id: string; url: string; seq: number | undefined; fails: number };

type Pulse = {
  readonly start: (socket: Socket, every: number) => void;
  readonly beat: (socket: Socket) => void;
  readonly stop: () => void;
  /** Whether Discord has answered the last beat. */
  alive: boolean;
};

// https://docs.discord.com/developers/events/gateway#sending-heartbeats
function pulseof(session: Session): Pulse {
  const now = { timer: undefined as NodeJS.Timeout | undefined };
  const res: Pulse = {
    alive: true,
    beat: (socket) => {
      // Only what is saved, because Discord may forget what it is told of. `NaN` becomes `null`.
      socket.send(ops.beat, session.seq ?? Number.NaN);
    },
    start: (socket, every) => {
      function beat(): void {
        if (res.alive) {
          res.alive = false;
          res.beat(socket);
          now.timer = setTimeout(beat, every);
        } else {
          socket.close();
        }
      }
      now.timer = setTimeout(beat, every * Math.random());
    },
    stop: () => {
      clearTimeout(now.timer);
    },
  };
  return res;
}

function greet({ token, intents, shard }: Line, session: Session, socket: Socket): void {
  if (session.id === '') {
    const properties = { os: process.platform, browser: 'lyen', device: 'lyen' };
    socket.send(ops.identify, { token, intents, properties, shard });
  } else {
    socket.send(ops.resume, { token, session_id: session.id, seq: session.seq });
  }
}

async function event(line: Line, session: Session, frame: Data): Promise<void> {
  const [name, data] = [text(frame, 't'), part(frame, 'd')];
  if (name === 'READY') {
    session.id = text(data, 'session_id');
    session.url = text(data, 'resume_gateway_url');
  }
  if (name === 'READY' || name === 'RESUMED') {
    session.fails = 0;
    line.log.info({ event: name, shard: line.shard }, 'Connected to Discord');
  }
  await line.hear(name, data);
  session.seq = size(frame, 's');
}

// Holds one connection, until it breaks.
async function hold(line: Line, session: Session): Promise<number | undefined> {
  const url = session.id === '' ? await line.where() : session.url;
  const pulse = pulseof(session);
  const socket = dial(new URL(cfg.query, url).href, ({ op }) => {
    pulse.alive ||= op === ops.ack;
    return op === ops.ack;
  });
  const stop = (): void => {
    socket.close();
  };
  line.signal.addEventListener('abort', stop, { once: true });
  try {
    for await (const frame of socket.frames) {
      if (frame.op === ops.hello) {
        pulse.start(socket, size(part(frame, 'd'), 'heartbeat_interval'));
        greet(line, session, socket);
      } else if (frame.op === ops.beat) {
        pulse.beat(socket);
      } else if (frame.op === ops.event) {
        await event(line, session, frame);
      } else if (frame.op === ops.again || frame.op === ops.invalid) {
        session.id = frame.op === ops.invalid && frame.d !== true ? '' : session.id;
        break;
      }
    }
  } finally {
    line.signal.removeEventListener('abort', stop);
    pulse.stop();
    socket.close();
  }
  return socket.code();
}

// Waits longer after each failure.
export async function retreat(fails: number, signal: AbortSignal): Promise<void> {
  const { first, last, grow } = cfg.delay;
  const delay = Math.min(first * grow ** fails, last);
  await Promise.allSettled([sleep(delay * Math.random(), undefined, { signal })]);
}

/**
 * Stays connected to the Gateway of Discord, and goes on where a connection broke.
 *
 * @param line - Who connects, and who hears the events.
 */
export async function gateway(line: Line): Promise<void> {
  const { signal, log, shard } = line;
  const session: Session = { id: '', url: '', seq: undefined, fails: 0 };
  while (!signal.aborted) {
    const before = session.fails;
    session.fails += 1;
    try {
      const code = await hold(line, session);
      if (code !== undefined && isfinal(code)) {
        throw new PlatformError('unauthorized', `gateway ${code}`);
      }
      log.info({ code, shard }, 'The connection to Discord ended');
    } catch (error) {
      if (error instanceof PlatformError && error.reason === 'unauthorized') {
        throw error;
      }
      log.warn({ err: error, shard }, 'The connection to Discord failed');
    }
    // A session that cannot be resumed twice in a row is given up.
    session.id = before > 1 ? '' : session.id;
    await retreat(session.fails, signal);
  }
}
