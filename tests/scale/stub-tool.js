// Test-only tool module for simulated registries (scalability tests). Not part of the app.
import { createIoWorkspace, standardActions } from '../../src/templates/io.js';

export default {
  mount(ctx) {
    let ws;
    const std = standardActions(ctx, () => ws);
    ws = createIoWorkspace(ctx, {
      input: { title: 'Input', label: 'Input' },
      output: { title: 'Output', label: 'Output' },
      toolbar: [{ label: 'Actions', items: [std.paste(), { type: 'button', id: 'btnRun', label: 'Run', icon: 'play', variant: 'primary', onClick: () => ws.output.set(ws.input.value.toUpperCase(), null) }, std.clear()] }],
    });
  },
};
