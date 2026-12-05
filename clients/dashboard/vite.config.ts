import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // The dashboard's web app (src/Host/App.Web, port 5092): its BFF keeps the session and forwards /api and /storage,
  // and it writes /config.json. The AppHost sets WEB_UPSTREAM. Without it (the Playwright tests, which mock every call)
  // the dev server serves public/config.json itself.
  const webUpstream = env.WEB_UPSTREAM;
  const web = webUpstream ?? "http://localhost:5092";

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
      },
    },
    build: {
      // Left to its defaults, Rolldown splits the code the entry loads up front into ~70 tiny
      // chunks. Each compresses on its own, which costs ~20 KiB gzip on first load over a few
      // larger files. These groups put everything the entry statically imports (the `$initial`
      // tag) into one vendor chunk and one app chunk. Route pages stay lazy: they aren't
      // `$initial`, so automatic chunking still handles them. See #1462.
      rolldownOptions: {
        output: {
          // A language's lazy catalog chunks are named after it (assets/sl-SI-<namespace>-<hash>.js), so a
          // network rule or a test can pick out one language's catalogs (tests/i18n/lazy-catalog.spec.ts).
          chunkFileNames: (chunk) => {
            const language = chunk.facadeModuleId?.match(/[\\/]locales[\\/]([^\\/]+)[\\/][^\\/?]+\.json(?:\?.*)?$/)?.[1];
            return language ? `assets/${language}-[name]-[hash].js` : "assets/[name]-[hash].js";
          },
          codeSplitting: {
            groups: [
              { name: "vendor", test: /node_modules[\\/]/, tags: ["$initial"], priority: 2 },
              { name: "app", tags: ["$initial"], priority: 1 },
            ],
          },
        },
      },
      // The vendor chunk is ~560 KB minified (~175 KiB gzip) on purpose, see above.
      chunkSizeWarningLimit: 600,
    },
    // Scan every source file for dependencies at start, not only the entry: a lazy route that imports a
    // dependency the entry doesn't would otherwise make the dev server bundle again and reload the page. The tests
    // run the built app (playwright.config.ts), so this is for the dev server only.
    optimizeDeps: {
      entries: ["index.html", "src/**/*.{ts,tsx}", "!src/**/*.{test,spec}.{ts,tsx}"],
    },
    server: {
      port: 5174,
      strictPort: true,
      proxy: {
        // ws: true forwards the WebSocket upgrade of SignalR's hub at /api/v1/realtime/hub; without it the upgrade
        // falls into Vite's own server and the chat status stalls on "CONNECTING". The Host stays the browser's: the
        // BFF's cookie and a presigned /storage address are both for it.
        "/api": { target: web, changeOrigin: false, ws: true },
        "/bff": { target: web, changeOrigin: false },
        "/storage": { target: web, changeOrigin: false },
        ...(webUpstream ? { "/config.json": { target: web, changeOrigin: false } } : {}),
      },
    },
  };
});
