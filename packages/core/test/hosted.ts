import type { HostedResult, HostedTool, Model, ModelPart, ModelRequest, Reason } from '#src/index';

export const web: HostedTool = {
  kind: 'acme.web_search',
  args: { size: 'low' },
  providers: ['acme'],
};
export const late: HostedTool = { ...web, late: true };

export const search: ModelPart = {
  type: 'call',
  id: 's1',
  name: 'web',
  input: { query: 'May' },
  by: 'acme',
  meta: { acme: { item: 1 } },
};
export const result: HostedResult = {
  type: 'result',
  id: 's1',
  name: 'web',
  data: [{ url: 'https://a.test', secret: 'xyz' }],
  failed: false,
  by: 'acme',
  meta: { acme: { item: 2 } },
};
export const found: ModelPart = result;
export const page: ModelPart = { type: 'source', id: '1', url: 'https://a.test' };
export const image: ModelPart = { type: 'file', data: 'aGk=', media: 'image/png' };

export function words(text: string, block = 't'): ModelPart {
  return { type: 'text', text, block };
}

export function finish(reason: Reason = 'stop'): ModelPart {
  return { type: 'finish', reason, usage: { input: 1, output: 1, cached: 0 } };
}

export type Scripted = { readonly model: Model; readonly requests: readonly ModelRequest[] };

// A model whose provider runs tools. Each step sends the next list of parts.
export function scripted(...turns: readonly (readonly ModelPart[])[]): Scripted {
  const requests: ModelRequest[] = [];
  const model: Model = {
    id: 'acme/one',
    async *stream(req): AsyncGenerator<ModelPart> {
      const parts = turns[requests.length];
      requests.push(req);
      if (!parts) {
        throw new Error('overloaded');
      }
      yield* parts;
    },
  };
  return { model, requests };
}
