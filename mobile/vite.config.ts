import { defineConfig } from "vite";

// BASE: set CURV_BASE=/m/ when the site is served from a sub-path. Everything reads BASE_URL.
export default defineConfig({
  base: process.env.CURV_BASE ?? "/",
  appType: "spa",
  publicDir: "public",
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  build: {
    target: "es2020",
    outDir: "dist",
    assetsInlineLimit: 0,
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three")) return "three";
          if (id.includes("@fontsource-variable/inter")) return "font";
          return undefined;
        },
      },
    },
  },
});
