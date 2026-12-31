import { defineConfig } from "vite";
export default defineConfig({
  build: { outDir: "dist-preview" },
  server: { proxy: { "/api": "http://127.0.0.1:8018" } },
});
