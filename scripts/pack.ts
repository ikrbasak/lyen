// Typechecks and runs a project outside the workspace that has installed the packed packages, or
// with a version, such as `0.1.0`, those from npm.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const root = path.join(import.meta.dirname, '..');
const { positionals } = parseArgs({ allowPositionals: true });
const [version] = positionals;
const dir = mkdtempSync(path.join(tmpdir(), 'lyen-pack-'));
const versions = {
  typescript: '7.1.2',
  zod: '4.6.7',
  '@opentelemetry/api': '1.10.0',
  'playwright-core': '1.66.1',
  '@ai-sdk/openai': '4.0.145',
  '@ai-sdk/anthropic': '4.0.129',
};

const names = [
  'core',
  'ai-sdk',
  'sqlite',
  'postgres',
  'redis',
  'evals',
  'rag',
  'files',
  'sandbox',
  'browser',
  'otel',
  'skills',
  'mcp',
];

const source = `
import { createKit, ValidationError } from "@lyen/core";
import type { App, Kit, Logger, Tool } from "@lyen/core";
import { z } from "zod";

type Deps = { db: { find(id: number): string }; redis: { get(key: string): string } };
const skip = (): void => {};
const log: Logger = { debug: skip, info: skip, warn: skip, error: skip, child: () => log };
const kit: Kit<Deps> = createKit<Deps>();

export const user = kit.tool({
  id: "get-user", name: "Get user", description: "Get user",
  input: z.object({ id: z.string().transform(Number) }),
  needs: ["db"],
  run: async ({ input, deps }) => {
    // @ts-expect-error redis is not in needs
    void (() => deps.redis);
    return deps.db.find(input.id);
  },
});
export const app: App<{ user: typeof user }> = kit.start({
  tools: { user },
  deps: { db: { find: (id) => \`user \${id}\` } },
  log,
});
// @ts-expect-error db is missing
kit.start({ tools: { user }, deps: {}, log });
export type Any = Tool<Deps, "db", typeof user.input, string>;

const res: string = await app.run("user", { id: "7" });
if (res !== "user 7") throw new Error(\`Unexpected result: \${res}\`);
// @ts-expect-error id must be a string
const err: unknown = await app.run("user", { id: 7 }).catch((error: unknown) => error);
if (!(err instanceof ValidationError)) throw new Error("Expected a ValidationError");
`;

// With the real provider packages, whose types only compile with `skipLibCheck`.
const provider = `
import { anthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { router } from "@lyen/ai-sdk";
import { calls, createFeedback, evaluate, includes } from "@lyen/evals";
import { otel } from "@lyen/otel";
import { readSkills } from "@lyen/skills";
import { ConnectionError, createClient, createServer } from "@lyen/mcp";
import { FileError, html, pdf } from "@lyen/files";
import { createKnowledge, createSearch, embed, knowledgeTools } from "@lyen/rag";
import type { KnowledgeBase } from "@lyen/rag";
import { SandboxError, docker, sandboxTools, unsandboxed } from "@lyen/sandbox";
import { PageError, browserTools, createBrowser } from "@lyen/browser";
import { chromium } from "playwright-core";
import { postgres } from "@lyen/postgres";
import type { Pool } from "@lyen/postgres";
import { redis } from "@lyen/redis";
import type { Client } from "@lyen/redis";
import { sqlite } from "@lyen/sqlite";
import { createKit } from "@lyen/core";
import type { Logger } from "@lyen/core";

const skip = (): void => {};
const log: Logger = { debug: skip, info: skip, warn: skip, error: skip, child: () => log };
const lines = [
  { type: "response.created", response: { id: "r", created_at: 0, model: "m" } },
  { type: "response.output_item.added", output_index: 0, item: { type: "message", id: "a" } },
  { type: "response.output_text.delta", item_id: "a", delta: "Hello" },
  { type: "response.output_item.done", output_index: 0, item: { type: "message", id: "a" } },
  { type: "response.completed", response: { usage: { input_tokens: 3, output_tokens: 1 } } },
];
const body = lines.map((line) => "data: " + JSON.stringify(line) + "\\n\\n").join("");
const headers = { "content-type": "text/event-stream" };
const openai = createOpenAI({ apiKey: "x", fetch: async () => new Response(body, { headers }) });
const model = router({ openai, anthropic });
// @ts-expect-error there is no such provider
void (() => model("google/gemini"));
void model("anthropic/claude-sonnet-5-6");

const { agent, start } = createKit();
const chat = agent({
  id: "chat",
  name: "Chat",
  description: "Answers",
  model: model("openai/gpt-5"),
  instructions: "Be brief.",
  skills: await readSkills("skills"),
});
const app = start({ agents: { chat }, store: sqlite(":memory:").store, trace: otel(), log });
const res = await app.run("chat", "Hi");
if (res.text !== "Hello" || res.usage.input !== 3) throw new Error(JSON.stringify(res));
const report = await evaluate({
  id: "greeting", name: "Greeting", description: "Says hello",
  cases: [{ input: "Hi", expected: "hello" }],
  run: async ({ input }) => app.run("chat", input),
  scorers: [includes(), calls({ tools: [] })],
});
if (!report.passed || report.scores.includes !== 1) throw new Error(JSON.stringify(report));
const opinions = createFeedback({
  id: "opinions", name: "Opinions", description: "What users say",
  store: sqlite(":memory:").store,
  trace: otel(),
});
await opinions.add({ run: "a", score: true });
await opinions.add({ run: "b", score: false, comment: "Too short", by: "ada" });
const [poor] = await opinions.list({ below: 0.5 });
if (poor?.comment !== "Too short") throw new Error("The feedback is wrong");
if ((await opinions.prune({ age: 0 })) !== 2) throw new Error("The feedback is still there");
const embedder = { id: "size", embed: async (texts: readonly string[]) => texts.map((text) => [text.length, 1]) };
const docs = createSearch({ embedder, vectors: sqlite(":memory:").vectors });
await docs.add([{ id: "a", text: "Hello", data: { open: true } }]);
const [hit] = await docs.find("Hello", { where: { open: true } });
if (hit?.text !== "Hello") throw new Error("The search found nothing");
const names = createSearch({ keywords: sqlite(":memory:").keywords });
await names.add([{ id: "a", text: "Drill AB-1234" }]);
const [code] = await names.find("ab-1234");
if (code?.score !== 1) throw new Error("The keywords found nothing");
const [size] = await embed(embedder, "Hello");
if (size !== 5) throw new Error("The vector is wrong");
const about = { id: "lessons", name: "Lessons", description: "What we learned" };
const { store, keywords } = sqlite(":memory:");
const base = createKnowledge({ ...about, store, search: createSearch({ keywords }), scope: ["team"] });
const kit = createKit<{ base: KnowledgeBase<"team">; team: string }>();
const { add, find } = knowledgeTools(kit, {
  ...about,
  needs: ["base", "team"],
  open: ({ deps }) => deps.base.within({ team: deps.team }),
});
const lessons = kit.start({ tools: { add, find }, deps: { base }, context: ["team"], log });
await lessons.run("add", { title: "Refunds", text: "5 days" }, { context: { team: "a" } });
const mine = await lessons.run("find", { query: "refunds" }, { context: { team: "a" } });
const others = await lessons.run("find", { query: "refunds" }, { context: { team: "b" } });
if (mine.length !== 1 || others.length !== 0) throw new Error("The knowledge is wrong");
// @ts-expect-error there is no embedder
void (() => createSearch({ vectors: sqlite(":memory:").vectors }));
if (html("<h1>Hi</h1><script>no</script>").text !== "# Hi") throw new Error("The HTML is wrong");
const draw = "BT /F1 12 Tf 9 9 Td (Hello) Tj ET";
const file = [
  "%PDF-1.4",
  "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
  "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
  "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 99 99] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj",
  "4 0 obj << /Length " + draw.length + " >>",
  "stream",
  draw,
  "endstream endobj",
  "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
  "trailer << /Root 1 0 R >>",
].join("\\n");
const { pages } = await pdf(new TextEncoder().encode(file));
if (pages[0]?.text !== "Hello") throw new Error("The PDF is wrong");
const broken: unknown = await pdf(new Uint8Array()).catch((error: unknown) => error);
if (!(broken instanceof FileError)) throw new Error("Expected a FileError");
const remote = { id: "shop", name: "Shop", description: "Orders", log };
const shop = createClient({ ...remote, server: { command: "no-such-program" } });
const gone: unknown = await shop.list().catch((error: unknown) => error);
if (!(gone instanceof ConnectionError)) throw new Error("Expected a ConnectionError");
const offered = createServer(app, { ...remote, tools: { chat } });
const url = "https://shop.test/mcp";
const near = createClient({
  ...remote,
  server: { url, fetch: async (at, init) => offered.fetch(new Request(at, init)) },
});
const heard = await near.call("chat", { prompt: "Hi" });
if (heard.text !== "Hello") throw new Error("The MCP server is wrong");
await near.close();
const box = unsandboxed({ folder: "." });
await box.write("made/here", "Hello");
const { out } = await box.run(["cat", "made/here"]);
if (out !== "Hello") throw new Error("The program read something else");
const away: unknown = await box.read("../x").catch((error: unknown) => error);
if (!(away instanceof SandboxError)) throw new Error("Expected a SandboxError");
void docker({ prefix: "pack", image: "alpine" });
const shell = createKit<{ box: typeof box }>();
const { read } = sandboxTools(shell, { id: "code", name: "Code", description: "A shell", needs: ["box"], open: ({ deps }) => deps.box });
const reader = shell.start({ tools: { read }, deps: { box }, log });
const part = await reader.run("read", { path: "made/here" });
if (part.text !== "Hello") throw new Error("The tool read something else");
const web = createBrowser({
  id: "web", name: "Web", description: "Pages",
  browser: () => chromium.launch(), hosts: ["shop.example"], log,
});
const surf = createKit<{ web: typeof web }>();
const { visit } = browserTools(surf, {
  id: "web", name: "Web", description: "A shop",
  needs: ["web"], open: ({ deps, run }) => deps.web.within(run.id), approve: false,
});
const surfer = surf.start({ tools: { visit }, deps: { web }, log });
const refused: unknown = await surfer.run("visit", { url: "file:///etc/passwd" }).catch((error: unknown) => error);
if (!(refused instanceof PageError) || refused.reason !== "blocked") throw new Error("Expected a PageError");
await web.close();
const pool: Pool = {
  query: async () => ({ rows: [{ value: '"kept"' }] }),
  connect: async () => { throw new Error("Not used"); },
};
const db = await postgres(pool);
if ((await db.store.get("a")) !== "kept") throw new Error("The store found nothing");
const client: Client = {
  sendCommand: async (args) => JSON.stringify(args),
  duplicate: () => { throw new Error("Not used"); },
};
const sent = JSON.stringify(await redis(client).store.get("a"));
if (sent !== '["HGET","{lyen}:store","a"]') throw new Error(sent);
`;

function run(cmd: string, args: string[], cwd: string): void {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd, stdio: 'inherit' });
}

const needed = ['LICENSE', 'README.md', 'dist/index.d.mts', 'dist/index.mjs', 'package.json'];

// Only what users need may be published: no sources, tests or configs.
function inspect(name: string): void {
  const list = execFileSync('tar', ['-tzf', path.join(dir, `${name}.tgz`)], { encoding: 'utf8' });
  const files = list
    .trim()
    .split('\n')
    .map((file) => file.replace(/^package\//u, ''));
  const missing = needed.filter((file) => !files.includes(file));
  const extra = files.filter(
    (file) => !needed.includes(file) && !/^dist\/[^/]+\.(?:mjs|mjs\.map|d\.mts)$/u.test(file),
  );
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(`@lyen/${name} lacks [${missing.join(', ')}] and has [${extra.join(', ')}]`);
  }
}

try {
  for (const name of version === undefined ? names : []) {
    run(
      'pnpm',
      ['--filter', `@lyen/${name}`, 'pack', '--out', path.join(dir, `${name}.tgz`)],
      root,
    );
    inspect(name);
  }
  const deps: Record<string, string> = { ...versions };
  for (const name of names) {
    deps[`@lyen/${name}`] = version ?? `file:./${name}.tgz`;
  }
  writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'consumer', private: true, type: 'module', dependencies: deps }),
  );
  mkdirSync(path.join(dir, 'skills', 'tone'), { recursive: true });
  writeFileSync(
    path.join(dir, 'skills', 'tone', 'SKILL.md'),
    '---\nname: tone\ndescription: How to write\n---\nBe kind.\n',
  );
  writeFileSync(path.join(dir, 'main.ts'), source);
  writeFileSync(path.join(dir, 'provider.ts'), provider);
  run('npm', ['install', '--no-audit', '--no-fund'], dir);

  const flags = ['--strict', '--target', 'esnext', '--skipLibCheck', 'false', '--types', ''];
  const tsc = ['tsc', ...flags, 'main.ts'];
  run('npx', [...tsc, '--noEmit', '--module', 'preserve', '--moduleResolution', 'bundler'], dir);
  run('npx', [...tsc, '--declaration', '--module', 'nodenext'], dir);
  run('node', ['main.js'], dir);
  const loose = ['tsc', '--strict', '--target', 'esnext', '--skipLibCheck', '--module', 'nodenext'];
  run('npx', [...loose, 'provider.ts'], dir);
  run('node', ['provider.js'], dir);
  console.log('The packages are valid.');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
