import type { Model, ModelRequest, Settings } from '@lyen/core';

type Question = {
  readonly system: string;
  /** What the model works on. It gets it as JSON. */
  readonly data: unknown;
  readonly format: ModelRequest['format'];
  readonly settings: Settings;
  readonly signal: AbortSignal;
};

// Asks a model once, for an answer in JSON.
export async function ask(model: Model, question: Question): Promise<unknown> {
  const { system, data, format, settings, signal } = question;
  const parts = model.stream({
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: JSON.stringify(data) },
    ],
    tools: [],
    choice: 'none',
    format,
    settings,
    signal,
  });
  let text = '';
  for await (const part of parts) {
    text += part.type === 'text' ? part.text : '';
  }
  return JSON.parse(text);
}
