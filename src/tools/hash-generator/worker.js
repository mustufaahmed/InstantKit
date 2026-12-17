// Hashes large text or files off the main thread (same work as the original hash worker).
// payload: { text } | { blob }; progress 0..1 is reported for files.
import { serveWorker } from '../../ui/workers.js';
import { hashPayload } from './core.js';

serveWorker((payload, progress) => hashPayload(payload, progress));
