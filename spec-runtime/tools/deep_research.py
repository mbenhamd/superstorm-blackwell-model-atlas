#!/usr/bin/env python3
"""Run parallel Gemini Deep Research tasks via the Interactions REST API.

Pure Python 3.10+ standard library. Never prints API keys and writes raw
reports outside the repository by default so untrusted web outputs are
reviewed before integration into design documents.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
from pathlib import Path
import sys
import time
import urllib.error
import urllib.request

API_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
API_REVISION = "2026-05-20"
DEFAULT_AGENT = "deep-research-preview-04-2026"
TERMINAL_STATUSES = {"completed", "failed", "cancelled", "incomplete"}


def load_api_key(env_file: Path | None, env_var: str) -> str:
    key = os.environ.get(env_var, "").strip()
    if key:
        return key
    if env_file is not None:
        if not env_file.is_file():
            raise FileNotFoundError(f"env file not found: {env_file}")
        for line in env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or "=" not in stripped:
                continue
            name, value = stripped.split("=", 1)
            if name.strip() == env_var:
                cleaned = value.strip().strip("'\"")
                if cleaned:
                    return cleaned
    raise RuntimeError(
        f"missing {env_var}; export it in the environment or pass --env-file"
    )


def request_json(
    url: str,
    api_key: str,
    method: str = "GET",
    payload: dict | None = None,
    timeout: int = 60,
    retries: int = 4,
) -> dict:
    headers = {
        "Api-Revision": API_REVISION,
        "x-goog-api-key": api_key,
    }
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")

    last_err: Exception | None = None
    for attempt in range(retries):
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="ignore")
            if exc.code in (429, 500, 502, 503, 504) and attempt + 1 < retries:
                time.sleep(min(60, 4 * (2 ** attempt)))
                last_err = RuntimeError(f"HTTP {exc.code}: {body[:400]}")
                continue
            raise RuntimeError(f"HTTP {exc.code}: {body[:800]}") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(min(60, 4 * (2 ** attempt)))
                continue
            raise RuntimeError(f"network error: {exc}") from exc
    raise RuntimeError(f"request failed: {last_err}")


def extract_report_text(interaction: dict) -> str:
    """Extract final report text across known Interactions API response shapes."""
    chunks: list[str] = []
    for step in interaction.get("steps") or []:
        if not isinstance(step, dict):
            continue
        if step.get("type") == "model_output":
            for item in step.get("content") or []:
                if isinstance(item, dict) and item.get("type") == "text" and item.get("text"):
                    chunks.append(item["text"])
    if chunks:
        return "".join(chunks).strip()

    for output in interaction.get("outputs") or []:
        if isinstance(output, dict) and output.get("text"):
            chunks.append(output["text"])
    if chunks:
        return "\n\n".join(chunks).strip()

    out_text = interaction.get("output_text") or interaction.get("outputText")
    if isinstance(out_text, str) and out_text.strip():
        return out_text.strip()

    # Fallback: last step with text content of any type.
    for step in reversed(interaction.get("steps") or []):
        if not isinstance(step, dict):
            continue
        for item in step.get("content") or []:
            if isinstance(item, dict) and item.get("type") == "text" and item.get("text"):
                chunks.append(item["text"])
        if chunks:
            return "".join(chunks).strip()
    return ""


def start_interaction(
    api_key: str,
    prompt: str,
    agent: str,
    visualization: str = "off",
    collaborative_planning: bool = False,
) -> dict:
    payload = {
        "input": prompt,
        "agent": agent,
        "background": True,
        "store": True,
        "agent_config": {
            "type": "deep-research",
            "thinking_summaries": "auto",
            "visualization": visualization,
            "collaborative_planning": collaborative_planning,
        },
    }
    try:
        return request_json(API_URL, api_key, method="POST", payload=payload)
    except RuntimeError as exc:
        if "HTTP 400" in str(exc) and "store" in str(exc).lower():
            payload.pop("store", None)
            return request_json(API_URL, api_key, method="POST", payload=payload)
        raise


def poll_interaction(
    api_key: str,
    task_id: str,
    interaction_id: str,
    poll_interval: int,
    max_minutes: int,
) -> dict:
    deadline = time.monotonic() + max_minutes * 60
    last_status = None
    last_steps = -1
    url = f"{API_URL}/{interaction_id}"
    while True:
        data = request_json(url, api_key, method="GET")
        status = data.get("status", "unknown")
        steps = len(data.get("steps") or [])
        if status != last_status or steps != last_steps:
            elapsed = int(max_minutes * 60 - (deadline - time.monotonic()))
            print(
                f"[{elapsed:4d}s] {task_id}: status={status} steps={steps}",
                flush=True,
            )
            last_status, last_steps = status, steps
        if status in TERMINAL_STATUSES:
            return data
        if time.monotonic() >= deadline:
            raise TimeoutError(
                f"{task_id} ({interaction_id}) exceeded {max_minutes} min (last status={status})"
            )
        time.sleep(poll_interval)


def save_manifest(path: Path, manifest: dict) -> None:
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, indent=2, sort_keys=True), encoding="utf-8")
    tmp.replace(path)


def run_batch(
    tasks: list[dict],
    output_dir: Path,
    api_key: str,
    agent: str,
    poll_interval: int,
    max_minutes: int,
    max_workers: int,
    resume: bool,
) -> int:
    output_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = output_dir / "manifest.json"
    if resume and manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    else:
        manifest = {"agent": agent, "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "tasks": {}}

    # Submit any unstarted tasks first and persist IDs immediately.
    for task in tasks:
        tid = task["id"]
        entry = manifest["tasks"].get(tid)
        if entry and entry.get("interaction_id"):
            if entry.get("status") == "completed" and (output_dir / f"{tid}.md").is_file():
                print(f"[skip] {tid}: already completed ({entry['interaction_id']})", flush=True)
                continue
            print(f"[resume] {tid}: polling existing {entry['interaction_id']}", flush=True)
            continue
        created = start_interaction(api_key, task["prompt"], agent)
        iid = created.get("id")
        if not iid:
            raise RuntimeError(f"missing interaction id for {tid}: {created}")
        manifest["tasks"][tid] = {
            "title": task.get("title", tid),
            "interaction_id": iid,
            "status": created.get("status", "in_progress"),
            "started_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        save_manifest(manifest_path, manifest)
        print(f"[start] {tid}: {iid}", flush=True)

    pending = [
        (tid, info["interaction_id"])
        for tid, info in manifest["tasks"].items()
        if not (info.get("status") == "completed" and (output_dir / f"{tid}.md").is_file())
    ]
    if not pending:
        print("All tasks already completed.")
        return 0

    failures = 0
    with ThreadPoolExecutor(max_workers=min(max_workers, len(pending))) as pool:
        future_map = {
            pool.submit(poll_interaction, api_key, tid, iid, poll_interval, max_minutes): tid
            for tid, iid in pending
        }
        for future in as_completed(future_map):
            tid = future_map[future]
            try:
                result = future.result()
                (output_dir / f"{tid}.json").write_text(
                    json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8"
                )
                status = result.get("status", "unknown")
                manifest["tasks"][tid]["status"] = status
                manifest["tasks"][tid]["finished_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                if status == "completed":
                    text = extract_report_text(result)
                    (output_dir / f"{tid}.md").write_text(text + "\n", encoding="utf-8")
                    manifest["tasks"][tid]["chars"] = len(text)
                    print(f"[done] {tid}: completed ({len(text)} chars)", flush=True)
                else:
                    failures += 1
                    err = result.get("error") or result.get("errors") or status
                    manifest["tasks"][tid]["error"] = str(err)[:500]
                    print(f"[fail] {tid}: status={status} error={err}", flush=True)
            except Exception as exc:
                failures += 1
                manifest["tasks"][tid]["status"] = "error"
                manifest["tasks"][tid]["error"] = str(exc)[:500]
                print(f"[err]  {tid}: {exc}", flush=True)
            save_manifest(manifest_path, manifest)

    return 1 if failures else 0


def self_test() -> None:
    sample_steps = {
        "steps": [
            {"type": "thought", "content": [{"type": "text", "text": "thinking"}]},
            {"type": "model_output", "content": [{"type": "text", "text": "# Report\n\nBody"}]},
        ]
    }
    assert extract_report_text(sample_steps) == "# Report\n\nBody"
    assert extract_report_text({"output_text": "hello"}) == "hello"
    assert extract_report_text({"outputs": [{"text": "a"}, {"text": "b"}]}) == "a\n\nb"
    print("PASS  deep_research.py offline extractor checks")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tasks", type=Path, help="JSON file containing a list of {id, title, prompt} objects")
    parser.add_argument("--output-dir", type=Path, help="Directory outside the repo for raw outputs")
    parser.add_argument("--agent", default=DEFAULT_AGENT, help="Deep Research agent name")
    parser.add_argument("--env-file", type=Path, help="Optional .env file to load the API key from")
    parser.add_argument("--env-var", default="GEMINI_API_KEY", help="Environment variable name for API key")
    parser.add_argument("--poll-interval", type=int, default=15, help="Seconds between status polls")
    parser.add_argument("--max-minutes", type=int, default=35, help="Per-task polling timeout in minutes")
    parser.add_argument("--max-workers", type=int, default=5, help="Concurrent polling threads")
    parser.add_argument("--resume", action="store_true", help="Resume polling from existing manifest.json")
    parser.add_argument("--self-test", action="store_true", help="Run offline extractor checks without API calls")
    args = parser.parse_args()

    if args.self_test:
        self_test()
        return 0
    if not args.output_dir:
        parser.error("--output-dir is required")
    if args.resume and not args.tasks:
        manifest = json.loads((args.output_dir / "manifest.json").read_text(encoding="utf-8"))
        tasks = [{"id": tid, "title": info.get("title", tid), "prompt": ""} for tid, info in manifest["tasks"].items()]
    else:
        if not args.tasks:
            parser.error("--tasks is required unless --resume is set with an existing manifest.json")
        tasks = json.loads(args.tasks.read_text(encoding="utf-8"))

    api_key = load_api_key(args.env_file, args.env_var)
    return run_batch(
        tasks=tasks,
        output_dir=args.output_dir,
        api_key=api_key,
        agent=args.agent,
        poll_interval=args.poll_interval,
        max_minutes=args.max_minutes,
        max_workers=args.max_workers,
        resume=args.resume,
    )


if __name__ == "__main__":
    sys.exit(main())
