import type { Pool } from "pg";
export const DATABASE_MARKER: "waxon_database_public_placeholder";
export function validateDatabaseSession(env?: Record<string, string | undefined>): string;
/** Implements the Promise-based Pool methods consumed by Drizzle. */
export function createVaultPool(base: string, validate?: () => unknown): Pool;
