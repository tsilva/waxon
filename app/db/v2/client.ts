import { checkServerIdentity, TLSSocket, type ConnectionOptions } from "node:tls";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient, type PoolConfig } from "pg";
import { captureException } from "@sentry/nextjs";
import { parseIntoClientConfig } from "pg-connection-string";
import * as schema from "./schema.ts";

function reportHybridTls(client: PoolClient) {
  try {
    const stream = client.connection.stream;
    if (!(stream instanceof TLSSocket)) {
      console.info("waxon-hybrid-rollout group=none hostnameVerified=false");
      return;
    }

    const keyInfo = stream.getEphemeralKeyInfo();
    const group = keyInfo && "name" in keyInfo && typeof keyInfo.name === "string" &&
        /^[\w-]{1,48}$/.test(keyInfo.name)
      ? keyInfo.name
      : "unavailable";
    const ssl = client.ssl as boolean | ConnectionOptions;
    const options = typeof ssl === "object" ? ssl : undefined;
    const rejectsInvalidCertificates = options?.rejectUnauthorized ??
      (process.env.NODE_TLS_REJECT_UNAUTHORIZED !== "0");
    const checksHostname = options?.checkServerIdentity === undefined ||
      options.checkServerIdentity === checkServerIdentity;
    const hostnameVerified = stream.authorized && rejectsInvalidCertificates && checksHostname &&
      checkServerIdentity(client.host, stream.getPeerCertificate()) === undefined;

    console.info(`waxon-hybrid-rollout group=${group} hostnameVerified=${hostnameVerified}`);
  } catch {
    console.info("waxon-hybrid-rollout group=unavailable hostnameVerified=unavailable");
  }
}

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
  const connectionString =
    process.env.DATABASE_URL ?? process.env.DATABASE_URL_UNPOOLED;

  if (!connectionString) {
    throw new Error("DATABASE_URL or DATABASE_URL_UNPOOLED is required");
  }

  const pool = new Pool(poolConfig(connectionString));
  if (process.env.VERCEL_ENV === "production" || process.env.VERCEL_ENV === "preview") {
    pool.once("connect", reportHybridTls);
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
