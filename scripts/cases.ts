// What `scripts/speed.ts` measures, outside of the workspace. It prints the milliseconds of each case.
// It must run with the newest version on npm too, so it only uses what both have.
export const cases = `
import { rmSync } from "node:fs";

const from = performance.now();
const { createKit, createMemory } = await import("@lyen/core");
const res = { import: performance.now() - from };
const { sqlite } = await import("@lyen/sqlite");
const { z } = await import("zod");

const cfg = { warm: 150, budget: 250 };
const { tool, agent, workflow, start } = createKit();
const skip = () => {};
const log = { debug: skip, info: skip, warn: skip, error: skip, child: () => log };
const about = (id) => ({ id, name: id, description: id });
const input = z.object({ value: z.number() });
const usage = { input: 1, output: 1, cached: 0 };

// Calls the tool until there are enough results, and then answers.
const model = (calls, pieces = 1) => ({
  id: "fake",
  async *stream({ messages }) {
    const done = messages.filter(({ role }) => role === "assistant").length;
    if (done < calls) {
      yield { type: "call", id: "c" + done, name: "add", input: { value: done } };
      yield { type: "finish", reason: "calls", usage };
      return;
    }
    for (let at = 0; at < pieces; at++) yield { type: "text", text: "word " };
    yield { type: "finish", reason: "stop", usage };
  },
});

const add = tool({ ...about("add"), input, needs: [], run: async ({ input: { value } }) => ({ value: value + 1 }) });
const make = (id, calls, pieces) => agent({
  ...about(id), instructions: "Be brief.", model: model(calls, pieces), tools: { add }, limit: { steps: calls + 5 },
});
let flow = workflow({ ...about("flow"), input });
for (let at = 0; at < 50; at++) flow = flow.step(add);

const clean = () => { for (const end of ["", "-wal", "-shm"]) rmSync("speed.db" + end, { force: true }); };
clean();
const db = sqlite("speed.db");
const memory = createMemory({ store: db.store, last: 10 });
const chat = agent({ ...about("chat"), instructions: "Be brief.", model: model(0), memory });
const agents = { ten: make("ten", 10), many: make("many", 200), long: make("long", 0, 1000) };
const app = start({ agents, workflows: { flow }, log });
const saved = start({ agents: { chat, ten: agents.ten }, workflows: { flow }, store: db.store, log });

const check = (ok, what) => { if (!ok) throw new Error("Wrong result: " + JSON.stringify(what)); };
const ask = async (on, id, prompt = "Hi") => {
  const answer = await on.run(id, prompt);
  check(answer.text.startsWith("word"), answer);
};
const walk = async (on) => {
  const end = await on.run("flow", { value: 0 });
  check(end.value === 50, end);
};
const all = {
  "agent, 10 tool calls": () => ask(app, "ten"),
  "agent, 200 tool calls": () => ask(app, "many"),
  "agent, 100 runs at once": () => Promise.all(Array.from({ length: 100 }, () => ask(app, "ten"))),
  "agent, stream of 1000 pieces": async () => {
    let count = 0;
    for await (const _ of app.stream("long", "Hi").text()) count++;
    check(count === 1000, count);
  },
  "workflow, 50 steps": () => walk(app),
  "saved agent, 10 tool calls": () => ask(saved, "ten"),
  "saved workflow, 50 steps": () => walk(saved),
  "saved conversation": () => ask(saved, "chat", { prompt: "Hi", thread: "t1", user: "ada" }),
};
for (const [name, work] of Object.entries(all)) {
  const warm = performance.now() + cfg.warm;
  do await work(); while (performance.now() < warm);
  const begin = performance.now();
  let count = 0;
  do { await work(); count++; } while (performance.now() - begin < cfg.budget);
  res[name] = (performance.now() - begin) / count;
}
db.close();
clean();
console.log(JSON.stringify(res));
`;
