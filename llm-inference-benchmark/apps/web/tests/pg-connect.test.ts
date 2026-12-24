import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isLoopbackHost, poolConfig, sslConfig } from "../src/server/pg-connect.js";

describe("PostgreSQL connection policy", () => {
  test("a local host or Unix socket runs without TLS, a remote host verifies the chain", () => {
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("::1")).toBe(true);
    expect(isLoopbackHost("/var/run/postgresql")).toBe(true);
    expect(isLoopbackHost("")).toBe(true);
    expect(isLoopbackHost("db.example")).toBe(false);
    expect(sslConfig("postgresql://localhost/app", {})).toBe(false);
    expect(sslConfig("postgresql:///app", {})).toBe(false);
    expect(sslConfig("postgresql://%2Fvar%2Frun%2Fpostgresql/app", {})).toBe(false);
    expect(sslConfig("postgresql://db.example/app", {})).toEqual({ rejectUnauthorized: true });
  });

  test("the query host wins over the URL host and PGHOST fills an empty host", () => {
    expect(sslConfig("postgresql://db.example/app?host=localhost", {})).toBe(false);
    expect(sslConfig("postgresql://localhost/app?host=db.example", {})).toEqual({ rejectUnauthorized: true });
    expect(sslConfig("postgresql:///app", { PGHOST: "db.example" })).toEqual({ rejectUnauthorized: true });
    expect(sslConfig("postgresql:///app", { PGHOST: "/var/run/postgresql" })).toBe(false);
  });

  test("an empty query host does not erase the URL host or PGHOST", () => {
    expect(sslConfig("postgresql://db.example/app?host=", {})).toEqual({ rejectUnauthorized: true });
    expect(sslConfig("postgresql:///app?host=", { PGHOST: "db.example" })).toEqual({ rejectUnauthorized: true });
    expect(sslConfig("postgresql:///app?host=", { PGHOST: "/var/run/postgresql" })).toBe(false);
  });

  test("no-verify still supplies an operator client certificate", () => {
    const directory = mkdtempSync(join(tmpdir(), "bench-pg-connect-"));
    const cert = join(directory, "client.crt");
    const key = join(directory, "client.key");
    writeFileSync(cert, "client-cert");
    writeFileSync(key, "client-key");
    expect(sslConfig("postgresql://db.example/app?sslmode=no-verify", { PGSSLCERT: cert, PGSSLKEY: key }))
      .toEqual({ rejectUnauthorized: false, cert: "client-cert", key: "client-key" });
  });

  test("an explicit sslmode is preserved, including no-verify and disable", () => {
    expect(sslConfig("postgresql://db.example/app?sslmode=disable", {})).toBe(false);
    expect(sslConfig("postgresql://localhost/app?sslmode=require", {})).toEqual({ rejectUnauthorized: true });
    expect(sslConfig("postgresql://db.example/app?sslmode=no-verify", {})).toEqual({ rejectUnauthorized: false });
  });

  test("an explicit ssl=true opts a loopback host into verified TLS", () => {
    expect(sslConfig("postgresql://localhost/app?ssl=true", {})).toEqual({ rejectUnauthorized: true });
    expect(sslConfig("postgresql://localhost/app?ssl=1", {})).toEqual({ rejectUnauthorized: true });
    expect(sslConfig("postgresql://localhost/app?ssl=false", {})).toBe(false);
    expect(sslConfig("postgresql://db.example/app?ssl=0", {})).toBe(false);
    expect(sslConfig("postgresql://localhost/app?ssl=true&sslmode=disable", {})).toBe(false);
  });

  test("an ssl=false query cannot override an operator verify mode", () => {
    expect(sslConfig("postgresql://db.example/app?ssl=false", { PGSSLMODE: "verify-full" }))
      .toEqual({ rejectUnauthorized: true });
  });

  test("pool config strips SSL query parameters so the explicit ssl object wins", () => {
    const config = poolConfig("postgresql://db.example/app?sslmode=require&sslrootcert=/tmp/ca.pem&application_name=console", {
      PGSSLROOTCERT_CONTENT: "operator-ca",
    });
    expect(config.ssl).toEqual({ rejectUnauthorized: true, ca: "operator-ca" });
    const parsed = new URL(config.connectionString!);
    expect(parsed.searchParams.has("sslmode")).toBe(false);
    expect(parsed.searchParams.has("sslrootcert")).toBe(false);
    expect(parsed.searchParams.get("application_name")).toBe("console");
  });

  test("pool config preserves sslnegotiation for pg", () => {
    const config = poolConfig("postgresql://db.example/app?sslmode=require&sslnegotiation=direct", {});
    const parsed = new URL(config.connectionString!);
    expect(parsed.searchParams.get("sslnegotiation")).toBe("direct");
  });

  test("a keyword DSN cannot silently bypass URL TLS filtering", () => {
    expect(() => poolConfig("host=db.example dbname=app sslmode=require", {})).toThrow("Use a PostgreSQL connection URL");
  });
  test("pool config removes URL fragments", () => {
    const config = poolConfig("postgresql://db.example/app#console-fragment", {});
    expect(new URL(config.connectionString!).hash).toBe("");
  });

  test("pool config keeps a local connection without TLS", () => {
    const config = poolConfig("postgresql://localhost/app?sslmode=disable", {});
    expect(config.ssl).toBe(false);
    expect(config.connectionString).toBe("postgresql://localhost/app");
  });
});
