/**
 * In-memory stand-in for the bench-card API used by the browser board suite.
 *
 * The browser suite must never write real cards: it starts this stub on a free port, points the app at it through
 * the same-origin proxy, and asserts the rendered board. Every mutation stays in the `cards` array below.
 */
export interface StubBenchCard {
  id: string;
  name: string;
  deploymentId: string;
  status: "Backlog" | "Scheduled" | "Running" | "Complete" | "Failed";
  datasets: string[];
  version: number;
  blockedReason: string | null;
  notes: string;
  owner: string;
}

export interface BenchApiStub {
  readonly cards: StubBenchCard[];
  readonly url: string;
  stop(): void;
}

const DATASETS = ["unique-prompts", "chatbot-multiturn", "agentic-code"];
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

const pageData = (cards: StubBenchCard[]) => ({
  cards,
  available_datasets: DATASETS,
  default_datasets: DATASETS.slice(0, 1),
  early_stop_modes: ["none", "first-failure", "two-consecutive-failures"],
  default_early_stop_mode: "two-consecutive-failures",
  slo_presets: ["classic", "low-latency", "frontier"],
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/** Start the stub on loopback. Call `stop()` in `afterAll`. */
export function startBenchApiStub(): BenchApiStub {
  const cards: StubBenchCard[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname;
      if (request.method === "GET" && path === "/api/new-benchmark-page") return json(pageData(cards));
      if (request.method === "GET" && path === "/api/bench-cards") return json(cards);
      if (request.method === "POST" && path === "/api/bench-cards") {
        const input = (await request.json()) as Partial<StubBenchCard>;
        if (!input.name || !input.deploymentId) return json({ detail: "name and deploymentId are required" }, 400);
        const card: StubBenchCard = {
          id: crypto.randomUUID(), name: input.name, deploymentId: input.deploymentId, status: "Backlog",
          datasets: input.datasets?.length ? input.datasets : [DATASETS[0]!], version: 1,
          blockedReason: input.blockedReason ?? null, notes: input.notes ?? "", owner: "AI Engineering",
        };
        cards.unshift(card);
        return json(pageData(cards), 201);
      }
      const match = /^\/api\/bench-cards\/([^/]+)(?:\/(move|flags|cancel|garage))?$/.exec(path);
      if (match) {
        const card = cards.find((item) => item.id === match[1]);
        if (!card) return json({ detail: "card not found" }, 404);
        if (request.method === "DELETE" && !match[2]) {
          cards.splice(cards.indexOf(card), 1);
          return json(pageData(cards));
        }
        if (request.method === "GET" && !match[2]) return json(card);
        const body = request.method === "GET" ? {} : (await request.json()) as Record<string, unknown>;
        if (match[2] === "move") {
          const next = body.status;
          if (next !== "Backlog" && next !== "Scheduled" && next !== "Running" && next !== "Complete" && next !== "Failed") {
            return json({ detail: "invalid status" }, 400);
          }
          if (body.version !== card.version) return json({ detail: "version conflict" }, 409);
          card.status = next;
          card.version += 1;
        }
        if (match[2] === "flags") card.blockedReason = typeof body.blockedReason === "string" ? body.blockedReason : null;
        if (match[2] === "cancel") card.status = "Failed";
        if (match[2] === "garage") card.status = "Backlog";
        return json(pageData(cards));
      }
      return json({ detail: "not found" }, 404);
    },
  });
  return {
    cards,
    url: `http://127.0.0.1:${server.port}`,
    stop: () => server.stop(true),
  };
}
