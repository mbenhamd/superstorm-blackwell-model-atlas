/** Board persistence semantics: create, optimistic versioning, legal transitions and relational projection. */
import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { createCatalogSnapshot } from "../src/domain/catalog.js";
import { boardRow, memoryStore, NotFoundError } from "../src/server/repository.js";
import { ConflictError, migrateExperiment, ValidationError } from "../src/domain/validation.js";
import type { ExperimentInput } from "../src/domain/types.js";

const snapshot = createCatalogSnapshot();
const deploymentId = "qwen3.8-27b.bf16.vllm.v031.fi-bf16-kv";
const input = (overrides: Partial<ExperimentInput> = {}): ExperimentInput => ({
  name: "Qwen 3.8 27B baseline",
  deploymentId,
  datasets: ["unique-prompts"],
  priority: "Normal",
  scheduledDate: "2026-11-20",
  notes: "",
  blockedReason: null,
  ...overrides,
});
const run = <A>(effect: Effect.Effect<A, Error>) => Effect.runPromise(effect);

describe("memory store", () => {
  test("create records a Backlog card with a version and a UUID", async () => {
    const store = memoryStore();
    const created = await run(store.create(input()));
    expect(created.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(created.status).toBe("Backlog");
    expect(created.version).toBe(1);
    expect(created.owner).toBe("AI Engineering");
    expect(created.datasets).toEqual(["unique-prompts"]);
    expect(created.scheduledDate).toBe("2026-11-20");
    expect((await run(store.snapshot())).experiments).toHaveLength(1);
  });

  test("a versioned move increments the version and an old version conflicts", async () => {
    const store = memoryStore();
    const created = await run(store.create(input()));
    const moved = await run(store.move(created.id, "Scheduled", created.version));
    expect(moved.status).toBe("Scheduled");
    expect(moved.version).toBe(2);
    await expect(run(store.move(created.id, "Running", 1))).rejects.toBeInstanceOf(ConflictError);
    const running = await run(store.move(created.id, "Running", 2));
    expect(running.version).toBe(3);
  });

  test("an illegal transition is refused and an unknown id is not found", async () => {
    const store = memoryStore();
    const created = await run(store.create(input()));
    await expect(run(store.move(created.id, "Complete", created.version))).rejects.toBeInstanceOf(ValidationError);
    await expect(run(store.move("00000000-0000-0000-0000-000000000000", "Scheduled", 1))).rejects.toBeInstanceOf(NotFoundError);
  });

  test("create validates the deployment against the catalog", async () => {
    const store = memoryStore();
    await expect(run(store.create(input({ deploymentId: "missing@unique-prompts" })))).rejects.toBeInstanceOf(ValidationError);
    await expect(run(store.create(input({ name: "x" })))).rejects.toBeInstanceOf(ValidationError);
    await expect(run(store.create(input({ datasets: [] })))).rejects.toBeInstanceOf(ValidationError);
  });

  test("create still offers reference configurations when other deployments are measured", async () => {
    const measured = snapshot.configurations![0]!;
    const store = memoryStore([], { ...snapshot, deployments: [measured] });
    const created = await run(store.create(input()));
    expect(created.deploymentId).toBe(deploymentId);
  });

  test("a legacy config@dataset card migrates to its configuration", () => {
    const migrated = migrateExperiment({
      id: "12345678-1234-1234-1234-123456789abc", name: "Legacy card", deploymentId: `${deploymentId}@single-turn-8k`,
      datasets: ["unique-prompts"], status: "backlog", version: 1,
    }, snapshot);
    expect(migrated?.deploymentId).toBe(deploymentId);
    expect(migrated?.datasets).toEqual(["unique-prompts"]);
  });
});

describe("relational projection", () => {
  test("boardRow derives a readable slug, configuration, datasets and GPU footprint", async () => {
    const store = memoryStore();
    const created = await run(store.create(input({ name: "Qwen 3.8 — baseline / TP1" })));
    const row = boardRow(created, snapshot);
    expect(row.slug.startsWith("qwen-3-8-baseline-tp1-")).toBe(true);
    expect(row.slug.endsWith(created.id.replaceAll("-", "").slice(0, 8))).toBe(true);
    expect(row.configurationId).toBe(deploymentId);
    expect(row.datasets).toEqual(["unique-prompts"]);
    expect(row.scheduledStartAt).toBe("2026-11-20T00:00:00Z");
    expect(row.gpuFootprint).toBe(1);
    expect(boardRow(created, { ...snapshot, deployments: [] }).gpuFootprint).toBe(1);
    expect(row.blocked).toBe(false);
    expect(row.blockedReason).toBeNull();
  });

  test("a blocked card carries its reason", async () => {
    const store = memoryStore();
    const created = await run(store.create(input({ blockedReason: "Waiting for GPU" })));
    const row = boardRow(created, snapshot);
    expect(row.blocked).toBe(true);
    expect(row.blockedReason).toBe("Waiting for GPU");
  });

  test("an unknown deployment keeps the id prefix and leaves the footprint unknown", () => {
    const row = boardRow({
      ...input(), id: "12345678-1234-1234-1234-123456789abc", status: "Backlog", owner: "AI Engineering",
      version: 1, createdAt: "2026-11-01T00:00:00Z",
    }, { ...snapshot, configurations: [], deployments: [] });
    expect(row.configurationId).toBe(deploymentId.split("@")[0]!);
    expect(row.gpuFootprint).toBeNull();
  });
});
