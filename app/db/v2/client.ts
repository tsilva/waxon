import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import { captureException } from "@sentry/nextjs";
import { createVaultPool, validateDatabaseSession } from "../vault-pool.mjs";
import { parseIntoClientConfig } from "pg-connection-string";
import * as schema from "./schema.ts";

function poolConfig(connectionString: string): PoolConfig {
  const target = process.env.VERCEL_ENV;
  if (target !== "production" && target !== "preview") return { connectionString };

  // Passing a connectionString alongside SSL options lets pg replace the SSL object.
  const config = parseIntoClientConfig(connectionString);
  if (!config.ssl) return { connectionString };

  return {
    ...config,
    ssl: {
      ...(config.ssl === true ? {} : config.ssl),
      ecdhCurve: "X25519MLKEM768:X25519",
    },
  };
}

function createV2Client() {
  if (process.env.WAXON_DATABASE_TRANSPORT !== undefined) {
    const pool = createVaultPool(validateDatabaseSession());
    return { pool, db: drizzle(pool, { schema }) };
  }
  const connectionString =
    process.env.DATABASE_URL ?? process.env.DATABASE_URL_UNPOOLED;

  if (!connectionString) {
    throw new Error("DATABASE_URL or DATABASE_URL_UNPOOLED is required");
  }

  const pool = new Pool(poolConfig(connectionString));
  // pg replaces disconnected idle clients; report the error without terminating the process.
  pool.on("error", (error: Error) => {
    captureException(error, { tags: { component: "database-pool" } });
  });

  return {
    pool,
    db: drizzle(pool, { schema }),
  };
}

type V2Client = ReturnType<typeof createV2Client>;
const globalForV2 = globalThis as typeof globalThis & {
  waxonV2PgDb?: V2Client;
};

export function getV2Client(): V2Client {
  if (!globalForV2.waxonV2PgDb) {
    globalForV2.waxonV2PgDb = createV2Client();
  }

  return globalForV2.waxonV2PgDb;
}

export function getV2Db() {
  return getV2Client().db;
}
