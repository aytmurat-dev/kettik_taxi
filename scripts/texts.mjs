// Barcha matnlarni ikki alifboda yonma-yon chiqaradi: npm run texts → docs/matnlar.md
import { writeFileSync } from "node:fs";
import { createServer } from "vite";
const v = await createServer({ configFile: false, server: { middlewareMode: true, ws: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
const { APP, BOT, ADMIN } = await v.ssrLoadModule("/shared/texts.ts"), { toCyr } = await v.ssrLoadModule("/shared/translit.ts");
const cell = (s) => s.replace(/\n/g, " ⏎ ").replace(/\|/g, "\\|");
const part = (t, o) => `\n## ${t}\n\n| Kalit | Latın | Кирилл |\n| --- | --- | --- |\n${Object.entries(o).map(([k, s]) => `| ${k} | ${cell(s)} | ${cell(toCyr(s))} |`).join("\n")}\n`;
writeFileSync("docs/matnlar.md", `# Kettik matnlari\n\nBu fayl avtomatik yaratiladi (\`npm run texts\`). Matnni o'zgartirish uchun \`shared/texts.ts\` faylini tahrirlang.\n${part("Ilova", APP)}${part("Bot", BOT)}${part("Admin", ADMIN)}`);
await v.close();
