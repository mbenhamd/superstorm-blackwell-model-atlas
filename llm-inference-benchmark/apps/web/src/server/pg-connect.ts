import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { Pool, type PoolConfig } from "pg";

/**
 * PostgreSQL connection policy for the console. Local compose databases run without TLS; a remote
 * server must present a certificate chain that Node verifies against the system roots or an
 * operator-supplied CA. Connection parameters are never logged: callers only see the pool.
 */

export interface PgEnvironment {
  [key: string]: string | undefined;
  PGSSLMODE?: string;
  PGSSLROOTCERT?: string;
  PGSSLROOTCERT_CONTENT?: string;
  PGSSLCERT?: string;
  PGSSLKEY?: string;
  PGHOST?: string;
}

export type SslConfig = false | { rejectUnauthorized: boolean; ca?: string; cert?: string; key?: string };

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * A local host is the local compose database or a Unix socket; everything else is treated as
 * remote. An empty host falls back to the driver's `PGHOST`/localhost default in `connectionParts`.
 */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return LOOPBACK.has(host) || host === "" || host.startsWith("/");
}

interface ConnectionParts {
  hostname: string;
  ssl: string | null;
  sslmode: string | null;
  sslrootcert: string | null;
  sslcert: string | null;
  sslkey: string | null;
}

const decodeHost = (value: string): string => {
  try { return decodeURIComponent(value); } catch { return value; }
};

/**
 * Resolve the host the way `pg-connection-string` does: a `?host=` query parameter wins over the
 * URL host, a percent-encoded or query Unix-socket path is local, and an empty host falls back to
 * `PGHOST` (the driver then defaults to localhost).
 */
function connectionParts(connectionString: string, env: PgEnvironment): ConnectionParts {
  let hostname = "";
  let params: URLSearchParams | null = null;
  try {
    const url = new URL(connectionString);
    hostname = url.hostname ? decodeHost(url.hostname) : "";
    params = url.searchParams;
  } catch {
    // A libpq keyword DSN is not a pg URL. Never let a parsing failure
    // classify a remote host as local or bypass TLS option filtering.
    if (!connectionString.startsWith("/") || /\bssl\w*\s*=/i.test(connectionString)) {
      throw new Error("Use a PostgreSQL connection URL");
    }
    hostname = connectionString.split(/\s+/, 1)[0] ?? "";
  }
  const queryHost = params?.get("host");
  // Un `?host=` vide ne doit pas effacer l'hôte de l'URL : `pg-connection-string`
  // le traite comme absent et retombe sur l'hôte de l'URL puis `PGHOST`.
  if (queryHost !== null && queryHost !== undefined && queryHost.trim() !== "") {
    hostname = decodeHost(queryHost);
  }
  if (!hostname) hostname = env.PGHOST ?? "";
  return {
    hostname,
    ssl: params?.get("ssl") ?? null,
    sslmode: params?.get("sslmode") ?? null,
    sslrootcert: params?.get("sslrootcert") ?? null,
    sslcert: params?.get("sslcert") ?? null,
    sslkey: params?.get("sslkey") ?? null,
  };
}

function readOperatorCa(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  try { return readFileSync(path, "utf8"); }
  catch { throw new Error("Unable to read PostgreSQL TLS certificate"); }
}

/**
 * `sslmode=disable` opts out, `no-verify` is the explicit insecure escape hatch, and every other
 * remote mode verifies the chain (and therefore the server identity) with the operator CA when
 * one is configured. `PGSSLROOTCERT_CONTENT` takes precedence over a file path.
 */
export function sslConfig(connectionString: string, env: PgEnvironment = process.env): SslConfig {
  const { hostname, ssl, sslmode, sslrootcert, sslcert, sslkey } = connectionParts(connectionString, env);
  const mode = (sslmode ?? env.PGSSLMODE ?? "").trim().toLowerCase();
  const sslParam = (ssl ?? "").trim().toLowerCase();
  const explicitTls = ["true", "1"].includes(sslParam);
  const explicitNoTls = ["false", "0"].includes(sslParam);
  if (isLoopbackHost(hostname) && !mode && !explicitTls) return false;
  if (mode === "disable") return false;
  if (!mode && explicitNoTls) return false;
  if (mode === "no-verify") {
    // Le certificat client reste utile même quand la vérification serveur est
    // désactivée : le serveur peut l'exiger pour l'authentification mutuelle.
    const cert = readOperatorCa(env.PGSSLCERT ?? sslcert);
    const key = readOperatorCa(env.PGSSLKEY ?? sslkey);
    return {
      rejectUnauthorized: false,
      ...(cert ? { cert } : {}),
      ...(key ? { key } : {}),
    };
  }
  const ca = env.PGSSLROOTCERT_CONTENT ?? readOperatorCa(env.PGSSLROOTCERT ?? sslrootcert);
  const cert = readOperatorCa(env.PGSSLCERT ?? sslcert);
  const key = readOperatorCa(env.PGSSLKEY ?? sslkey);
  return {
    rejectUnauthorized: true,
    ...(ca ? { ca } : {}),
    ...(cert ? { cert } : {}),
    ...(key ? { key } : {}),
  };
}

/**
 * SSL query parameters are interpreted above and must not override the explicit `ssl` object in
 * pg. `sslnegotiation` is the exception: pg must receive it in the connection string because the
 * explicit `ssl` object has no equivalent field.
 */
const SSL_QUERY_PARAMS = ["sslmode", "sslrootcert", "sslcert", "sslkey", "ssl"] as const;

function withoutSslParams(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    for (const key of SSL_QUERY_PARAMS) url.searchParams.delete(key);
    url.hash = "";
    return url.toString();
  } catch {
    return connectionString;
  }
}

/** Pool settings shared by the server and the snapshot probe. No connection string is retained in errors. */
export function poolConfig(connectionString: string, env: PgEnvironment = process.env): PoolConfig {
  const ssl = sslConfig(connectionString, env);
  const { hostname } = connectionParts(connectionString, env);
  const config: PoolConfig = {
    // pg merges the parsed connection string over explicit config fields. Strip SSL parameters
    // so the policy's `ssl` object is the one the driver actually uses.
    connectionString: withoutSslParams(connectionString),
    max: 6,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    query_timeout: 10000,
    application_name: "bench-console",
    ssl,
  };
  if (hostname && !isIP(hostname)) config.keepAlive = true;
  return config;
}

export function createPool(connectionString: string, env: PgEnvironment = process.env): Pool {
  const pool = new Pool(poolConfig(connectionString, env));
  // pg emits pool-level errors asynchronously; log only the class, never the DSN or host.
  pool.on("error", (error: Error) => console.error("PostgreSQL pool error", error.name));
  return pool;
}
