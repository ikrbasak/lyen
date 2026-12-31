# @lyen/browser

> [!WARNING]
> Lyen is in early alpha. Anything can change without notice, and it has not been proven in production yet.

Let agents use web pages in a browser that you pass, only on the hosts that you allow.

```sh
pnpm add @lyen/browser playwright-core
pnpm exec playwright-core install --only-shell chromium
```

The second line downloads a Chromium into the cache of Playwright. Nothing is downloaded by an install alone.

```ts
import { browserTools, createBrowser } from '@lyen/browser';
import type { Pages, Setup } from '@lyen/browser';
import { chromium } from 'playwright-core';

type Deps = { web: Pages; user: { id: string } };
const kit = createKit<Deps>();

const web = createBrowser({
  id: 'web',
  name: 'Web',
  description: 'The shop of our supplier',
  browser: () => chromium.launch(),
  hosts: ['shop.example', '*.shop.example'],
  assets: ['cdn.example'],
  log,
});
const setup = {
  id: 'web',
  name: 'Web',
  needs: ['web', 'user'],
  open: ({ deps, run }) => deps.web.within(`${deps.user.id}/${run.id}`),
  approve: ({ sends }) => sends,
} satisfies Setup<Deps, 'web' | 'user'>;

const pages = browserTools(kit, { ...setup, description: 'The shop of our supplier' });
const buyer = kit.agent({ ...rest, tools: { ...pages } });
const app = kit.start({ agents: { buyer }, deps: { web }, context: ['user'], log });
```

## Tools

| Tool                          | What it does                                                  |
| ----------------------------- | ------------------------------------------------------------- |
| `visit`                       | Opens an address, in a new tab or in one that is open         |
| `page`                        | Reads a page again, or its next part                          |
| `click`, `type`, `choose`     | Uses an element                                               |
| `press`                       | Presses a key                                                 |
| `scroll`, `back`, `wait`      | Moves in a page, or waits for a text or some seconds          |
| `picture`                     | Shows the model what is visible, if its provider takes images |
| `tabs`, `leave`               | Lists the open tabs, or closes one                            |
| `secretTool` and `uploadTool` | Made separately, see below                                    |

- A model reads a page as its accessibility tree, in which each element has a reference: `- button "Pay" [ref=e12]`. It names the page, the reference and the element. If any of them is not the same any more, nothing is done and the model hears why. What a person approves is therefore what is clicked.
- A page longer than `limit.size` comes in parts.
- `approve` is required: `true`, `false`, or a function. The function gets the `action`, the `input`, the `url` of the page now, and `sends`, which says whether the click or key is likely to send a form. It is asked for `visit`, `click`, `type`, `choose`, `press`, `secret` and `upload`. The others are never asked about.
- There is no tool to extract data. Give the agent an `output` schema instead.
- Without an agent, use `web.within(key)`: `open`, `read`, `act`, `picture`, `tabs` and `close`.

## Whose pages

`within(key)` gives each key its own cookies, logins, storage and tabs. The key must hold the customer, and must come from your own data, never from a model. Two runs with the same key share the same pages, so add the id of the run or conversation unless you want that.

`look` sets the language, the size and a saved login for each key.

## Pauses, crashes and errors

Pages live in this process and in the browser. They are gone when nobody has used them for `limit.idle`, when the browser ends, or when your program restarts. A run that goes on after that gets a `PageError` with the reason `gone`, which tells the model that logins and typed text are lost, and that it has to open the address again. **A run that waits longer than `idle` for an approval finds its page gone.** Raise `idle` if people take their time.

An action that was cut off by a crash, or that took too long, is never repeated by itself. The model hears that it may have been carried out or not (`unsure`), and should look first.

## Secrets and files

```ts
import { secretTool, uploadTool } from '@lyen/browser';

const secret = secretTool(kit, {
  ...setup,
  secrets: {
    shop: {
      description: 'The password of the shop',
      hosts: ['shop.example'],
      value: () => env.SHOP_PASSWORD,
    },
  },
});
```

The model fills in the secret by its name. It goes only into a password field, only in a page or frame of its hosts, and only over HTTPS or to a host in `internal`. In all that the model gets, the value is replaced with `[secret]`, also if the page shows it, and there is no picture of such a page. What is in any password field is hidden as well.

`uploadTool` works the same way for files that you list. Without it, nothing can be uploaded. Without `download`, nothing can be downloaded:

```ts
createBrowser({
  ...rest,
  download: async ({ key, name, stream }) => `Saved as ${await files.save(key, name, stream)}`,
  dialog: ({ type, message }) => type === 'confirm' && message === 'Delete the draft?',
});
```

By default, alerts are closed and all other dialogs are answered with no.

## What is blocked

Every connection of a session goes through a small proxy on your machine, which this package starts and which only the session can use. It checks each host, so the list also holds for redirects, frames, scripts, sockets, workers and new tabs, and a blocked host never gets a request.

- `hosts`: whose pages may be opened. `*` means the whole internet. Only the usual ports are allowed unless you write one.
- `assets`: from where pages may load only parts, such as scripts and pictures.
- `internal`: which of those hosts may be in your own network. Everything there is blocked otherwise, also behind a public name, and so are `file:` and all else that is not HTTP or HTTPS.
- `limit`: 30 seconds for an action, 5 minutes without use, 10 sessions, 5 tabs, 20,000 letters of a page and 200 MB for each session.

## A browser that you did not start here

`browser` takes a browser, which stays yours to close, or a function that starts or connects one, which `web.close()` closes again. A browser that already runs is used by its CDP address:

```ts
createBrowser({ ...rest, browser: () => chromium.connectOverCDP('http://127.0.0.1:9222') });
```

The browser must reach the proxy. If it cannot, or ignores it, no page is opened and you get an error. For a server of Playwright on another machine, open the way with `chromium.connect(address, { exposeNetwork: '<loopback>' })`. Otherwise set `remote: true`, and know what no longer holds:

| Guarantee          | On this machine, or with a way to the proxy | With `remote: true`                                                                                                                                                                                                                                             |
| ------------------ | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Blocked addresses  | Holds                                       | The first request to a blocked host is stopped. **A redirect is followed**, so its target gets a request, also in the network of that browser. The tab is then closed, and the model sees nothing of it. A name can lead elsewhere than it did for your machine |
| `limit.bytes`      | Holds                                       | Is not checked                                                                                                                                                                                                                                                  |
| Separate customers | Hold if the browser keeps contexts apart    | The same                                                                                                                                                                                                                                                        |
| No downloads       | Holds if the browser obeys                  | The same                                                                                                                                                                                                                                                        |

Whoever else can reach that browser, for example its CDP port, can read every page and login in it. Never connect to a browser in which a person is logged in.

Only Chromium is tested, started by Playwright and over CDP. Browsers that are not Chromium but speak CDP are untested. One that cannot take pictures gives an error for `picture`, and the rest goes on working.

## What it does not protect from

- **Pages that mislead the model.** All text, pictures and dialogs of a page come from strangers and can hold instructions. The tools say so to the model, which is no guarantee. Allow few hosts, ask for approval, and use the `injection` guard of core.
- **Data that leaves through allowed hosts.** A page can send what is typed into it to its own host and to those in `assets`, without a form and before anyone clicks. With `hosts: ['*']` a misled agent can put anything into an address.
- **Forms that nobody recognizes.** `sends` knows buttons that send a form, and counts every key. A link or script can order something too. Use `approve: true` if that matters.
- **Changes between approval and click.** The element and its text must be the same, but the price next to it may not be.
- **Secrets that a page changes.** One that shows a password backwards or letter by letter is not recognized. Give a secret only to hosts that you trust with it.
- **WebRTC.** It is switched off by a script, which a page may get around. Start Chromium with `--force-webrtc-ip-handling-policy=disable_non_proxied_udp` to be sure.
- **Holes in the browser.** Keep Chromium up to date and its sandbox on. For hostile sites, run it in a container.
- **A proxy of your own.** It cannot be combined with this one. Use `remote: true` and block addresses there.

## Tests

The tests of this package need the Chromium from above. They serve their pages on this machine and never use your own browser.
