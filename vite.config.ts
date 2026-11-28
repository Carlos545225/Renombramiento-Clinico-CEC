import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { cecWindowsFsBridge } from "./bridge/cecWindowsFsBridge";

const pkgJson = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf-8")
) as { version?: string };

// Configuración de Vite para Tauri 2 y desarrollo local
export default defineConfig({
  base: "./",
  define: {
    __APP_VERSION__: JSON.stringify(pkgJson.version || "1.0.0"),
  },
  plugins: [react(), cecWindowsFsBridge()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: ["es2021", "chrome105", "safari13"],
    minify: !process.env.TAURI_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_DEBUG,
  },
});
