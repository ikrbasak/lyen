import { parseArgs } from 'node:util';
import { open } from '#src/app';

const { positionals } = parseArgs({ allowPositionals: true });
const [file = '', name = ''] = positionals;

// A short lease, so that the next worker does not wait long for one that is gone.
open(file, name).app.work({ lease: 1000 });
