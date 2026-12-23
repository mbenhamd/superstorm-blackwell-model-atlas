/** Matched engine pairs, version ordering and empty measured views. */
import { describe, expect, test } from "bun:test";
import { createCatalogSnapshot } from "../src/domain/catalog.js";
import {
  bestMeasured, enginePairKey, enginePairs, compareVersions, everyMeasuredVersion, runCountOn, scopeBases, versionKey,
} from "../src/client/components/app/engine-data.js";
import { DEFAULT_SLO } from "../src/domain/metrics.js";

const snapshot = createCatalogSnapshot();
const catalog = snapshot.configurations ?? [];

describe("engine pairs", () => {
  test("a pair shares export, GPU count and parallel shape, and differs only by engine", () => {
    const pairs = enginePairs(catalog);
    expect(pairs.length).toBeGreaterThan(0);
    for (const pair of pairs) {
      expect(pair.vllm.runtime).toBe("vLLM");
      expect(pair.sglang.runtime).toBe("SGLang");
      expect(pair.sglang.artifactId).toBe(pair.vllm.artifactId);
      expect(pair.sglang.gpus).toBe(pair.vllm.gpus);
      expect(pair.sglang.tensorParallel).toBe(pair.vllm.tensorParallel);
      expect(pair.sglang.dataParallel).toBe(pair.vllm.dataParallel);
      expect(pair.vllm.knob).toBeNull();
      expect(pair.sglang.knob).toBeNull();
    }
    expect(new Set(pairs.map((pair) => pair.key)).size).toBe(pairs.length);
  });

  test("separates the same export and parallel shape on different accelerators", () => {
    const { vllm, sglang } = enginePairs(catalog)[0]!;
    const onAmd = (d: typeof vllm) => ({ ...d, id: d.id + ".amd", configurationId: d.id + ".amd", hardwareId: "mi355x" });
    expect(enginePairs([vllm, onAmd(sglang)])).toHaveLength(0);
    const pairs = enginePairs([vllm, onAmd(sglang), onAmd(vllm), sglang]);
    expect(pairs).toHaveLength(2);
    expect(new Set(pairs.map((pair) => pair.key)).size).toBe(2);
    expect(pairs.every((pair) => pair.vllm.hardwareId === pair.sglang.hardwareId)).toBe(true);
  });

  test("links a measured sibling to its own baseline and leaves ambiguous tuned setups unlinked", () => {
    const { vllm, sglang } = enginePairs(catalog)[0]!;
    const second = { ...vllm, id: vllm.id + ".other", configurationId: vllm.id + ".other" };
    const catalogWithTwoBaselines = [vllm, second, sglang];
    const sibling = { ...second, id: second.id + "@chatbot-multiturn" };
    const chosen = enginePairs(catalogWithTwoBaselines).find((p) => p.vllm.id === second.id)!;
    expect(enginePairKey(sibling, catalogWithTwoBaselines)).toBe(chosen.key);
    const tuned = { ...vllm, configurationId: "tuned" };
    expect(enginePairKey(tuned, catalogWithTwoBaselines)).toBeNull();
    expect(enginePairKey(tuned, [vllm, sglang])).toBe(enginePairs([vllm, sglang])[0]!.key);
  });

  test("scopeBases returns catalog configurations of one engine only", () => {
    const scope = { modelId: "qwen3.8-27b", gpus: 1, hardwareId: snapshot.hardware[0]!.id };
    const bases = scopeBases(catalog, scope);
    expect(bases.length).toBeGreaterThan(0);
    expect(bases.every((item) => item.modelId === scope.modelId && item.gpus === scope.gpus && item.hardwareId === scope.hardwareId)).toBe(true);
    expect(scopeBases(catalog, { ...scope, gpus: 8 })).toEqual([]);
  });
});

describe("release ordering", () => {
  test("release numbers are parsed from engine, distribution and flavor", () => {
    expect(versionKey("vllm-v0.33.0")).toEqual([0, 33, 0, Number.MAX_SAFE_INTEGER]);
    expect(versionKey("vllm-openai-v0.8.1")).toEqual([0, 8, 1, Number.MAX_SAFE_INTEGER]);
    expect(versionKey("sglang-v0.5.23")).toEqual([0, 5, 23, Number.MAX_SAFE_INTEGER]);
    expect(versionKey("vllm-v0.33.0rc1")).toEqual([0, 33, 0, 1]);
    expect(versionKey("not recorded")).toBeNull();
    expect(versionKey("vllm-nightly")).toBeNull();
  });

  test("a release candidate sorts before its release; comparison pads missing parts", () => {
    expect(compareVersions(versionKey("vllm-v0.33.0rc1")!, versionKey("vllm-v0.33.0")!)).toBeLessThan(0);
    expect(compareVersions([1, 2], [1, 2, 0])).toBe(0);
    expect(compareVersions([1, 2], [1, 3])).toBeLessThan(0);
    expect(compareVersions([2], [1, 9, 9])).toBeGreaterThan(0);
  });
});

describe("empty measured views", () => {
  test("no imported run means no best row, no count and no version rows", () => {
    const bare = { deployments: [], runs: [] };
    expect(bestMeasured(bare, catalog[0]!.configurationId!, "unique-prompts", DEFAULT_SLO)).toBeNull();
    expect(runCountOn(bare, catalog[0]!.configurationId!, "unique-prompts")).toBe(0);
    expect(everyMeasuredVersion(bare, { modelId: catalog[0]!.modelId, gpus: catalog[0]!.gpus, hardwareId: catalog[0]!.hardwareId }, "unique-prompts", DEFAULT_SLO)).toEqual([]);
    expect(snapshot.runs).toEqual([]);
  });
});

test("a legacy dataset selects its run even before any measured deployment is projected", async () => {
  const { runsFromFile } = await import("../src/server/runs.js");
  const fixture = await Bun.file(new URL("./fixtures/sample-runs.json", import.meta.url)).json();
  const runs = runsFromFile(fixture, snapshot);
  const run = runs.find((r) => r.configurationId && r.identity.dataset === "single-turn-8k")!;
  expect(run).toBeDefined();
  const view = { ...snapshot, deployments: [], runs: [run] };
  expect(runCountOn(view, run.configurationId!, "unique-prompts")).toBe(1);
  expect(bestMeasured(view, run.configurationId!, "unique-prompts", DEFAULT_SLO)?.runId).toBe(run.id);
  expect(bestMeasured(view, run.configurationId!, "chatbot-multiturn", DEFAULT_SLO)).toBeNull();
});
