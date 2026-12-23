// Mini app kodi (JS + CSS, siqilgan) 60 KB dan oshmasin. Admin bo'limi alohida yuklanadi va hisobga kirmaydi.
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const LIMIT = 60 * 1024, m = JSON.parse(readFileSync("dist/.vite/manifest.json", "utf8"));
const files = new Set(), walk = (k) => { const e = m[k]; if (files.has(e.file)) return; files.add(e.file); e.css?.forEach((c) => files.add(c)); e.imports?.forEach(walk); };
walk("index.html");
let sum = 0;
for (const f of files) { const n = gzipSync(readFileSync(`dist/${f}`)).length; sum += n; console.log(`${(n / 1024).toFixed(1).padStart(6)} KB  ${f}`); }
console.log(`${(sum / 1024).toFixed(1).padStart(6)} KB  jami (chegara 60 KB)`);
if (sum > LIMIT) { console.error("Chegaradan oshdi"); process.exit(1); }
