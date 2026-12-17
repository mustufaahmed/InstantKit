// @ts-check
/*
 * Background formatting so large inputs never freeze the page. The library is imported on
 * demand ({op:'load'} is sent once the page is idle, so the tool also works offline).
 * Input is only ever treated as text: nothing is executed or rendered.
 */
import { serveWorker } from '../../ui/workers.js';
import { run } from './core.js';

serveWorker((payload) => run(payload));
