import { defineConfig } from "drizzle-kit";
import { loadRootEnv, resolveDatabaseUrl } from "./src/config/env.js";

loadRootEnv();

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  get dbCredentials() {
    return {
      url: resolveDatabaseUrl(process.env),
    };
  },
});
