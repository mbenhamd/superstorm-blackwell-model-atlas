/** The snapshot probe refuses to run without a DSN and never prints one. */
import { describe, expect, test } from "bun:test";

describe("snapshot probe", () => {
  test("no DSN means exit 2 with a stable message", async () => {
    const child = Bun.spawn([process.execPath, "scripts/snapshot-probe.ts"], {
      cwd: `${import.meta.dir}/..`,
      env: { ...process.env, POSTGRES_DSN: "", DATABASE_URL: "" },
      stdout: "pipe", stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
    ]);
    expect(code).toBe(2);
    expect(stdout).toBe("");
    expect(stderr.trim()).toBe("snapshot-probe: POSTGRES_DSN is required");
  });
});
