// @ts-check
/**
 * Permanent category architecture. Categories are configured here only; navigation,
 * the directory, filters and search are generated from this list and the registry.
 * Categories without enabled tools are never displayed.
 *
 * @typedef {Object} Category
 * @property {string} id           Immutable identifier (used in URLs: ?category=<id>).
 * @property {string} name
 * @property {string} icon         Icon name from src/ui/icons.generated.js.
 * @property {string} description
 * @property {number} order
 */

/** @type {readonly Category[]} */
export const CATEGORIES = Object.freeze([
  { id: 'developer', name: 'Developer Tools', icon: 'code-xml', description: 'Formatters, validators, testers and diff tools for code and data.', order: 10 },
  { id: 'encoders', name: 'Encoders & Converters', icon: 'arrow-right-left', description: 'Encode, decode and convert between formats.', order: 20 },
  { id: 'generators', name: 'Generators', icon: 'sparkles', description: 'Generate identifiers, hashes, schedules and codes.', order: 30 },
  { id: 'text', name: 'Text Tools', icon: 'type', description: 'Count, transform and preview text.', order: 40 },
  { id: 'image', name: 'Image & Design', icon: 'image', description: 'Compress, resize and pick colours.', order: 50 },
  { id: 'files', name: 'Files & Documents', icon: 'folder-open', description: 'Work with PDF, CSV, spreadsheets and archives locally.', order: 60 },
  { id: 'calculators', name: 'Calculators', icon: 'calculator', description: 'Everyday and business calculations.', order: 70 },
  { id: 'security', name: 'Security Tools', icon: 'shield', description: 'Passwords and encryption, computed on your device.', order: 80 },
  { id: 'utilities', name: 'General Utilities', icon: 'wrench', description: 'Timers, stopwatches and browser information.', order: 90 },
]);
