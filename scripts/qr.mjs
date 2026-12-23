// Taksi turadigan joy va mashinalar uchun QR kod: npm run qr -- bot_username
import { mkdirSync } from "node:fs";
import QR from "qrcode";
const bot = process.argv[2]?.replace(/^@/, "");
if (!/^\w{5,32}$/.test(bot ?? "")) { console.error("Bot nomini yozing: npm run qr -- kettik_bot"); process.exit(1); }
mkdirSync("qr", { recursive: true });
const url = `https://t.me/${bot}?startapp`, opt = { errorCorrectionLevel: "Q", margin: 4 };
await QR.toFile(`qr/${bot}.svg`, url, opt); await QR.toFile(`qr/${bot}.png`, url, { ...opt, width: 1200 });
console.log(`qr/${bot}.svg va qr/${bot}.png → ${url}`);
