// Parses and formats YAML off the main thread so large documents never freeze the page.
import { serveWorker } from '../../ui/workers.js';
import { run } from './core.js';

serveWorker((payload) => run(payload));
