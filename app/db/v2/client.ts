import { checkServerIdentity, TLSSocket, type ConnectionOptions } from "node:tls";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import { captureException } from "@sentry/nextjs";
import * as schema from "./schema.ts";

function reportProductionDatabaseTls(client: PoolClient) {
  try {
    const stream = client.connection.stream;
    if (!(stream instanceof TLSSocket)) {
      console.info("waxon-db-tls-check group=none hostnameVerified=false");
      return;
    }

    const keyInfo = stream.getEphemeralKeyInfo();
    const group = keyInfo && "name" in keyInfo && typeof keyInfo.name === "string" &&
        /^[\w-]{1,48}$/.test(keyInfo.name)
      ? keyInfo.name
      : "unavailable";
    // pg types this as boolean but also accepts resolved Node TLS options.
    const ssl = client.ssl as boolean | ConnectionOptions;
    const tlsOptions = typeof ssl === "object" ? ssl : undefined;
    const rejectsInvalidCertificates = tlsOptions?.rejectUnauthorized ??
      (process.env.NODE_TLS_REJECT_UNAUTHORIZED !== "0");
    const checksHostname = tlsOptions?.checkServerIdentity === undefined ||
      tlsOptions.checkServerIdentity === checkServerIdentity;
    const hostnameVerified = stream.authorized && rejectsInvalidCertificates && checksHostname &&
      checkServerIdentity(client.host, stream.getPeerCertificate()) === undefined;

    console.info(`waxon-db-tls-check group=${group} hostnameVerified=${hostnameVerified}`);
  } catch {
    console.info("waxon-db-tls-check group=unavailable hostnameVerified=unavailable");
  }
}

function createV2Client() {
  const connectionString =
    process.env.DATABASE_URL ?? process.env.DATABASE_URL_UNPOOLED;

  if (!connectionString) {
    throw new Error("DATABASE_URL or DATABASE_URL_UNPOOLED is required");
  }

  const pool = new Pool({ connectionString });
  if (process.env.VERCEL_ENV === "production") {
    pool.once("connect", reportProductionDatabaseTls);
  }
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
