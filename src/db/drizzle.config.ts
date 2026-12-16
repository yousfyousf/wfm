import { defineConfig } from "drizzle-kit";
import * as dotenv from "dotenv";

dotenv.config();

// Prefer a single DATABASE_URL (Neon/Supabase free tier); fall back to the
// SQL_* variables (Cloud SQL) used before.
const databaseUrl = (process.env.DATABASE_URL || "").trim();

function resolveDbCredentials() {
  if (databaseUrl) {
    // drizzle-kit accepts a connection string directly; sslmode in the URL
    // (Neon/Supabase hand out ?sslmode=require) is honoured by pg.
    return { url: databaseUrl };
  }
  const sqlHost = process.env.SQL_HOST;
  const sqlDbName = process.env.SQL_DB_NAME;
  const user = process.env.SQL_ADMIN_USER;
  const password = process.env.SQL_ADMIN_PASSWORD;

  if (!sqlHost) {
    throw new Error("DATABASE_URL or SQL_HOST must be set in environment variables.");
  }
  if (!sqlDbName) {
    throw new Error("SQL_DB_NAME must be set in environment variables.");
  }
  if (!user) {
    throw new Error("SQL_ADMIN_USER must be set in environment variables.");
  }
  if (!password) {
    throw new Error("SQL_ADMIN_PASSWORD must be set in environment variables.");
  }
  return {
    host: sqlHost,
    port: Number.parseInt(process.env.SQL_PORT || "5432", 10) || 5432,
    user,
    password,
    database: sqlDbName,
    ssl: /^(1|true|yes)$/i.test((process.env.SQL_SSL || "").trim()),
  };
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  schemaFilter: ["public"],
  dbCredentials: resolveDbCredentials(),
  verbose: true,
});
