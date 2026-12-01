import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  // Tests run without React/CSS: map the shared library to its non-visual part.
  resolve: { alias: { "@did/ui": path.resolve(__dirname, "shared/src/lib.ts") } },
  test: { setupFiles: ["wallet/test/setup.ts"], environment: "node", include: ["wallet/test/**/*.test.ts", "verifier/test/**/*.test.ts"], testTimeout: 30000 },
});
