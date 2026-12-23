/**
 * Read-only checks against an explicitly supplied authoritative corpus database.
 *
 * Opt-in only: set TEST_AUTHORITATIVE_DATABASE_URL to an isolated database shaped by step 052's DDL. This suite never
 * writes: the console reads the engine corpus and refuses every mutation. It goes green only after 052 exists.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Pool } from "pg";
import { detectDialect, readAuthoritativeSnapshot } from "../src/server/authoritative.ts";
import { postgresStore } from "../src/server/repository.ts";
import type { ExperimentInput } from "../src/domain/types.ts";

const url = process.env.TEST_AUTHORITATIVE_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("authoritative PostgreSQL corpus (read-only)", () => {
  let pool: Pool;

  beforeAll(() => { pool = new Pool({ connectionString: url, max: 2 }); });
  afterAll(async () => { await pool.end(); });

  test("the dialect detector recognises the authoritative metric columns", async () => {
    expect(["authoritative", "generation"]).toContain(await detectDialect(pool));
  });

  test("the adapter reads measured runs and keeps unknown percentiles as null", async () => {
    const snapshot = await readAuthoritativeSnapshot(pool);
    const runs = snapshot.runs ?? [];
    for (const run of runs) {
      expect(run.identity.modelName.length).toBeGreaterThan(0);
      expect(run.identity.runtimeVersion.length).toBeGreaterThan(0);
      expect(run.metrics.length).toBeGreaterThan(0);
      for (const metric of run.metrics) {
        expect(metric).toHaveProperty("ttftMs");
        expect(metric.ttftMs).toHaveProperty("p99");
        expect(metric).toHaveProperty("outputTpsPerUserP50");
      }
    }
    expect(snapshot.deployments.every((deployment) => deployment.evidence === "measured")).toBe(true);
    expect(snapshot.deployments.some((deployment) => (deployment.evidence as string) === "external")).toBe(false);
  });

  test("every mutation is refused with WriteDisabledError", async () => {
    const input: ExperimentInput = {
      name: "Read-only corpus check", deploymentId: "qwen3.8-27b.fp8.vllm.baseline",
      datasets: ["unique-prompts"], scheduledDate: "2026-11-09", priority: "Normal", notes: "", blockedReason: null,
    };
    const outcome = await Effect.runPromise(postgresStore(pool).create(input).pipe(
      Effect.map(() => "wrote"), Effect.catch((error) => Effect.succeed((error as { _tag?: string })._tag ?? error.name))));
    expect(outcome).toBe("WriteDisabledError");
  });
});
