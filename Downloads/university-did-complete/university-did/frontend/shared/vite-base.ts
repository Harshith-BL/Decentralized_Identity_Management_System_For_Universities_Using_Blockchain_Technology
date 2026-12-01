import react from "@vitejs/plugin-react";
import autoprefixer from "autoprefixer";
import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "tailwindcss";
import type { UserConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(here, "..");

/** Common Vite settings for every portal. */
export function baseConfig(): UserConfig {
  return {
    plugins: [react()],
    envDir: frontendRoot,
    resolve: { alias: { "@did/ui": path.resolve(here, "src/index.ts") } },
    css: {
      postcss: {
        plugins: [tailwindcss({ config: path.resolve(frontendRoot, "tailwind.config.js") }), autoprefixer()],
      },
    },
    server: { fs: { allow: [frontendRoot] } },
  };
}
