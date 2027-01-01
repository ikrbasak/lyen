import { argv } from 'node:process';
import { adapt } from '@lyen/ai-sdk';
import { connect } from '@lyen/providers';
import { sqlite } from '@lyen/sqlite';
import { z } from 'zod';

const jobs = z.object({
  file: z.string(),
  url: z.string(),
  api: z.enum(['openai', 'compatible', 'anthropic', 'google']),
  name: z.enum(['desk', 'boss', 'review']),
  id: z.string(),
  do: z.enum(['run', 'continue', 'resume']),
  prompt: z.string().default(''),
  thread: z.string().optional(),
  answer: z.unknown().optional(),
});

export const job = jobs.parse(JSON.parse(argv.at(-1) ?? ''));

export const db = sqlite(job.file);
export const model = adapt(await connect(job.api, job.url));
