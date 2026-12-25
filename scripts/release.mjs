// Joylashdan oldin sozlamalar, keyin ishlayotgani tekshiriladi: node scripts/release.mjs check|health staging|production
import { unstable_readConfig } from "wrangler";
import { sleep } from "./lib.mjs";
const [cmd, env] = process.argv.slice(2);
const fail = (m) => { console.error(`XATO (${env}): ${m}`); process.exit(1); };
if (!["check", "health"].includes(cmd) || !["staging", "production"].includes(env)) fail("node scripts/release.mjs check|health staging|production");
const cfg = unstable_readConfig({ config: "wrangler.jsonc", env }), db = cfg.d1_databases[0], vars = /** @type {Record<string, string>} */ (cfg.vars);

if (cmd === "check") {
  const bad = [
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(db?.database_id) && "database_id (`wrangler d1 create` javobidagi ID)",
    (!/^\w{2,29}bot$/i.test(vars.BOT_USERNAME) || /^(PRODUCTION|STAGING)_/.test(vars.BOT_USERNAME)) && "BOT_USERNAME (@ belgisisiz)",
    !/^https:\/\/[a-z0-9.-]+\.[a-z]+$/.test(vars.APP_URL) && "APP_URL (https://..., oxirida / belgisisiz)",
    vars.ENVIRONMENT !== env && "ENVIRONMENT",
  ].filter(Boolean);
  if (bad.length) fail(`wrangler.jsonc da to'ldirilmagan yoki noto'g'ri: ${bad.join(", ")}`);
  if ("ADMIN_IDS" in vars) fail("ADMIN_IDS ochiq repoda turmasin: wrangler.jsonc dan olib, `wrangler secret put ADMIN_IDS` bilan kiriting");
  console.log(`${env}: sozlamalar joyida`);
} else {
  const url = `${process.env.APP_URL || vars.APP_URL}/api/health`;
  let last = "";
  // Yangi versiya hamma joyga bir necha soniyada tarqaladi
  for (let i = 0; i < 12; i++) {
    if (i) await sleep(5000);
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000) }).catch((e) => e);
    if (r.ok && (await r.json().catch(() => null))?.ok) { console.log(`${env}: ishlayapti`); process.exit(0); }
    last = r.status ?? r.message;
  }
  fail(`${url} javobi: ${last}. Birinchi joylashda maxfiy kalitlar hali kiritilmagan bo'lsa, bu kutilgan holat (README, 5-qadam). Aks holda: npx wrangler rollback --env ${env}`);
}
