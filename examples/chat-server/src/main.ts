import { once } from 'node:events';
import { server } from '#src/server';

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
const port = typeof address === 'object' ? address?.port : undefined;

// What the browser sends, if the page calls `useChat()`.
const res = await fetch(`http://127.0.0.1:${port}`, {
  method: 'POST',
  body: JSON.stringify({
    id: 't1',
    messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'What time is it?' }] }],
  }),
});
console.log(await res.text());
server.close();
