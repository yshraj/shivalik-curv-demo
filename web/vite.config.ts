import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

/** Build revision stamped into the bundle so every screenshot can be traced to source. */
function revision() {
  try {
    const rev = execSync('git rev-parse --short HEAD').toString().trim();
    const dirty = execSync('git status --porcelain -- src').toString().trim() ? '+dirty' : '';
    return rev + dirty;
  } catch { return 'unknown'; }
}


export default defineConfig({
  base: './',
  define: { __BUILD_REV__: JSON.stringify(revision()) },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: { index: 'index.html', walkthrough: 'walkthrough.html' },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
        },
      },
    },
  },
  server: { host: '127.0.0.1', port: 5173 },
});
