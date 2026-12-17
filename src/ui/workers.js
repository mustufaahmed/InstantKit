// @ts-check
/**
 * Web Worker helper.
 *   const w = createWorker(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), { fallback });
 *   const result = await w.call(payload, { timeout: 5000, onProgress });
 * - The worker is created lazily (or by warm()) and reused.
 * - On timeout it is terminated (the only way to stop runaway work) and recreated next call.
 * - Progress: the worker may post {id, progress} any number of times before {id, result}.
 * - If workers cannot start at all, fallback(payload) runs on the main thread. A worker that
 *   fails later (e.g. recreated while offline) only affects that call.
 * - dispose() terminates the worker and rejects pending calls (call it on unmount).
 * Worker protocol: receives {id, payload}; replies {id, result} | {id, error: {message, ...}} | {id, progress}.
 */

export class TimeoutError extends Error {}
export class CancelledError extends Error {}

/**
 * @param {() => Worker} factory
 * @param {{ fallback?: (payload: any, onProgress?: (p: any) => void) => any }} [options]
 */
export function createWorker(factory, options = {}) {
  /** @type {Worker | null} */
  let worker = null;
  let broken = typeof Worker === 'undefined';
  let started = false;
  let seq = 0;
  /** @type {Map<number, { resolve: (v: any) => void, reject: (e: any) => void, payload: any, timer: any, onProgress?: (p: any) => void }>} */
  const pending = new Map();

  /** @param {Error} err */
  function failAll(err) {
    pending.forEach((p) => { clearTimeout(p.timer); p.reject(err); });
    pending.clear();
  }

  function spawn() {
    if (worker || broken) return worker;
    try {
      worker = factory();
    } catch (e) {
      broken = true;
      return null;
    }
    worker.onmessage = (e) => {
      started = true;
      const d = e.data || {};
      const p = pending.get(d.id);
      if (!p) return;
      if ('progress' in d && !('result' in d) && !d.error) { if (p.onProgress) p.onProgress(d.progress); return; }
      pending.delete(d.id);
      clearTimeout(p.timer);
      if (d.error) p.reject(Object.assign(new Error(d.error.message), d.error));
      else p.resolve(d.result);
    };
    worker.onerror = (e) => {
      e.preventDefault();
      const retry = [...pending.values()];
      pending.clear();
      if (worker) worker.terminate();
      worker = null;
      if (!started) broken = true;
      retry.forEach((p) => { clearTimeout(p.timer); runFallback(p.payload, p.onProgress).then(p.resolve, p.reject); });
    };
    return worker;
  }

  /** @param {any} payload @param {(p: any) => void} [onProgress] */
  function runFallback(payload, onProgress) {
    if (!options.fallback) return Promise.reject(new Error('Background processing is unavailable in this browser.'));
    const fb = options.fallback;
    return new Promise((resolve) => setTimeout(resolve, 0)).then(() => fb(payload, onProgress));
  }

  return {
    /** Create the worker now (e.g. when idle) so it works offline later. */
    warm() { spawn(); },
    /**
     * @param {any} payload
     * @param {{ timeout?: number, onProgress?: (p: any) => void, transfer?: Transferable[] }} [o]
     * @returns {Promise<any>}
     */
    call(payload, o = {}) {
      const w = spawn();
      if (!w) return runFallback(payload, o.onProgress);
      return new Promise((resolve, reject) => {
        const id = ++seq;
        const p = { resolve, reject, payload, timer: /** @type {any} */ (0), onProgress: o.onProgress };
        if (o.timeout) {
          p.timer = setTimeout(() => {
            pending.delete(id);
            if (worker) { worker.terminate(); worker = null; }
            const err = new TimeoutError('Stopped after ' + o.timeout + ' ms');
            failAll(err);
            reject(err);
          }, o.timeout);
        }
        pending.set(id, p);
        w.postMessage({ id, payload }, o.transfer || []);
      });
    },
    /** Cancel work in flight (terminates the worker). */
    cancel() {
      if (worker) { worker.terminate(); worker = null; }
      failAll(new CancelledError('Cancelled'));
    },
    /** Release the worker; call on unmount. */
    dispose() { this.cancel(); },
    get usingFallback() { return broken; },
  };
}

/**
 * Standard worker-side handler: `serveWorker(async (payload, progress) => result)`.
 * @param {(payload: any, progress: (p: any) => void) => any} handler
 */
export function serveWorker(handler) {
  self.onmessage = async (e) => {
    const { id, payload } = e.data || {};
    try {
      const result = await handler(payload, (progress) => self.postMessage({ id, progress }));
      self.postMessage({ id, result });
    } catch (err) {
      const x = /** @type {any} */ (err) || {};
      self.postMessage({ id, error: { message: String(x.message || x), name: x.name, line: x.line, col: x.col, pos: x.pos, code: x.code } });
    }
  };
}
