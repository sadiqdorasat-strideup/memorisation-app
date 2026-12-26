import { defaultClientConditions, defineConfig } from "vite";

export default defineConfig({
  base: "./", // served from /memorisation-app/ on GitHub Pages
  resolve: {
    // Load onnxruntime's .wasm from v6/runtime/ (see scripts/fetch-models.mjs) instead of bundling it.
    conditions: ["onnxruntime-web-use-extern-wasm", ...defaultClientConditions],
  },
  optimizeDeps: { exclude: ["onnxruntime-web"] },
});
