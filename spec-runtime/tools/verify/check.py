#!/usr/bin/env python3
"""Rebuild the registered model from source, replay it and compare a review lock."""
import argparse
from collections import Counter
import copy
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
LOCK = Path("evidence/baseline.json")
REVIEW = Path("reviews/formal-statements.md")
VERSION = "4.24.0"
COMMIT = "797c613eb9b6d4ec95db23e3e00af9ac6657f24b"
PIN = "leanprover/lean4:v" + VERSION
TRUST = {"propext", "Classical.choice", "Quot.sound"}
DOCS = ("specifications", "adr", "rfc")
COVERED = (*DOCS, "formal", "evidence", "tools/verify", "tests/conformance/changes",
           ".agents/skills/sr-lean-spec", ".agents/skills/sr-lean-review")
INPUTS = [REVIEW, Path("AGENTS.md"), Path("CONTRIBUTING.md"),
          Path(".github/workflows/verify.yml"), Path("tests/check_memory.py"),
          Path("tests/conformance/memory_contracts.cpp"), Path("tests/check_speculation_policy.py"),
          Path("tests/conformance/speculation_contracts.cpp"), Path("bench/architecture-duel.md"),
          Path(".agents/skills/sr-cpp-async-retirement/scripts/check_orders.py"),
          Path("bench/evidence/last-use.csv"), Path("bench/evidence/memory-orders.csv"),
          Path("bench/evidence/speculation-tradeoffs.csv")]
INPUTS.extend(Path(p) for p in (
    "runtime/lib/state/last-use.md", "runtime/lib/state/lease.md", "runtime/lib/state/restart-sets.md",
    "runtime/lib/state/mapping.md", "runtime/lib/state/reservation.md", "runtime/lib/state/feasibility.md",
    "runtime/lib/replica/issue-protocol.md", "runtime/lib/replica/speculation.md", "runtime/lib/replica/decode-contract.md",
    "runtime/lib/flow/parent.md", "runtime/lib/flow/handoff.md", "architecture/routes.md",
    "architecture/concepts.md", "architecture/execution.md", "runtime/lib/schema/task-contracts.md"))
# Review the inputs that define the denominator, scope, task mapping and release decision.
# Include controls even when their own paths have not changed.
INPUTS.extend(Path(p) for p in (
    "tests/check_task_results.py", "tests/check_cache_policy.py", "tests/check_catalog.py",
    "runtime/adapters/http/acceptance.md", "runtime/adapters/http/cache-policy.md",
    "models/fleet/card-licenses.csv", "bench/engine-controls.md", "reviews/service-policy.md",
    "README.md", "INDEX.md", "ROADMAP.md", "models/fleet/README.md",
    "tools/check.py", "tests/check_tree.py", "tests/check_configs.py", "tests/check_weights.py",
    "tests/check_extensions.py", "tests/conformance/transfer_contracts.cpp",
    "tests/check_serving.py", "tests/check_qualification.py", "tests/check_benchmark_bridge.py",
    "tests/verification-plan.md", "research/frontier/verification.md", "architecture/requirements.md", "architecture/modules.csv",
    "architecture/visual-modules.csv", "architecture/decisions.md", "bench/QUALIFICATION.md",
    "bench/statistics.md", "bench/process-topology.md", "bench/company-study.md", "bench/tasks.md",
    "bench/task-profiles.csv", "bench/visual-profiles.csv", "bench/evidence/sensitivity.md",
    "bench/agent-study.md", "bench/moe-study.md", "bench/fleet.md", "models/fleet/checkpoints.csv",
    "models/fleet/weight-inventory.csv", "models/onboarding.md", "models/fleet/configuration.md",
    "runtime/adapters/http/task-api.md", "runtime/adapters/http/profiles.csv",
    "runtime/adapters/metrics/prefill.md", "runtime/adapters/routing/compatibility.md",
    "runtime/providers/binary-contract.md", "runtime/deploy/startup.md", "reviews/serving-screen.md"))
INPUTS.extend(Path(p) for p in (
    "models/fleet/visual-revisions.csv", "bench/visual-serving.md", "reviews/visual-serving.md",
    "runtime/adapters/http/generation.csv", "runtime/tasks/visual/README.md",
    "architecture/skeleton.md", "bench/evidence/README.md", "tests/conformance/extensions.md",
    "tests/check_media_files.py", "tests/check_visual_jobs.py", "tests/check_visual_profiles.py"))
INPUTS.extend(Path(p) for p in (
    "bench/change-cost.md", "bench/attention-merge.md", "runtime/lib/schema/catalog.md",
    "architecture/host-slice.md", "research/frontier/compilation.md",
    "runtime/lib/replica/backpressure.md"))
INPUTS.extend(Path(p) for p in (
    "runtime/lib/policy/retention.md", "research/frontier/premix.md", "research/frontier/reprise.html",
    "research/frontier/README.md", "research/SOURCES.md", "reviews/retention.md",
    "bench/restore-study.md", "tests/check_restart_trace.py"))
BOUNDED = "evidence/counterexamples/finite.json"
OTHER = {"FIN-01": ("MODEL_CHECKED", BOUNDED), "FIN-02": ("MODEL_CHECKED", BOUNDED),
         "HOST-01": ("TESTED", "tests/check_memory.py"),
         "HOST-02": ("TESTED", "tests/check_speculation_policy.py"),
         "SRC-01": ("SOURCED", "evidence/sources/lean.md")}
FIELDS = set("id status priority statement assumptions counterexample gap reversal spec".split())
ID = re.compile(r"\b[A-Z]{2,6}-\d{2}\b")


def need(test, message):
    if not test:
        raise ValueError(message)


def unique(items):
    result = {}
    for key, value in items:
        need(key not in result, "duplicate JSON key " + key)
        result[key] = value
    return result


def read(path):
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)


def digest(data):
    return sha256(data).hexdigest()


def run(args, cwd=ROOT, stdin=None):
    env = {k: v for k, v in os.environ.items()
           if not k.startswith(("LEAN_", "LAKE_", "ELAN_TOOLCHAIN"))}
    result = subprocess.run(args, cwd=cwd, env=env, text=True, input=stdin,
                            capture_output=True, timeout=300)
    need(result.returncode == 0,
         f"{args[:3]} failed\n{result.stderr[-2400:]}\n{result.stdout[-2400:]}")
    return result.stdout


def inventory():
    files = set(INPUTS)
    for name in COVERED:
        root = Path(name)
        need(root.is_dir(), f"missing {root}")
        for p in root.rglob("*"):
            if p.is_relative_to("formal/.lake") or "__pycache__" in p.parts:
                continue
            need(not p.is_symlink(), f"unexpected symlink {p}")
            if p.is_file() and p != LOCK:
                files.add(p)
    for p in files:
        need(p.is_file() and p.resolve() == ROOT / p, f"invalid input {p}")
    return {str(p): digest(p.read_bytes()) for p in sorted(files)}


def clean_model(files):
    need(Path("formal/lean-toolchain").read_text().strip() == PIN, "Lean pin changed")
    need(read(Path("formal/lake-manifest.json"))["packages"] == [], "unreviewed packages")
    sources = {}
    config = {"lean-toolchain", "lakefile.toml", "lake-manifest.json", ".gitignore"}
    for f in files:
        if not f.startswith("formal/"):
            continue
        p = Path(f).relative_to("formal")
        if p.suffix != ".lean":
            need(str(p) in config or p.suffix == ".md", f"unexpected build input {p}")
            continue
        need(p == Path("SpecRuntime.lean") or p.parts[0] == "SpecRuntime", f"unlisted {p}")
        text = Path(f).read_text()
        # Early hygiene check. The replayed dependency closure decides admissibility.
        code = re.sub(r"/-.*?-/|--[^\n]*", " ", text, flags=re.S)
        bad = re.search(r"\b(sorry|sorryAx|admit|axiom|unsafe|partial|native_decide|"
                        r"set_option|run_tac|run_cmd|extern|implemented_by)\b", code)
        need(not bad, f"disallowed source token in {f} at {bad}")
        sources[p] = text
    root = Path("SpecRuntime.lean")
    modules = {"import " + ".".join(p.with_suffix("").parts) for p in sources if p != root}
    need(set(sources[root].strip().splitlines()) == modules, "root must import all models")
    return sources


def replay(files):
    sources = clean_model(files)
    review = REVIEW.read_text()
    with tempfile.TemporaryDirectory(prefix="sr-check-") as work:
        d = Path(work)
        for p in [*sources, Path("lean-toolchain"), Path("lakefile.toml"), Path("lake-manifest.json")]:
            (d / p).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(Path("formal") / p, d / p)
        need(run(["lean", "--githash"], d).strip() == COMMIT and
             run(["lean", "--short-version"], d).strip() == VERSION, "wrong Lean compiler")
        run(["lake", "build"], d)
        need((d / "lake-manifest.json").read_bytes() == Path("formal/lake-manifest.json").read_bytes(),
             "Lake changed dependency lock")
        prefix = Path(".lake/build/lib/lean")
        objects = sorted(prefix / p.with_suffix(".olean") for p in sources)
        need(objects == sorted(p.relative_to(d) for p in d.rglob("*.olean")), "module set changed")
        rows = run(["lean", "-DwarningAsError=true", "--run",
                    str(ROOT / "tools/verify/Replay.lean"), *map(str, objects)], d)
        # Recheck the reviewer's same-generation substitution as Lean, never as shell.
        snippet = review.split("cat <<'END'\n")
        need(len(snippet) == 2 and "\nEND\n" in snippet[1], "review witness missing")
        run(["lake", "env", "lean", "-DwarningAsError=true", "--stdin"], d,
            sources[Path("SpecRuntime/Lifecycle/Release.lean")] + "\n" + snippet[1].split("\nEND\n")[0])
    rows = [json.loads(row, object_pairs_hook=unique) for row in rows.splitlines()]
    stats = rows.pop()
    need(stats["declarations"] >= len(rows) > 0, "empty replay")
    checked = {}
    for row in rows:
        n = row["theorem"]
        need(n not in checked and set(row["axioms"]) <= TRUST, f"bad audit record {n}")
        module = Path(row["file"]).relative_to(prefix).with_suffix(".lean")
        checked[n] = {"module": "formal/" + str(module), "type_sha256": digest(row["type"].encode()),
                      "axioms": row["axioms"]}
    return checked, stats, rows


def register(doc, files, checked):
    need(set(doc) == {"schema", "claims"} and doc["schema"] == 1, "wrong registry schema")
    claims, roots, specs = {}, {}, set()
    review = REVIEW.read_text()
    for c in doc["claims"]:
        need(all(isinstance(c.get(k), str) and c[k].strip() for k in FIELDS), "missing claim fields")
        key, status, spec = c["id"], c["status"], c["spec"]
        need(ID.fullmatch(key) and key not in claims, f"duplicate or invalid claim {key}")
        need(c["priority"] in ("P0", "P1"), f"priority missing {key}")
        need(spec in files and Path(spec).parts[0] in DOCS and spec.endswith(".md") and
             key in ID.findall(Path(spec).read_text()), f"unlinked claim {key}")
        specs.add(spec)
        claims[key] = status
        need(status != "MEASURED", "MEASURED disabled pending a reviewed raw-data adapter")
        if status == "PROVEN":
            need(set(c) == FIELDS | {"theorems", "module"}, f"proof fields {key}")
            mod = c["module"]
            need(mod in files and mod.startswith("formal/SpecRuntime/") and mod.endswith(".lean"),
                 f"model path {key}")
            rel = mod.removeprefix("formal/SpecRuntime/")
            need(key in ID.findall(review) and f"| `{rel}` | `{files[mod][:16]}` |" in review,
                 f"unreviewed statement or module snapshot {key}")
            need(isinstance(c["theorems"], list) and c["theorems"], f"empty proof {key}")
            for n in c["theorems"]:
                need(n not in roots and n in checked and checked[n]["module"] == mod,
                     f"unverified theorem {n}")
                roots[n] = {"claim": key, **checked[n]}
        else:
            need(set(c) == FIELDS | {"evidence"} and c["evidence"] in files, f"evidence path {key}")
            if status not in {"UNKNOWN", "HYPOTHESIS"}:
                need(OTHER.get(key) == (status, c["evidence"]), f"no evidence adapter {key}")
    need(all(claims.get(k) == v[0] for k, v in OTHER.items()), "required controls missing")
    need(len(roots) > 0, "no formal claims")
    public = {p for p in files if p.endswith(".md") and Path(p).parts[0] in DOCS}
    need(specs == public - {"specifications/README.md"}, "unregistered SPEC, RFC or ADR")
    for p in public:
        need(set(ID.findall(Path(p).read_text())) <= set(claims), f"unknown claim ID in {p}")
    need(COMMIT in Path(OTHER["SRC-01"][1]).read_text(), "source revision changed")
    return {"statuses": claims, "theorems": roots}


def compare(current, approved):
    for k in ("files", "theorems", "statuses"):
        changes = sorted(n for n in current[k].keys() | approved[k].keys()
                         if current[k].get(n) != approved[k].get(n))
        need(not changes, f"review required for changed {k}: {changes}")
    need(current == approved, "replay summary or toolchain changed")


def drift_controls(state):
    """Lean accepts both weakened variants. Only the first changes the theorem type."""
    module = Path("SpecRuntime/Memory/Retirement.lean")
    source = (Path("formal") / module).read_text()
    name = "SpecRuntime.Memory.retirement_safe"
    original = state["theorems"][name]["type_sha256"]
    probes = (
        ("theorem retirement_safe (reach : Reachable s) :",
         "theorem retirement_safe (reach : Reachable s) (_onlyInitial : s.generation = 0) :",
         "theorems"),
        ("s.use k = .armed ∨ s.use k = .reading",
         "s.use k = .armed ∨ s.use k = .armed", "files"))
    for old, new, expected in probes:
        need(source.count(old) == 1, "review the drift probe anchor")
        with tempfile.TemporaryDirectory(prefix="sr-drift-") as work:
            d = Path(work)
            shutil.copyfile("formal/lean-toolchain", d / "lean-toolchain")
            (d / module).parent.mkdir(parents=True)
            (d / module).write_text(source.replace(old, new))
            obj = str(module.with_suffix(".olean"))
            run(["lean", "-DwarningAsError=true", "-o", obj, str(module)], d)
            rows = run(["lean", "-DwarningAsError=true", "--run",
                        str(ROOT / "tools/verify/Replay.lean"), obj], d)
            match = [r for r in map(json.loads, rows.splitlines()) if r.get("theorem") == name]
            need(len(match) == 1, "drift fixture failed to replay its target")
            fingerprint = digest(match[0]["type"].encode())
            need((fingerprint == original) == (expected == "files"), "unexpected type comparison")
            fault = copy.deepcopy(state)
            # Isolate type comparison for the first case. In the second the
            # printed proposition is unchanged, so only the body hash protects it.
            fault["theorems"][name]["type_sha256"] = fingerprint
            if expected == "files":
                fault["files"]["formal/" + str(module)] = digest((d / module).read_bytes())
            try:
                compare(fault, state)
            except ValueError as exc:
                need("changed " + expected in str(exc), f"wrong drift rejection {exc}")
            else:
                raise ValueError(f"weakened {name} accepted")
    print("PASS  two kernel-valid weakenings caught by type and definition comparison")


def decision_drift_controls(state):
    """Prove that weakening a threshold or changing the task binding affects review."""
    probes = (
        ("bench/QUALIFICATION.md", "≥10% improvement", "≥0% improvement"),
        ("bench/statistics.md", "no higher than 1.05", "no higher than 2.00"),
        ("runtime/adapters/http/profiles.csv", "WS,/v1/transcribe", "POST,/v1/transcribe"),
        ("runtime/adapters/http/profiles.csv", "encode.ragged.v1", "encode.multihead.v1"),
        ("models/fleet/card-licenses.csv", ",pending,", ",approved,"),
        ("tests/check_cache_policy.py", "now < g.expires", "now <= g.expires"),
        ("models/fleet/visual-revisions.csv", ",FL2VA,", ",Ref2VA,"),
        ("models/fleet/visual-revisions.csv", ",pending,", ",approved,"),
        ("runtime/adapters/http/generation.csv", "cancel,POST,", "cancel,DELETE,"),
        ("tests/check_visual_jobs.py", "self.now < j.lease_end", "self.now <= j.lease_end"),
    )
    for name, old, new in probes:
        text = Path(name).read_text(encoding="utf-8")
        need(name in state["files"] and old in text, f"untracked decision probe {name}")
        fault = copy.deepcopy(state)
        fault["files"][name] = digest(text.replace(old, new).encode())
        try:
            compare(fault, state)
        except ValueError as exc:
            need("changed files" in str(exc) and name in str(exc), f"wrong drift rejection {exc}")
        else:
            raise ValueError(f"unreviewed decision change accepted in {name}")
    print(f"PASS  {len(probes)} changes to thresholds, routes, rights, model identity and expiry require review")


def regressions(doc, files, checked, state):
    def rejects(fn, expected):
        try:
            fn()
        except ValueError as exc:
            need(expected in str(exc), f"wrong rejection: {exc}")
            return
        raise ValueError("negative control passed: " + expected)
    for error in ("duplicate", "unverified theorem", "MEASURED", "missing claim fields"):
        fault = copy.deepcopy(doc)
        row = next(c for c in fault["claims"] if c["status"] == "PROVEN")
        if error == "duplicate":
            fault["claims"].append(row)
        elif error == "MEASURED":
            row["status"] = error
        elif error == "missing claim fields":
            row["assumptions"] = ""
        else:
            row["theorems"][0] += "_nonexistent"
        rejects(lambda: register(fault, files, checked), error)
    for field in ("theorems", "files", "statuses"):
        fault = copy.deepcopy(state)
        fault[field].pop(next(iter(fault[field])))
        rejects(lambda: compare(state, fault), "changed " + field)
    print("PASS  seven claim and review-lock regression checks")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate", type=Path, help="write a proposed baseline outside this tree")
    parser.add_argument("--audit", type=Path, help="write replayed theorem types outside this tree")
    args = parser.parse_args()
    outputs = [p.resolve() for p in (args.audit, args.candidate) if p]
    need(all(not p.is_relative_to(ROOT) and not p.exists() for p in outputs)
         and len(set(outputs)) == len(outputs), "outputs must be new paths outside the checkout")
    os.chdir(ROOT)
    files = inventory()
    audited, stats, rows = replay(files)
    doc = read(Path("evidence/claims.yaml"))
    state = register(doc, files, audited)
    state.update(files=files, lean_commit=COMMIT, replay=stats)
    print(f"PASS  {stats['declarations']} logical declarations replayed, "
          f"{len(stats['execution_only'])} execution-only companions excluded")
    print("PASS ", len(state["theorems"]), "registered theorem types and axiom sets,",
          dict(Counter(state["statuses"].values())))
    regressions(doc, files, audited, state)
    drift_controls(state)
    decision_drift_controls(state)
    print(run([sys.executable, "tools/verify/review.py", "--self-test"]).strip())
    need(run([sys.executable, "tools/verify/finite.py"]) == Path(BOUNDED).read_text(),
         "finite results differ")
    print("PASS  finite retirement and sampling oracles match the archived result")
    for command in ["tests/check_serving.py", "tests/check_qualification.py",
                    "tests/check_catalog.py", "tests/check_task_results.py", "tests/check_cache_policy.py",
                    "tests/check_visual_profiles.py", "tests/check_visual_jobs.py",
                    "tests/check_memory.py", "tests/check_speculation_policy.py",
                    "tests/conformance/changes/verifier.py", "tests/conformance/changes/pipeline.py",
                    "tests/check_restart_trace.py", "tests/conformance/changes/retention/check_retention.py",
                    "tools/verify/negative.py", "tools/verify/mutations.py"]:
        print(run([sys.executable, command]).strip().splitlines()[-1], flush=True)
    need(inventory() == files, "inputs changed during verification")
    if args.audit:
        with outputs[0].open("x") as f:
            for row in sorted(rows, key=lambda r: r["theorem"]):
                print(json.dumps(row, sort_keys=True), file=f)
    if args.candidate:
        with outputs[-1].open("x") as f:
            print(json.dumps(state, sort_keys=True, indent=2), file=f)
        print("CANDIDATE ONLY  independent comparison and acceptance required")
    else:
        compare(state, read(LOCK))
        print("PASS  exact match to the repository review lock")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, IndexError, OSError, subprocess.SubprocessError) as error:
        sys.exit(f"FAIL  {error}")
