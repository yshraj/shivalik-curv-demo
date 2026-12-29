import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

// BASE: set CURV_BASE=/m/ when the site is served from a sub-path. Everything reads BASE_URL.
export default defineConfig({
  base: process.env.CURV_BASE ?? "/",
  appType: "spa",
  publicDir: "public",
  // The 3D view imports ../web/src. Both apps must end up with one copy of three.
  resolve: { dedupe: ["three"], alias: { three: fileURLToPath(new URL("./node_modules/three", import.meta.url)) } },
  server: { host: "127.0.0.1", port: 5173, strictPort: true, fs: { allow: [".."] } },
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
