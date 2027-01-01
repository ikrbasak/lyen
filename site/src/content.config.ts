import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';

// What people call the topic in other places, so that the search finds it by these names too.
const extend = z.object({ words: z.string().optional() });
const schema = docsSchema({ extend });

export const collections = { docs: defineCollection({ loader: docsLoader(), schema }) };
