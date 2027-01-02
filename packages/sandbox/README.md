# @lyen/sandbox

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Let agents run programs and work on files.

```sh
pnpm add @lyen/sandbox
```

```ts
import { docker } from '@lyen/sandbox';

const boxes = docker({ prefix: 'shop', image: 'python:3.14-slim' });

const box = await boxes.open(session.user);
await box.write('main.py', 'print(6 * 7)');
const { out } = await box.run(['python3', 'main.py']); // 42
await boxes.close(session.user);
```

## Tools for agents

```ts
import { docker, sandboxTools } from '@lyen/sandbox';
import type { Sandboxes } from '@lyen/sandbox';

type Deps = { boxes: Sandboxes; session: { user: string } };
const kit = createKit<Deps>();

const code = sandboxTools(kit, {
  id: 'code',
  name: 'Code',
  description: 'Python 3.14 without a network',
  needs: ['boxes', 'session'],
  open: ({ deps, signal }) => deps.boxes.open(deps.session.user, { signal }),
  approve: { run: ({ input }) => input.program !== 'python3' },
});
const analyst = kit.agent({ ...rest, tools: { ...code }, compact: { tokens: 100_000 } });
const app = kit.start({ agents: { analyst }, deps: { boxes }, context: ['session'], log });
```

| Tool     | What it does                                                                             |
| -------- | ---------------------------------------------------------------------------------------- |
| `run`    | Runs a program with a list of arguments. Its output also goes to whoever streams the run |
| `read`   | Reads a text file by lines, in parts if it is long                                       |
| `write`  | Writes a whole file                                                                      |
| `edit`   | Replaces a text that is in a file exactly once, or everywhere with `all`                 |
| `list`   | Lists a folder, or all below it                                                          |
| `search` | Finds files by the text in them, by name, or both. Needs `grep`                          |

- `open` picks the sandbox from `deps` or `run.id`. The model sees neither the key nor a way to change it. Leave out tools that an agent should not have, for example `const { read, list, search } = code`.
- `approve` asks a person before `run`, `write` or `edit`: always, or when your function returns true. Name the programs that need no approval and not those that do. `sh`, `python3`, `find`, `git` and many others can start any other program, so approving them approves everything.
- An agent gets at most `limits.show` characters of an output, its start and its end. All of it is kept in `.output` in the work folder, and the note says where, so the agent reads or searches the rest instead of running the program again. Output beyond `limits.max` is lost, because the program is stopped there. With `compact`, a shortened result keeps the exit code and the name of that file.
- A deep list and a search leave out `.git`, `node_modules` and `.output`. Set `skip` to change that.
- Changes of files by one set of tools happen one after the other for each sandbox. Two agents with separate tools can overwrite each other's work.
- After a crash in the middle of a program, `app.continue` runs that program again.

With one sandbox for each run, close it when the run is over, but not while it waits:

```ts
const open = ({ deps, run, signal }) => deps.boxes.open(run.id, { signal });

const stream = app.stream('analyst', 'Sum up sales.csv', { context });
try {
  await stream.result;
  await boxes.close(stream.id);
} catch (error) {
  if (!(error instanceof SuspendedError)) await boxes.close(stream.id);
  throw error;
}
```

## Docker

`docker` uses the `docker` command of the machine. A sandbox begins with nothing: no network, not even to your machine, none of your environment variables, no root and no way to become it, and a root file system that cannot be changed. The only place to write is `/work`, which is kept in memory.

| Setting            | Default | What it limits                                                             |
| ------------------ | ------- | -------------------------------------------------------------------------- |
| `limits.memory`    | 512     | Megabytes of memory, together with the files                               |
| `limits.disk`      | 256     | Megabytes of files, and 100 files for each megabyte                        |
| `limits.cpus`      | 1       | Processors                                                                 |
| `limits.processes` | 128     | Processes and threads                                                      |
| `limits.life`      | 1 hour  | Milliseconds until the sandbox ends, used or not                           |
| `network`          | none    | The Docker network to join                                                 |
| `env`              | none    | Variables for programs. Agents and everyone who may use Docker can read it |

Get the image first with `docker pull`; a run never downloads one. It needs `sh`, `setsid`, `find`, `stat` and the other usual programs, as the images based on Alpine and Debian have. An image with volumes is refused, because they have no limit.

### How long one lives

The key decides. `open` finds the sandbox of a key again, also from another process on the same Docker, and starts an empty one if there is none.

| Key                      | Who shares it                                                               |
| ------------------------ | --------------------------------------------------------------------------- |
| The id of the run        | One run, also when it goes on after a pause or a crash                      |
| The id of a conversation | All runs of the conversation                                                |
| The id of a customer     | Everything of this customer, so one of the runs can change files of another |

- Take the key from your code, never from a model. Whoever has the key has the files.
- Close a sandbox when you are done. One that is forgotten, also after a crash, ends by itself after `life`, and Docker removes it. `boxes.clear({ age })` removes old ones earlier, and `docker ps --filter label=dev.lyen.sandbox` shows them.
- **Files are gone when it ends**, for example while a run waits a day for an approval, or when Docker restarts. Choose a longer `life`, or copy what must last to your own storage. The next `open` gives an empty sandbox.
- Settings are part of the key. After you change one, `open` starts a new sandbox. `close` ends the old one too.

### What it does not hold back

- **Holes in the kernel or in Docker.** A container shares the kernel with all others. For people you do not trust at all, use a service with virtual machines, or a Docker runtime such as gVisor.
- **What a program does with what you open.** With a `network` it can send files anywhere and reach your own servers. Docker has no list of allowed hosts.
- **Use up to the limits.** A sandbox can keep its processors and memory busy until it ends, and you decide how many sandboxes there are. Reads and writes of the image on disk have no limit.
- **Programs that detach themselves** with `setsid`. They go on until the sandbox ends, within its limits. If they take all processes, nothing else starts: close the sandbox.
- **Everyone who may use Docker** on the machine. They can read files and `env`, and are as good as root there. So is your app.
- **Harm in the results.** What a program prints or writes can mislead a model. The `injection` guard of `@lyen/core` checks what tools return.

## A folder of your own machine

```ts
import { unsandboxed } from '@lyen/sandbox';

const box = unsandboxed({ folder: '/home/ada/shop' });
const code = sandboxTools(kit, {
  ...about,
  needs: ['box'],
  open: ({ deps }) => deps.box,
  approve: { run: ({ input }) => input.program !== 'ls', write: true, edit: true },
});
```

**This is no sandbox.** Programs run as you, with your files, your network and your rights. Use it only where you would run the commands yourself, such as for a coding agent on your own machine, and look at the commands first.

- Reading, writing, listing and deleting files stays inside the folder, links included. A program can leave it, and one that swaps a folder for a link at the right moment can lead a write outside too.
- Programs get only `PATH`, `HOME`, `LANG` and `TMPDIR` from your environment. Pass `env` to change that. They can still read a key from a file.
- There is no limit on memory, processors or disk.
- It needs macOS or Linux.

## What a sandbox does

| Method               | What it does                                                                           |
| -------------------- | -------------------------------------------------------------------------------------- |
| `run(command, opts)` | Runs a program with a list of arguments. No shell reads them                           |
| `read(path, opts)`   | Reads a file as bytes, or a part of it with `from` and `size`                          |
| `write(path, data)`  | Writes a whole file and makes its folders. If that fails, the old file stays as it was |
| `list(path, opts)`   | Lists a folder, or all below it with `deep`. `skip` leaves out names                   |
| `delete(path)`       | Removes a file or a folder                                                             |

```ts
const { code, out, err, stopped } = await box.run(['npm', 'test'], {
  signal,
  timeout: 120_000,
  max: 5_000_000,
  output: ({ from, text }) => process.stdout.write(text),
});
```

- A program that fails is not an error: look at `code`. `stopped` says that it took longer than `timeout` (one minute by default) or wrote more than `max` bytes (one million by default). An aborted `signal` rejects.
- A stopped program is killed at once, so it cannot refuse. What it started and left running ends too, also when a program ends by itself or your process crashes. Only a program that detaches itself with `setsid` goes on.
- Programs have no input to read.
- Everything else that goes wrong is a `SandboxError` with a `reason`, such as `missing`, `outside`, `full` or `lost`.

## Another backend

The type `Sandbox` is all a backend must offer, and `Sandboxes` opens and closes many. Write them for a service such as E2B or Daytona, and check them with the same cases as the backends here. They are plain data for any test runner:

```ts
import { contract } from '@lyen/sandbox';

test.each(contract.sandbox)('$name', async ({ run, expected }) => {
  await expect(run(await create())).resolves.toStrictEqual(expected);
});
test.each(contract.sandboxes)('$name', async ({ run, expected }) => {
  await expect(run(mine())).resolves.toStrictEqual(expected);
});
```

Each case needs a new and empty sandbox. If your service ends one that is still in use, throw a `SandboxError` with the reason `lost`.
