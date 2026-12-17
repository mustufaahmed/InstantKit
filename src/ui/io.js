// @ts-check
/**
 * Clipboard, download and file helpers. Nothing here sends data anywhere: downloads are
 * Blob object URLs (revoked right after use) and files are read with FileReader/Blob APIs.
 */

/**
 * Copy text. Uses the async Clipboard API when available (secure contexts) and falls back
 * to execCommand('copy') on plain http.
 * @param {string} text
 * @returns {Promise<boolean>}
 */
export async function copyText(text) {
  if (!text) return false;
  try {
    if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('no clipboard api');
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const active = /** @type {HTMLElement | null} */ (document.activeElement);
    const tmp = document.createElement('textarea');
    tmp.value = text;
    tmp.setAttribute('readonly', '');
    tmp.style.position = 'fixed';
    tmp.style.top = '0';
    tmp.style.opacity = '0';
    document.body.appendChild(tmp);
    tmp.select();
    let ok;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    tmp.remove();
    if (active) active.focus({ preventScroll: true });
    return ok;
  }
}

/** Read clipboard text; throws if blocked. */
export async function readClipboard() {
  if (!navigator.clipboard || !navigator.clipboard.readText) throw new Error('Clipboard access is not available');
  return navigator.clipboard.readText();
}

/**
 * Save data locally as a file.
 * @param {string | Blob | ArrayBuffer | Uint8Array} data
 * @param {string} filename
 * @param {string} [mime]
 */
export function downloadFile(data, filename, mime = 'text/plain') {
  const blob = data instanceof Blob ? data : new Blob([/** @type {BlobPart} */ (data)], { type: mime + (typeof data === 'string' ? ';charset=utf-8' : '') });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.dataset.native = '';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** @param {Blob} file @returns {Promise<string>} */
export function readFileText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read file ' + (/** @type {File} */ (file).name || '')));
    reader.readAsText(file);
  });
}

/**
 * Open the native file picker.
 * @param {{ accept?: string, multiple?: boolean }} [opts]
 * @returns {Promise<File[]>}
 */
export function pickFiles(opts = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (opts.accept) input.accept = opts.accept;
    input.multiple = !!opts.multiple;
    input.style.display = 'none';
    input.addEventListener('change', () => { resolve([...(input.files || [])]); input.remove(); }, { once: true });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); }, { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * Make an element accept dropped files.
 * @param {HTMLElement} el
 * @param {(files: File[]) => void} onFiles
 * @param {AbortSignal} [signal]
 */
export function onFileDrop(el, onFiles, signal) {
  const o = { signal };
  el.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); el.classList.add('dragover'); } }, o);
  el.addEventListener('dragleave', () => el.classList.remove('dragover'), o);
  el.addEventListener('drop', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    el.classList.remove('dragover');
    onFiles([...e.dataTransfer.files]);
  }, o);
}
