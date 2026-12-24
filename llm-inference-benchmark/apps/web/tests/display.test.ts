/** Presentation helpers: missing values are em dashes, never zero, and AA scores stay model-level. */
import { describe, expect, test } from "bun:test";
import { createCatalogSnapshot } from "../src/domain/catalog.js";
import {
  compactNum, configDetail, configLabel, configName, engineBuildDetail, engineVersion, gpuDivisorUnconfirmed,
  gpuTotals, gpusOf, hardwareShape, importedRunCount, measuredHereLabel, modelOf, modelQuality, num, pct,
  precisionIndex, publisherQuality, recheckNote, runtimeTag, shape, shortHardware, signedPct, signedPp,
  testedLabel, topology, workloadBudget, workloadLabel,
} from "../src/client/lib/display.js";
import { appState } from "../src/client/state.js";
import type { Deployment, Hardware, Model } from "../src/domain/types.js";

const snapshot = createCatalogSnapshot();
appState.snapshot = snapshot;
const deployment = (id: string): Deployment => {
  const found = (snapshot.configurations ?? []).find((item) => item.id === id);
  if (!found) throw new Error(`missing ${id}`);
  return structuredClone(found);
};
const qwen = deployment("qwen3.8-27b.bf16.vllm.v031.fi-bf16-kv");
const kimiNative = deployment("kimi-k3.native.sglang.baseline");
const kimiNvfp4 = deployment("kimi-k3.nvfp4.sglang.baseline");

describe("number formatting", () => {
  test("missing and non-finite values render as an em dash", () => {
    expect(num(null)).toBe("—");
    expect(num(undefined)).toBe("—");
    expect(num(Number.NaN)).toBe("—");
    expect(compactNum(null)).toBe("—");
    expect(pct(null)).toBe("—");
    expect(signedPct(null)).toBe("—");
    expect(signedPp(null)).toBe("—");
    expect(num(1234.5, 1)).toBe("1,234.5");
    expect(compactNum(1_500_000)).toBe("1.5m");
    expect(pct(0.126, 1)).toBe("12.6%");
    expect(signedPct(0.125)).toBe("+12.5%");
    expect(signedPct(-0.125)).toBe("−12.5%");
    expect(signedPct(0)).toBe("±0.0%");
    expect(signedPp(1.25)).toBe("+1.3 pp");
  });

  test("precision order is display order, unknown last", () => {
    expect(precisionIndex("BF16")).toBe(0);
    expect(precisionIndex("NVFP4")).toBe(4);
    expect(precisionIndex("Q4_K_M")).toBe(5);
  });
});

describe("configuration labels", () => {
  test("name, shape and totals follow the catalog naming convention", () => {
    const model = modelOf(qwen);
    expect(model?.id).toBe("qwen3.8-27b");
    expect(shortHardware(snapshot.hardware[0] as Hardware)).toContain("B300");
    expect(shortHardware(undefined)).toBe("Unknown");
    expect(topology(qwen)).toBe("1× B300");
    expect(gpusOf(qwen)).toBe(1);
    expect(gpuDivisorUnconfirmed(qwen)).toBe(false);
    expect(shape(qwen)).toBe("TP1");
    expect(configName(qwen)).toBe(`${model?.name} · ${qwen.exportLabel}`);
    expect(configDetail(qwen)).toBe(`vLLM · TP1 · 1× B300${qwen.knob ? ` · ${qwen.knob}` : ""}`);
    expect(configLabel(qwen)).toContain(`${model?.name} · ${qwen.exportLabel} · vLLM · TP1`);
    expect(hardwareShape(qwen)).toBe("1× B300");
    expect(gpuTotals(qwen)).toBe("1 GPU per replica · 1 GPU total (1 replica)");
    expect(gpuTotals({ ...qwen, replicas: 1 })).toBe("1 GPU per replica · 1 GPU total");
    expect(gpuTotals({ ...qwen, replicas: 4, measuredDeploymentGpus: undefined })).toBe("1 GPU per replica · 4 GPUs configured");
    expect(gpuTotals({ ...qwen, replicas: 4, measuredDeploymentGpus: 4 })).toBe("4 GPUs in the measured deployment");
  });

  test("engine release, source snapshot and unreleased build are distinguished", () => {
    expect(engineVersion(qwen)).toBe("v0.31.0");
    expect(engineBuildDetail(qwen)).toBe("vLLM v0.31.0");
    expect(engineVersion({ ...qwen, runtimeVersion: "none (unreleased)" })).toBe("unreleased build");
    expect(engineBuildDetail({ ...qwen, runtimeVersion: "none (unreleased)" })).toBe("vLLM: none (unreleased)");
    expect(engineVersion({ ...qwen, runtimeVersion: "not recorded", runtimeCommit: "abc" })).toBe("source snapshot");
    expect(engineVersion({ ...qwen, runtimeVersion: "not recorded", runtimeCommit: "not recorded" })).toBe("build not recorded");
    expect(runtimeTag(qwen)).toBe("vllm-v0.31.0");
    expect(runtimeTag({ ...qwen, runtimeVersion: "not recorded", runtimeCommit: "not recorded" })).toBe("vllm (build not recorded, no release tag)");
    expect(runtimeTag({ ...qwen, runtimeTag: "vllm-openai-v0.33.0-cu130" })).toBe("vllm-openai-v0.33.0-cu130");
    expect(recheckNote({ ...qwen, recheck: undefined } as never)).toBeNull();
    expect(recheckNote({ ...qwen, recheck: { engineRelease: "v0.33.0" } } as never)).toBe("Rechecked v0.33.0 · arguments not revalidated");
  });

  test("catalog evidence and imported runs are separate labels", () => {
    expect(testedLabel(true)).toBe("Catalog: B300 validation recorded");
    expect(testedLabel(false)).toBe("Catalog: no B300 validation record");
    expect(importedRunCount(qwen)).toBe(0);
    expect(measuredHereLabel(qwen)).toBeNull();
    const withRun = { ...snapshot, runs: [{ configurationId: qwen.configurationId }] } as typeof snapshot;
    appState.snapshot = withRun;
    expect(importedRunCount(qwen)).toBe(1);
    expect(measuredHereLabel(qwen)).toBe("Measured here · 1 run");
    appState.snapshot = snapshot;
  });

  test("workload labels include the token budget", () => {
    const workload = snapshot.workloads.find((item) => item.id === "agentic-code");
    if (!workload) throw new Error("workload missing");
    expect(workloadBudget(workload)).toContain("→");
    expect(workloadLabel("agentic-code")).toContain(workload.name);
    expect(workloadLabel("missing")).toBe("missing");
  });
});

describe("Artificial Analysis linkage", () => {
  test("a model-level index is attached only to the weights repository AA linked", () => {
    expect(publisherQuality(kimiNative)).toBeCloseTo(17.419, 3);
    expect(publisherQuality(kimiNvfp4)).toBeNull();
    expect(modelQuality("kimi-k3")).toBeCloseTo(17.419, 3);
    expect(modelQuality("missing")).toBeNull();
    expect((snapshot.models.find((item) => item.id === "kimi-k3") as Model).id).toBe("kimi-k3");
  });
});
