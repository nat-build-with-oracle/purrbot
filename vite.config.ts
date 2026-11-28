import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss()],
  // emptyOutDir stays off: a page opened before a rebuild still asks for its own chunk names (e.g. the
  // Terminal view, loaded on first toggle). scripts/prune-assets.ts removes chunks after a week instead.
  build: { outDir: "../dist", emptyOutDir: false },
  server: { host: "127.0.0.1", port: 5747, proxy: { "/api": "http://127.0.0.1:4747" } },
});
