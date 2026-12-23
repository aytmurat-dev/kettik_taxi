import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => ({
  plugins: [cloudflareTest({
    main: "./worker/index.ts",
    wrangler: { configPath: "./wrangler.jsonc" },
    miniflare: {
      bindings: {
        BOT_TOKEN: "123456:TEST", WEBHOOK_SECRET: "hook-secret", ADMIN_IDS: "1000", CF_ACCOUNT_ID: "acc", CF_API_TOKEN: "tok",
        MIGRATIONS: await readD1Migrations("./migrations"),
      },
    },
  })],
  test: { include: ["test/**/*.test.ts"], setupFiles: ["./test/setup.ts"], testTimeout: 15_000 },
}));
