import vueJsx from "@vitejs/plugin-vue-jsx";
import path from "node:path";
import { defineConfig } from "vite";
import { completeAppPwa } from "./build/pwa.ts";

export default defineConfig({
  plugins: [vueJsx(), completeAppPwa()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
});
