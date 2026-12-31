// A server that a test starts as a child process. Its argument chooses the protocol.
import { StdioServerTransport, serveStdio } from '@modelcontextprotocol/server/stdio';
import { build, shop } from '#test/shop';

const state = shop();
if (process.argv[2] === 'older') {
  void build(state).connect(new StdioServerTransport());
} else {
  serveStdio(() => build(state));
}
