// Test-only entry: starts the real app shell with a simulated registry of N tools.
import { startApp } from '../../src/app/app.js';
import { createRegistry } from '../../src/registry/index.js';
import { CATEGORIES } from '../../src/config/categories.js';
import { simulateTools } from './simulate.mjs';

const n = Number(sessionStorage.getItem('simCount') || 1000);
const t0 = performance.now();
const registry = createRegistry(simulateTools(n), CATEGORIES);
startApp({ registry });
performance.measure('app-start', { start: t0, end: performance.now() });
