import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, vi } from "vitest";
import { clock, resetCalm, telegram } from "./helpers";

beforeEach(async () => {
  vi.restoreAllMocks();
  await reset();
  await applyD1Migrations(env.DB, (env as unknown as { MIGRATIONS: Parameters<typeof applyD1Migrations>[1] }).MIGRATIONS);
  telegram.reset();
  resetCalm();
  vi.spyOn(globalThis, "fetch").mockImplementation(telegram.fetch as typeof fetch);
  // Doim tushdan (UTC, ertangi kun): kunlik hisoblagich yarim tunda almashadi, aks holda soatni suradigan testlar kechasi yiqiladi
  clock((Math.floor(Date.now() / 86400_000) + 1.5) * 86400);
});
