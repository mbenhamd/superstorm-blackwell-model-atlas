/**
 * Compiled snapshot probe: the only process that reads the authoritative
 * PostgreSQL store for the console. The Python snapshot service runs this
 * file (or the compiled `bin/snapshot-probe`) and serves its stdout bytes
 * unchanged at /api/snapshot.
 *
 *   bun scripts/snapshot-probe.ts
 *
 * The document is `{ snapshot, mode }`, matching the client's loadSnapshot
 * contract. `matchedRuns` and `unmatchedRuns` are top-level counts for the
 * service summary; they are not part of the snapshot and do not alter the runs
 * array. Connection parameters are never printed. The connect budget is 5 s and
 * each query has an 18 s statement budget; failures exit non-zero with a short
 * message.
 */
import { Pool, type PoolClient } from "pg";
import { poolConfig } from "../src/server/pg-connect.js";
import { readAuthoritativeSnapshot, UnsupportedMetricsSchema } from "../src/server/authoritative.js";

const connectionString = process.env.POSTGRES_DSN ?? process.env.DATABASE_URL;
if (!connectionString) {
  console.error("snapshot-probe: POSTGRES_DSN is required");
  process.exit(2);
}

const pool = new Pool({ ...poolConfig(connectionString), connectionTimeoutMillis: 5000, query_timeout: 18000 });
let client: PoolClient | null = null;
try {
  client = await pool.connect();
  await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const schema = process.env.BENCH_SNAPSHOT_SCHEMA ?? process.env.POSTGRES_SCHEMA;
  if (schema) {
    await client.query("SELECT pg_catalog.set_config('search_path', pg_catalog.quote_ident($1), true)", [schema]);
    const selected = await client.query("SELECT current_schema() AS name");
    if (selected.rows[0]?.name !== schema) throw new Error("Requested schema is unavailable");
  }
  const snapshot = await readAuthoritativeSnapshot(client);
  await client.query("COMMIT");
  const document = {
    snapshot,
    mode: "postgres" as const,
    matchedRuns: (snapshot.runs ?? []).filter((run) => run.configurationId !== null).length,
    unmatchedRuns: (snapshot.runs ?? []).filter((run) => run.configurationId === null).length,
  };
  process.stdout.write(JSON.stringify(document));
} catch (error) {
  if (client !== null) await client.query("ROLLBACK").catch(() => undefined);
  // Never echo the DSN or driver details that can contain connection targets.
  const message = error instanceof UnsupportedMetricsSchema ? error.message : error instanceof Error ? error.name : "probe failed";
  console.error(`snapshot-probe: ${message}`);
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end().catch(() => undefined);
}
