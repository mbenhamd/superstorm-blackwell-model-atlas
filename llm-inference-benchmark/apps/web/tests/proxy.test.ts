import { afterEach, describe, expect, test } from "bun:test";
import { createServer } from "node:net";

const root = `${import.meta.dir}/..`;
const children: ReturnType<typeof Bun.spawn>[] = [];

async function waitForHealth(child: ReturnType<typeof Bun.spawn>, url: string): Promise<void> {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null) throw new Error(`server exited (${child.exitCode})`);
    try {
      if ((await fetch(`${url}/health`)).ok) return;
    } catch { /* wait for startup */ }
    await Bun.sleep(50);
  }
  throw new Error("server did not become ready");
}

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => error ? reject(error) : resolve(port));
    });
    server.once("error", reject);
  });
}

afterEach(async () => {
  const active = children.splice(0);
  for (const child of active) child.kill();
  await Promise.all(active.map((child) => child.exited));
});

describe("bench API proxy", () => {
  test("forwards only safe headers and preserves the active manifest route", async () => {
    const seen: Record<string, string | null> = {};
    const upstream = Bun.serve({ port: 0, fetch(request) {
      for (const name of ["cookie", "authorization", "x-request-id", "x-disallowed"]) seen[name] = request.headers.get(name);
      return Response.json({ ok: true }, { headers: { "Set-Cookie": "upstream=untrusted", "X-Internal": "hidden" } });
    } });
    const port = Number(new URL(upstream.url).port);
    const webPort = await freePort();
    const child = Bun.spawn([process.execPath, "src/server/index.ts"], {
      cwd: root,
      env: { ...process.env, PORT: String(webPort), DATABASE_URL: "", BENCH_API_ORIGIN: `http://127.0.0.1:${port}` },
      stdout: "pipe", stderr: "pipe",
    });
    children.push(child);
    const origin = `http://127.0.0.1:${webPort}`;
    await waitForHealth(child, origin);
    const response = await fetch(`${origin}/api/bench-manifest-inspect`, {
      headers: { Cookie: "session=secret", Authorization: "Bearer upstream", "X-Request-Id": "req-1", "X-Disallowed": "drop" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("x-internal")).toBeNull();
    expect(await response.json()).toEqual({ ok: true });
    const nested = await fetch(`${origin}/api/bench-cards/%252e%252e%252fhealth`);
    expect(nested.status).toBe(400);
    expect(seen.cookie).toBeNull();
    expect(seen.authorization).toBe("Bearer upstream");
    expect(seen["x-request-id"]).toBe("req-1");
    expect(seen["x-disallowed"]).toBeNull();
    await upstream.stop(true);
  }, 15000);
});
