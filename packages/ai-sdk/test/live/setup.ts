import { createKit } from '@lyen/core';
import type { Logger, Model, Schema, Tool } from '@lyen/core';
import { connect, serve } from '@lyen/providers';
import type { Api, Script, Server } from '@lyen/providers';
import { pino } from 'pino';
import { onTestFinished } from 'vitest';
import { z } from 'zod';
import { adapt } from '#src/index';

// A model of a real package of the AI SDK, which talks over HTTP to a server on this machine.
export type Live = { readonly server: Server; readonly model: Model };

export async function live(api: Api, script: Script): Promise<Live> {
  const server = await serve(api, script);
  onTestFinished(server.close);
  return { server, model: adapt(await connect(api, server.url)) };
}

export const log: Logger = pino({ enabled: false });

type About = Readonly<Record<'id' | 'name' | 'description' | 'instructions', string>>;

export const about: About = {
  id: 'chat',
  name: 'Chat',
  description: 'Answers',
  instructions: 'Be brief.',
};

type Place = { readonly city: string };

const city: Schema<Place> = z.object({ city: z.string(), unit: z.enum(['c', 'f']).optional() });

export const weather: Tool<
  object,
  never,
  Schema<Place>,
  Place & { readonly sky: string }
> = createKit().tool({
  id: 'weather',
  name: 'Weather',
  description: 'Tells the weather in a city',
  input: city,
  needs: [],
  run: async ({ input }) => ({ city: input.city, sky: 'clear' }),
});
