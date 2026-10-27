import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts" },
  format: ["esm"],
  platform: "node",
  target: "node20",
  clean: true,
  sourcemap: false,
  // The SDK and zod stay normal npm dependencies; only our own code is bundled.
  external: ["@modelcontextprotocol/server", "zod"],
});
