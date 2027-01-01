import { isbase64, isjson, items, known, need, record, words } from '#src/json';
import type { Json } from '#src/json';
import type { Received, Seen } from '#src/types';

const fields = [
  'contents',
  'systemInstruction',
  'generationConfig',
  'tools',
  'toolConfig',
  'safetySettings',
  'cachedContent',
  'labels',
  'serviceTier',
];

const settings = [
  'maxOutputTokens',
  'temperature',
  'topK',
  'topP',
  'stopSequences',
  'seed',
  'responseMimeType',
  'responseJsonSchema',
  'thinkingConfig',
];

// Stands for a signature that the client never had.
const skip = 'skip_thought_signature_validator';

const media = /^(?:image\/(?:png|jpeg|webp|heic|heif)|application\/pdf|text\/plain)$/u;

type Spot = { readonly at: string; readonly seen: Seen };

function signature(from: Json, { at, seen }: Spot): void {
  const { thoughtSignature: mark } = from;
  need(
    mark === undefined || mark === skip || seen.kept.has(words(mark, `${at}.thought_signature`)),
    'Thought signature is not valid.',
    { at },
  );
}

function struct(value: unknown, at: string): void {
  need(
    isjson(value),
    `Invalid value at '${at}' (type.googleapis.com/google.protobuf.Struct), ${JSON.stringify(value)}`,
    { at },
  );
}

function blob(from: Json, at: string): void {
  if (from.inlineData !== undefined) {
    const { mimeType, data } = record(from.inlineData, `${at}.inline_data`);
    need(media.test(String(mimeType)), `Unsupported MIME type: ${String(mimeType)}`, { at });
    need(
      isbase64(data),
      `Invalid value at '${at}.inline_data.data' (TYPE_BYTES), Base64 decoding failed`,
    );
    return;
  }
  const { mimeType, fileUri } = record(from.fileData, `${at}.file_data`);
  words(mimeType, `${at}.file_data.mime_type`);
  need(String(fileUri).startsWith('https:'), 'Unsupported file URI type', { at });
}

const partfields = [
  'text',
  'thought',
  'thoughtSignature',
  'inlineData',
  'fileData',
  'functionCall',
  'functionResponse',
];

function called(value: unknown, at: string): void {
  const { name, args } = record(value, `${at}.function_call`);
  words(name, `${at}.function_call.name`);
  struct(args ?? {}, `${at}.function_call.args`);
}

function returned(value: unknown, at: string): void {
  const { name, response, parts = [] } = record(value, `${at}.function_response`);
  need(
    name !== '' && typeof name === 'string',
    `${at}.function_response.name: Name cannot be empty.`,
  );
  struct(response, `${at}.function_response.response`);
  for (const item of items(parts, `${at}.function_response.parts`)) {
    blob(record(item, at), at);
  }
}

type Kind = 'call' | 'result' | 'other';

function part(value: unknown, mine: boolean, spot: Spot): Kind {
  const { at } = spot;
  const from = record(value, at);
  known(from, partfields, `${at}.`);
  signature(from, spot);
  if (from.functionCall !== undefined) {
    need(mine, 'Function call can only be in the turn of the model.', { at });
    called(from.functionCall, at);
    return 'call';
  }
  if (from.functionResponse !== undefined) {
    need(!mine, 'Function response can only be in the turn of the user.', { at });
    returned(from.functionResponse, at);
    return 'result';
  }
  if (from.text === undefined) {
    blob(from, at);
  } else {
    words(from.text, `${at}.text`);
  }
  return 'other';
}

type Turn = {
  readonly role: unknown;
  readonly calls: readonly Json[];
  readonly results: readonly Json[];
};

function pick(parts: readonly unknown[], kinds: readonly Kind[], kind: Kind): readonly Json[] {
  return parts.filter((item): item is Json => isjson(item) && kinds[parts.indexOf(item)] === kind);
}

function turn(value: unknown, at: string, seen: Seen): Turn {
  const from = record(value, at);
  const { role } = from;
  need(role === 'user' || role === 'model', 'Please use a valid role: user, model.', { at });
  const parts = items(from.parts, `${at}.parts`);
  need(parts.length > 0, `* GenerateContentRequest.${at}.parts: contents.parts must not be empty.`);
  const kinds = parts.map((item, place) =>
    part(item, role === 'model', { at: `${at}.parts[${place}]`, seen }),
  );
  return { role, calls: pick(parts, kinds, 'call'), results: pick(parts, kinds, 'result') };
}

function idsof(parts: readonly Json[], key: string): string {
  const all = parts.map((item) => {
    const { id, name } = record(item[key], key);
    return `${String(id)}/${String(name)}`;
  });
  return all.toSorted().join(' ');
}

const none: Turn = { role: undefined, calls: [], results: [] };

function paired(turns: readonly Turn[]): void {
  for (const [at, { calls, results }] of turns.entries()) {
    const before = turns[at - 1] ?? none;
    need(
      calls.length === 0 || before.role === 'user',
      'Please ensure that function call turn comes immediately after a user turn or after a function response turn.',
    );
    need(
      results.length === before.calls.length,
      before.calls.length === 0
        ? 'Please ensure that function response turn comes immediately after a function call turn.'
        : 'Please ensure that the number of function response parts is equal to the number of function call parts of the function call turn.',
    );
    need(
      idsof(results, 'functionResponse') === idsof(before.calls, 'functionCall'),
      'Function responses do not match the function calls.',
    );
  }
  need(
    (turns.at(-1)?.calls.length ?? 0) === 0,
    'Please ensure that function call turn is followed by a function response turn.',
  );
}

// Gemini 3 and later wants the signature of the first call in each step since a person spoke.
function marked(turns: readonly Turn[], model: string): void {
  const start = turns.findLastIndex(({ role, results }) => role === 'user' && results.length === 0);
  for (const { calls } of /gemini-[3-9]/u.test(model) ? turns.slice(start) : []) {
    const [first] = calls;
    need(
      first === undefined || first.thoughtSignature !== undefined,
      'Function call is missing a thought_signature in functionCall parts. This is required for tools to work correctly, and missing thought_signature may lead to degraded model performance.',
    );
  }
}

function declared(value: unknown): void {
  const names = items(value ?? [], 'tools').flatMap((tool, at) => {
    const from = record(tool, `tools[${at}]`);
    known(from, ['functionDeclarations'], `tools[${at}].`);
    return items(from.functionDeclarations, `tools[${at}].function_declarations`).map((item) => {
      const { name, parametersJsonSchema } = record(item, 'function_declarations');
      need(
        /^[a-zA-Z_][\w.:-]{0,127}$/u.test(String(name)),
        'Invalid function name. Must start with a letter or an underscore. Must be alphanumeric (a-z, A-Z, 0-9), underscores (_), dots (.), colons (:), or dashes (-), with a maximum length of 128.',
      );
      need(
        record(parametersJsonSchema, 'parameters_json_schema').type === 'object',
        `functionDeclaration \`${String(name)}\` parameters schema should be of type OBJECT.`,
      );
      return String(name);
    });
  });
  need(new Set(names).size === names.length, 'Duplicate function declaration found.');
}

export function check({ headers, body, path }: Received, seen: Seen): void {
  need(
    typeof headers['x-goog-api-key'] === 'string',
    "Method doesn't allow unregistered callers (callers without established identity). Please use API Key or other form of API consumer identity to call this API.",
    { status: 403 },
  );
  known(body, fields);
  known(record(body.generationConfig ?? {}, 'generation_config'), settings, 'generation_config.');
  const all = items(body.contents, 'contents');
  need(all.length > 0, '* GenerateContentRequest.contents: contents is not specified');
  const turns = all.map((item, at) => turn(item, `contents[${at}]`, seen));
  paired(turns);
  marked(turns, path);
  declared(body.tools);
}
