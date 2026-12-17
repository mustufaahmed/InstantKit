// Diff worker: runs the diff core off the main thread so large comparisons keep the page responsive.
// payload: { op: 'compare' | 'patch', a, b, opts?, nameA?, nameB?, context? }
import * as Diff from '../../../vendor/diff.js';
import { serveWorker } from '../../ui/workers.js';
import { handle } from './core.js';

serveWorker((payload) => handle(payload, Diff));
