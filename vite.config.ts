import { appendFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

/** Bir yillik kesh faqat shu build'dagi fayllarga. `/assets/*` qoidasi yo'q faylning 404 javobini ham bir yil saqlatardi */
const cacheBuilt: Plugin = {
  name: "cache-built",
  writeBundle(o, files) {
    const rules = Object.keys(files).filter((f) => f.startsWith("assets/")).map((f) => `/${f}\n  Cache-Control: public, max-age=31536000, immutable\n`);
    appendFileSync(`${o.dir}/_headers`, rules.join(""));
  },
};

export default defineConfig({
  root: "app",
  plugins: [tailwindcss(), cacheBuilt],
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  build: { outDir: "../dist", emptyOutDir: true, target: "es2020", modulePreload: { polyfill: false }, manifest: true },
});
