/** Containment checks for registry file paths before the add script writes anything. */
import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** True when `candidate` is a file strictly inside `base` (not the directory itself). */
export function isWithin(base: string, candidate: string): boolean {
  const path = relative(resolve(base), resolve(candidate));
  return path !== "" && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

/**
 * Resolves a path through its nearest existing ancestor. A missing target or
 * output directory is normal before the first write; resolving the ancestor
 * still follows symlinks so a lexical check cannot be bypassed by a linked
 * parent. Existing targets are resolved completely, including a final symlink.
 */
export function realPathForWrite(path: string): string {
  let current = resolve(path);
  const suffix: string[] = [];
  const links = new Set<string>();
  for (;;) {
    let stats;
    try {
      stats = lstatSync(current);
    } catch {
      const parent = dirname(current);
      if (parent === current) return join(current, ...suffix);
      suffix.unshift(basename(current));
      current = parent;
      continue;
    }
    if (stats.isSymbolicLink()) {
      if (links.has(current)) throw new Error(`symlink loop at ${current}`);
      links.add(current);
      current = resolve(dirname(current), readlinkSync(current));
      continue;
    }
    return join(realpathSync(current), ...suffix);
  }
}

/** Filesystem containment, including symlinked ancestors of either path. */
export function isWithinReal(base: string, candidate: string): boolean {
  try {
    return isWithin(realPathForWrite(base), realPathForWrite(candidate));
  } catch {
    return false;
  }
}

export interface RegistryTarget {
  /** Path relative to the project root, after the registry-to-project prefix mapping. */
  readonly target: string;
  /** Absolute project destination. */
  readonly absolute: string;
  /** Absolute output directory the target must stay inside. */
  readonly outputDir: string;
}

/**
 * Maps a registry item path to its project destination. Returns null when the mapped
 * path is empty or escapes the output directory (e.g. `../../etc/passwd`), either
 * lexically or through a symlinked ancestor.
 */
export function resolveMappedTarget(
  root: string,
  path: string,
  rule: readonly [RegExp, string],
): RegistryTarget | null {
  if (path.includes("\0")) return null;
  const target = path.replace(rule[0], rule[1]);
  if (!target) return null;
  const outputDir = resolve(root, rule[1]);
  const absolute = resolve(root, target);
  let realRoot: string;
  let realOutputDir: string;
  try {
    realRoot = realPathForWrite(root);
    realOutputDir = realPathForWrite(outputDir);
  } catch {
    return null;
  }
  if (!isWithin(realRoot, realOutputDir)) return null;
  if (!isWithin(outputDir, absolute) || !isWithinReal(outputDir, absolute)) return null;
  return { target, absolute, outputDir };
}
