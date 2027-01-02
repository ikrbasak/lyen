// What the project outside of the workspace runs, as `scripts/pack.ts` describes.
export const source = `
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
export const provider = `
import { anthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { router } from "@lyen/ai-sdk";
import { calls, createFeedback, evaluate, found, includes, ranked, worked } from "@lyen/evals";
import { otel } from "@lyen/otel";
import { readSkills } from "@lyen/skills";
import { ConnectionError, createClient, createServer } from "@lyen/mcp";
import { createClient as callPeer, createServer as createPeer } from "@lyen/a2a";
import { createServer as createEditor } from "@lyen/acp";
import { createCall, realtime, speak, voiced } from "@lyen/voice";
import { FileError, docx, html, pdf } from "@lyen/files";
import { createKnowledge, createSearch, embed, knowledgeTools } from "@lyen/rag";
import type { KnowledgeBase } from "@lyen/rag";
import { SandboxError, docker, sandboxTools, unsandboxed } from "@lyen/sandbox";
import { PageError, browserTools, createBrowser } from "@lyen/browser";
import { createChat, discord, slack, teams, telegram, whatsapp } from "@lyen/chat";
import { chromium } from "playwright-core";
import { postgres } from "@lyen/postgres";
import type { Pool } from "@lyen/postgres";
import { redis } from "@lyen/redis";
import type { Client } from "@lyen/redis";
import { sqlite } from "@lyen/sqlite";
import { createHistory, createKit, createMemory } from "@lyen/core";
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
  model: model("openai/gpt-6.2-sol"),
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
  scorers: [includes(), calls({ max: 0 }), worked()],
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
const past = createHistory({ archive: sqlite(":memory:").archive, log });
await start({ agents: { chat }, history: past, log }).run("chat", "Hi");
const [ended] = await past.list({ name: "chat", status: "done" });
if (ended?.usage.output !== 1) throw new Error("The history is wrong");
const docs = createSearch({ embedder, vectors: sqlite(":memory:").vectors });
await docs.add([{ id: "a", text: "Hello", data: { open: true } }]);
const [hit] = await docs.find("Hello", { where: { open: true } });
if (hit?.text !== "Hello") throw new Error("The search found nothing");
const names = createSearch({ keywords: sqlite(":memory:").keywords });
await names.add([{ id: "a", text: "Drill AB-1234" }]);
const [code] = await names.find("ab-1234");
if (code?.score !== 1) throw new Error("The keywords found nothing");
const hits = await evaluate({
  id: "hits", name: "Hits", description: "Finds the drill",
  cases: [{ input: "ab-1234", docs: ["a"] }],
  run: async ({ input }) => names.find(input),
  scorers: [found(), ranked()],
});
if (hits.scores.found !== 1 || hits.scores.ranked !== 1) throw new Error(JSON.stringify(hits));
const [size] = await embed(embedder, "Hello");
if (size !== 5) throw new Error("The vector is wrong");
const about = { id: "lessons", name: "Lessons", description: "What was learned" };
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
const letter: unknown = await docx(new Uint8Array()).catch((error: unknown) => error);
if (!(letter instanceof FileError) || !letter.message.includes("its end is missing")) throw new Error("Expected a FileError");
const remote = { id: "shop", name: "Shop", description: "Orders", log };
const shop = createClient({ ...remote, server: { command: "no-such-program" } });
const gone: unknown = await shop.list().catch((error: unknown) => error);
if (!(gone instanceof ConnectionError)) throw new Error("Expected a ConnectionError");
const offered = createServer(app, { ...remote, tools: { chat } });
const url = "https://shop.test/mcp";
const platform = slack({ token: "x", secret: "x", bot: "U1" });
const team = createChat(app, "chat", { ...remote, platform, store, allow: () => false });
if ((await team.respond(new Request(url))).status !== 405) throw new Error("The chat is wrong");
const peer = createPeer(app, "chat", { ...remote, url, store });
const asked = await peer.fetch(new Request(url, { method: "POST" }), { caller: "ada" });
if (asked.status !== 415 || peer.describe().status !== 200) throw new Error("The A2A server is wrong");
const peers = start({
  agents: { chat }, log,
  tools: { far: callPeer({ ...remote, id: "far", url, fetch: async (at, init) => init.method === "GET" ? peer.describe() : peer.fetch(new Request(at, init), { caller: "ada" }) }).tool({ approve: false }) },
});
const helped = app.work({ poll: 10 });
const far = await peers.run("far", { prompt: "Hi" });
await helped.stop();
if (far.text !== "Hello") throw new Error("The A2A client is wrong");
const screen: string[] = [];
// This project has no types of Node, so the output is made by hand.
const output = { writable: true, write: (text: string) => screen.push(text) > 0, on: skip, off: skip };
async function* typed() { yield JSON.stringify(hello) + "\\n"; }
const hello = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1 } };
const editor = createEditor(app, "chat", { ...remote, store, memory: createMemory({ store }) });
await editor.serve({ input: typed(), output });
if (!screen.join("").includes('"protocolVersion":1')) throw new Error("The ACP server is wrong");
void [discord({ token: "x", bot: "1" }), telegram({ token: "1:x", secret: "x", bot: "b" })];
void [teams({ id: "x", secret: "x", tenant: "72f988bf-0000-4000-8000-00000000000a" })];
void [whatsapp({ token: "x", secret: "x", verify: "x", number: "1" })];
const loud = speak((signal) => app.stream("chat", "Hi", { signal }), {
  speaker: { id: "mouth", async *speak(text) { yield { data: new TextEncoder().encode(text), media: "audio/pcm;rate=24000" }; } },
});
for await (const { data } of loud) if (new TextDecoder().decode(data) !== "Hello") throw new Error("The voice is wrong");
const lost: unknown = await createCall({
  live: realtime({ key: "x", model: "m", url: "ws://127.0.0.1:1" }),
  reply: ({ text, signal }) => app.stream("chat", text, { signal }),
}).catch((error: unknown) => error);
if (!(lost instanceof Error) || !lost.message.includes("is lost")) throw new Error("The call is wrong");
const spoken = await createCall({
  live: voiced({
    model: { id: "text", async *stream() {} },
    listener: { id: "ear", listen: async () => "Hi" },
    speaker: { id: "mouth", async *speak() {} },
  }),
  reply: ({ text, signal }) => app.stream("chat", text, { signal }),
});
spoken.send(new Uint8Array(48000).map((_byte, at) => (at < 24000 && at % 2 ? 32 : 0)));
for await (const part of spoken) {
  if (part.type !== "said" || part.text !== "Hi") throw new Error("The voiced call is wrong");
  break;
}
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
