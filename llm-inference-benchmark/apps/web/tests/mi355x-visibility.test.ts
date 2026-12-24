import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Effect } from "effect";
import { foldGpuType } from "../src/domain/catalog.ts";
import { configChips } from "../src/domain/config-chips.ts";
import { effectiveControls } from "../src/domain/run-config.ts";
import { unmatchedVariants, variantKey } from "../src/domain/variants.ts";
import { loadRunsFile, memoryStore } from "../src/server/repository.ts";
import type { BenchmarkRun } from "../src/domain/types.ts";

const runs = await loadRunsFile(join(import.meta.dir, "fixtures/sample-runs.json"));

describe("unmatched hardware evidence", () => {
  test("keeps MI355X variants discoverable without a synthetic catalog row", async () => {
    const run: BenchmarkRun = { ...runs[0]!, id: "mi355x", configurationId: null, identity: { ...runs[0]!.identity, gpuType: "AMD MI355X" } };
    const second: BenchmarkRun = { ...run, id: "mi355x-2", identity: { ...run.identity, numGpus: 2, runtimeConfig: { max_num_seqs: 128 } } };
    const snapshot = await Effect.runPromise(memoryStore([run, second]).snapshot());
    const variants = unmatchedVariants(snapshot);
    expect(foldGpuType("AMD Instinct MI355X")).toBe("MI355X");
    expect(variants).toHaveLength(2);
    expect(variants[0]!.gpuType).toBe("AMD MI355X");
    expect(variants[0]!.configurationId).toBeNull();
    expect(snapshot.deployments.filter((deployment) => deployment.evidence === "measured")).toHaveLength(0);
    expect(variantKey({ ...run, identity: { ...run.identity, gpuType: "mi355x" } })).toBe(variantKey(run));
  });
});

describe("recorded config display", () => {
  test("campaign evidence can live outside runtimeConfig", () => {
    const run = { runConfig: { enable_prefix_caching: "False" }, engineArgs: [],
      systemConfig: { campaign_recipe_sha256: "abc", kv_cache_dtype: "fp8", revision: "opaque" } };
    expect(configChips(run)).toEqual(["kv fp8"]);
    expect(effectiveControls(run).find((control) => control.key === "prefix_caching")?.value).toBeNull();
  });
  test("accepts Python booleans and suppresses sentinel noise", () => {
    expect(configChips({ runConfig: { enable_prefix_caching: "False", speculative_algorithm: "True", kv_cache_dtype: "auto", provenance: "default", marker: "kept" }, engineArgs: [] })).toEqual(["prefix cache off", "marker=kept"]);
    expect(configChips({ runConfig: { enable_prefix_caching: "False", campaign_recipe_sha256: "abc", speculative_method: "eagle", speculative_num_draft_tokens: 3, campaign_label: "r3" }, engineArgs: [] })).toEqual(["eagle ×3"]);
    const controls = effectiveControls({ runConfig: { enable_prefix_caching: "False" }, engineArgs: [] });
    const campaignControls = effectiveControls({ runConfig: { enable_prefix_caching: "False", campaign_recipe_sha256: "abc" }, engineArgs: [] });
    expect(controls.find((control) => control.key === "prefix_caching")?.value).toBe("off");
    expect(campaignControls.find((control) => control.key === "prefix_caching")?.value).toBeNull();
  });
});
