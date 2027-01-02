// Serves the built site the way GitHub Pages does: below `/lyen`, a folder gets its slash by a
// redirect, and an unknown address gets `404.html`.
import { once } from 'node:events';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import path from 'node:path';

const cfg = {
  from: path.resolve(import.meta.dirname, '../dist'),
  base: '/lyen/',
  port: 4322,
  types: new Map([
    ['.html', 'text/html; charset=utf-8'],
    ['.css', 'text/css; charset=utf-8'],
    ['.js', 'text/javascript; charset=utf-8'],
    ['.json', 'application/json'],
    ['.md', 'text/markdown; charset=utf-8'],
    ['.txt', 'text/plain; charset=utf-8'],
    ['.svg', 'image/svg+xml'],
    ['.png', 'image/png'],
    ['.woff2', 'font/woff2'],
    ['.xml', 'application/xml'],
  ]),
  status: { found: 200, moved: 301, missing: 404 },
} as const;

function send(res: ServerResponse, file: string, status: number): void {
  // A build removes files while this runs.
  if (!existsSync(file)) {
    res.writeHead(cfg.status.missing).end();
    return;
  }
  const type = cfg.types.get(path.extname(file)) ?? 'application/octet-stream';
  res.writeHead(status, { 'content-type': type });
  createReadStream(file).pipe(res);
}

const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (!pathname.startsWith(cfg.base)) {
    // Only here: on the real domain, nothing outside of `/lyen` belongs to this site.
    res.writeHead(cfg.status.moved, {
      location: path.posix.join(cfg.base, pathname === '/lyen' ? '' : pathname),
      'cache-control': 'no-store',
    });
    res.end();
    return;
  }
  const file = path.join(cfg.from, decodeURIComponent(pathname.slice(cfg.base.length)));
  const found = file.startsWith(cfg.from) ? statSync(file, { throwIfNoEntry: false }) : undefined;
  if (found?.isDirectory() === true && !pathname.endsWith('/')) {
    res.writeHead(cfg.status.moved, { location: `${pathname}/`, 'cache-control': 'no-store' });
    res.end();
    return;
  }
  const page = found?.isDirectory() === true ? path.join(file, 'index.html') : file;
  if (statSync(page, { throwIfNoEntry: false })?.isFile() === true) {
    send(res, page, cfg.status.found);
  } else {
    send(res, path.join(cfg.from, '404.html'), cfg.status.missing);
  }
});

server.listen(cfg.port, '127.0.0.1');
await once(server, 'listening');
console.log(`http://localhost:${cfg.port}${cfg.base}`);
