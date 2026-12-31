// A server of a Lyen app that a test starts as a child process.
import { pino } from 'pino';
import { desk, offer } from '#test/offer';

const { server } = offer(desk(), pino({ enabled: false }), { ask: true });
void server.stdio({ context: { user: 'Ada' } });
