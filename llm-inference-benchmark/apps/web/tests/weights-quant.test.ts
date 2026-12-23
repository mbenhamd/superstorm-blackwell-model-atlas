/** Weights repositories, quantization labels and the AA weights-URL link. */
import { describe, expect, test } from "bun:test";
import { createCatalogSnapshot } from "../src/domain/catalog.js";
import { aaHeadline, artifact, artifactsOf, atlasModel, paramsLabel, shortSha, unavailableExportsOf } from "../src/client/lib/atlas.js";
import { PRECISION_ORDER, precisionIndex, publisherQuality } from "../src/client/lib/display.js";
import type { Deployment } from "../src/domain/types.js";

const snapshot = createCatalogSnapshot();
const catalog = snapshot.configurations ?? [];
const deployment = (id: string): Deployment => {
  const found = catalog.find((item) => item.id === id);
  if (!found) throw new Error(`missing ${id}`);
  return structuredClone(found);
};

describe("artifact identity", () => {
  test("every configuration artifact resolves to a pinned Hugging Face revision", () => {
    expect(catalog.length).toBe(54);
    for (const configuration of catalog) {
      const found = artifact(configuration.artifactId);
      expect(found, configuration.id).toBeDefined();
      expect(found?.hfId).toMatch(/^[\w.-]+\/[\w.-]+$/);
      expect(found?.revision).toMatch(/^[0-9a-f]{40}$/);
      expect(found?.precision.length).toBeGreaterThan(0);
      expect(found?.modelId).toBe(configuration.modelId);
    }
  });

  test("artifacts are grouped by model and requested exports without a Hub repository stay unavailable", () => {
    expect(artifactsOf("kimi-k3").length).toBeGreaterThanOrEqual(2);
    expect(artifactsOf("missing")).toEqual([]);
    expect(unavailableExportsOf("kimi-k3").every((item) => item.modelId === "kimi-k3")).toBe(true);
    expect(atlasModel("kimi-k3")?.hfId).toBe("moonshotai/Kimi-K3");
    expect(atlasModel("missing")).toBeUndefined();
  });

  test("precision labels have a deterministic display order", () => {
    expect(PRECISION_ORDER).toEqual(["BF16", "FP8", "FP4/FP8", "MXFP4", "NVFP4"]);
    expect(precisionIndex("BF16")).toBeLessThan(precisionIndex("FP8"));
    expect(precisionIndex("NVFP4")).toBeLessThan(precisionIndex("unknown"));
  });

  test("parameter labels never invent a total", () => {
    expect(paramsLabel({ totalParamsB: null, activeParamsB: null })).toBe("Parameters not established");
    expect(paramsLabel({ totalParamsB: 2800, activeParamsB: 104 })).toBe("2800B total · 104B active");
    expect(paramsLabel({ totalParamsB: 27, activeParamsB: 27 })).toBe("27B total");
    expect(shortSha("f831ab66814297da540d832a5235f8e904f29d06")).toBe("f831ab6");
    expect(shortSha(null)).toBe("—");
  });
});

describe("AA weights link", () => {
  test("AA scores are published against a weights URL, not against an export name", () => {
    const kimi = deployment("kimi-k3.native.sglang.baseline");
    const nvfp4 = deployment("kimi-k3.nvfp4.sglang.baseline");
    const headline = aaHeadline("kimi-k3");
    expect(headline?.release.weightsUrl).toBe("https://huggingface.co/moonshotai/Kimi-K3");
    expect(headline?.index).toBeCloseTo(17.419, 3);
    expect(artifact(kimi.artifactId)?.hfId).toBe("moonshotai/Kimi-K3");
    expect(publisherQuality(kimi)).toBeCloseTo(headline!.index, 6);
    expect(publisherQuality(nvfp4)).toBeNull();
  });

  test("every catalog model with an AA composite has a linked release and a resolvable model", () => {
    const withComposite = snapshot.models.filter((model) => aaHeadline(model.id) !== null);
    expect(withComposite.length).toBeGreaterThan(0);
    for (const model of withComposite) {
      const headline = aaHeadline(model.id)!;
      expect(headline.release.catalogKey).toBe(model.id);
      expect(headline.release.weightsUrl).toMatch(/^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+$/);
      expect(headline.variant.index).toBe(headline.index);
    }
  });

  test("a model-level score never becomes a configuration measurement", () => {
    const kimi = deployment("kimi-k3.native.sglang.baseline");
    expect(kimi.evidence).toBe("reference");
    expect(kimi.points).toEqual([]);
    expect(publisherQuality(kimi)).not.toBeNull();
  });
});
