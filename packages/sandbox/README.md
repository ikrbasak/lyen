# @lyen/sandbox

Let agents run programs and work on files.

```sh
pnpm add @lyen/sandbox
```

## A folder of your own machine

```ts
import { unsandboxed } from '@lyen/sandbox';

const box = unsandboxed({ folder: '/home/ada/shop' });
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

The type `Sandbox` is all a backend must offer, and `Sandboxes` opens and closes many. Write them for a service such as E2B or Daytona, and check them with the same cases as ours. They are plain data for any test runner:

```ts
import { contract } from '@lyen/sandbox';

test.each(contract.sandbox)('$name', async ({ run, expected }) => {
  await expect(run(await create())).resolves.toStrictEqual(expected);
});
test.each(contract.sandboxes)('$name', async ({ run, expected }) => {
  await expect(run(mine())).resolves.toStrictEqual(expected);
});
```

Each case needs a new and empty sandbox.
