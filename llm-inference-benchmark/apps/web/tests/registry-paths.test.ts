import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isWithin,
  isWithinReal,
  realPathForWrite,
  resolveMappedTarget,
} from "../scripts/registry-paths.js";

const UI: readonly [RegExp, string] = [/^registry\/dashboardcn\/ui\//, "src/client/components/ui/"];
const root = "/repo";

describe("registry path containment", () => {
  test("a mapped file stays inside its output directory", () => {
    const mapped = resolveMappedTarget(root, "registry/dashboardcn/ui/button.tsx", UI);
    expect(mapped?.target).toBe("src/client/components/ui/button.tsx");
    expect(mapped?.absolute).toBe("/repo/src/client/components/ui/button.tsx");
    expect(mapped?.outputDir).toBe("/repo/src/client/components/ui");
    const upstreamRoot = join(tmpdir(), "dashboardcn-upstream");
    expect(isWithin(upstreamRoot, join(upstreamRoot, mapped!.target))).toBe(true);
  });

  test("traversal out of the output directory is rejected", () => {
    expect(resolveMappedTarget(root, "registry/dashboardcn/ui/../../../../etc/passwd", UI)).toBeNull();
    expect(resolveMappedTarget(root, "registry/dashboardcn/ui/../blocks/button.tsx", UI)).toBeNull();
    expect(resolveMappedTarget(root, "registry/dashboardcn/ui/", UI)).toBeNull();
    expect(resolveMappedTarget(root, "registry/dashboardcn/ui/button.tsx\0", UI)).toBeNull();
  });

  test("isWithin rejects the base itself, parents and absolute paths", () => {
    expect(isWithin("/repo/src/client/components/ui", "/repo/src/client/components/ui/button.tsx")).toBe(true);
    expect(isWithin("/repo/src/client/components/ui", "/repo/src/client/components/ui")).toBe(false);
    expect(isWithin("/repo/src/client/components/ui", "/repo/src/client/components/ui/../blocks/button.tsx")).toBe(false);
    expect(isWithin("/repo/src/client/components/ui", "/repo/src/client/components/ui/..foo/button.tsx")).toBe(true);
  });
});


describe("symlinked ancestors cannot escape containment", () => {
  test("a linked output directory is resolved before the target is accepted", () => {
    const root = mkdtempSync(join(tmpdir(), "registry-root-"));
    const outside = mkdtempSync(join(tmpdir(), "registry-outside-"));
    try {
      mkdirSync(join(root, "src/client/components"), { recursive: true });
      symlinkSync(outside, join(root, "src/client/components/ui"), "dir");
      expect(resolveMappedTarget(root, "registry/dashboardcn/ui/button.tsx", UI)).toBeNull();
      expect(isWithinReal(root, join(root, "src/client/components/ui/button.tsx"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  test("a broken symlink pointing outside is refused", () => {
    const root = mkdtempSync(join(tmpdir(), "registry-broken-"));
    const outside = mkdtempSync(join(tmpdir(), "registry-broken-outside-"));
    try {
      mkdirSync(join(root, "src/client/components"), { recursive: true });
      symlinkSync(join(outside, "missing"), join(root, "src/client/components/ui"), "dir");
      expect(resolveMappedTarget(root, "registry/dashboardcn/ui/button.tsx", UI)).toBeNull();
      expect(isWithinReal(root, join(root, "src/client/components/ui/button.tsx"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  test("a missing target resolves through its nearest existing ancestor", () => {
    const root = mkdtempSync(join(tmpdir(), "registry-missing-"));
    try {
      expect(realPathForWrite(join(root, "a/b/c.txt"))).toBe(join(realpathSync(root), "a/b/c.txt"));
      expect(isWithinReal(join(root, "a"), join(root, "a/b/c.txt"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
