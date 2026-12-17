import assert from 'node:assert/strict';

/** Deep-equal assertion with a readable message. */
export function expect(actual, expected, msg) {
  assert.deepEqual(actual, expected, msg);
}

/** Set a textarea/input value and fire 'input' like a user typing. */
export async function fill(page, selector, value) {
  await page.locator(selector).fill(value);
}

export async function click(page, selector) {
  await page.locator(selector).click();
}

/** Full text of the main output editor (or another textarea). */
export async function out(page, selector = '#outputEditor textarea') {
  return page.locator(selector).inputValue();
}

export async function status(page) {
  return (await page.locator('#status').textContent()).trim();
}

export async function statusClass(page) {
  return page.locator('#status').getAttribute('class');
}

/** Wait until the status bar text matches a regex (for async tools). */
export async function waitStatus(page, re, timeout = 10000) {
  await page.waitForFunction((src) => new RegExp(src).test(document.getElementById('status').textContent), re.source, { timeout });
  return status(page);
}
