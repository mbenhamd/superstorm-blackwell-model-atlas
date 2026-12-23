/** Chart export needs a rendered chart; downloads and clipboard copies fail closed. */
import { afterEach, describe, expect, test } from "bun:test";
import { chartToPng, copyBlob, downloadBlob } from "../src/client/lib/chart-image.js";

const saved = {
  document: Object.getOwnPropertyDescriptor(globalThis, "document"),
  window: Object.getOwnPropertyDescriptor(globalThis, "window"),
  createObjectURL: Object.getOwnPropertyDescriptor(URL, "createObjectURL"),
  revokeObjectURL: Object.getOwnPropertyDescriptor(URL, "revokeObjectURL"),
};

afterEach(() => {
  for (const [name, descriptor] of Object.entries(saved)) {
    const target = name === "createObjectURL" || name === "revokeObjectURL" ? URL : globalThis;
    if (descriptor) Object.defineProperty(target, name, descriptor);
    else delete (target as Record<string, unknown>)[name];
  }
});

describe("chartToPng", () => {
  test("a container without a Recharts surface is refused", async () => {
    await expect(chartToPng({ querySelectorAll: () => [] } as unknown as HTMLElement, "Throughput")).rejects.toThrow("No chart to export");
  });
});

describe("downloadBlob", () => {
  test("creates an object URL, clicks a download link and revokes it", () => {
    const clicks: string[] = [];
    const appended: unknown[] = [];
    let revoked = "";
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => "blob:chart" });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: (url: string) => { revoked = url; } });
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        createElement: () => ({
          href: "", download: "",
          click() { clicks.push(this.download); },
          remove() {},
        }),
        body: { append: (node: unknown) => { appended.push(node); } },
      },
    });
    downloadBlob(new Blob(["png"], { type: "image/png" }), "throughput.png");
    expect(clicks).toEqual(["throughput.png"]);
    expect(appended).toHaveLength(1);
    expect(revoked).toBe("");
  });
});

describe("copyBlob", () => {
  test("an unsupported clipboard is an explicit error, not a silent success", async () => {
    Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
    await expect(copyBlob(new Blob(["png"]))).rejects.toThrow("Image copy is not supported in this browser");
  });
});
