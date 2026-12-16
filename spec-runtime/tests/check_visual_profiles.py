#!/usr/bin/env python3
"""Check media bindings locally. --online reads public metadata only, never weights or model code."""
from argparse import ArgumentParser
import csv
from copy import deepcopy
from pathlib import Path
import json
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
PINS = {
    "I01": ("black-forest-labs/FLUX.1-schnell", "169573f54945f633efbe126a40a5676b4228363c", "FluxPipeline"),
    "V01": ("Wan-AI/Wan2.1-T2V-1.3B-Diffusers", "0fad780a534b6463e45facd96134c9f345acfa5b", "WanPipeline"),
    "I02": ("Qwen/Qwen-Image", "75e0b4be04f60ec59a75f475837eced720f823b6", "QwenImagePipeline"),
    "V02": ("MiniMaxAI/MiniMax-H3", "12253298adb81e36757eabebb81d2ba1c0cc70cc", "FL2VA"),
}
BINDINGS = {
    ("I02", "generate"): ("POST", "/v1/images/generations", "image.prompt.v1", "image.png.v1"),
    ("V02", "submit"): ("POST", "/v1/videos", "video.prompt.v1", "video.job.v1"),
    ("V02", "status"): ("GET", "/v1/videos/{id}", "none", "video.job.v1"),
    ("V02", "content"): ("GET", "/v1/videos/{id}/content", "none", "video.mp4.v1"),
    ("V02", "cancel"): ("POST", "/v1/videos/{id}/cancel", "none", "video.job.v1"),
}
HEADERS = {
    "bench/visual-profiles.csv": "id task candidate inputs first_required_output negative_case "
                                 "b300_correctness mi355x_correctness b300_performance mi355x_performance "
                                 "owner_chain reader_targets checkpoint_ids mode missing_contract",
    "models/fleet/visual-revisions.csv": "profile role repository revision component license_label access rights_review source",
    "runtime/adapters/http/generation.csv": "profile action transport path request_schema response_schema",
    "runtime/adapters/http/profiles.csv": "profile disposition transport path request_schema response_schema",
}


def require(condition, cause):
    if not condition:
        raise ValueError(cause)


def table(name):
    with (ROOT / name).open(encoding="utf-8", newline="") as src:
        cursor = csv.DictReader(src, strict=True)
        require(cursor.fieldnames == HEADERS[name].split(), name)
        rows = list(cursor)
    require(all(None not in row and None not in row.values() for row in rows), "malformed record")
    return rows


def indexed(rows, fields):
    index = {tuple(row[k] for k in fields): row for row in rows}
    require(len(index) == len(rows), "duplicate")
    return index


def validate(profiles, revisions, routes, core):
    p, r = (indexed(profiles, ("id",)), indexed(revisions, ("profile",)))
    bound = indexed(routes, ("profile", "action"))
    require(set(p) == set(r) == {(i,) for i in PINS}, "coverage")
    require(set(bound) == set(BINDINGS), "operations")
    for pid, (repo, sha, component) in PINS.items():
        record, case = r[pid,], p[pid,]
        require((record["repository"], record["revision"], record["component"]) == PINS[pid], "identity")
        require(record["source"] == f"https://huggingface.co/{repo}/tree/{sha}", "source")
        label = "minimax-h3-community-license-agreement" if pid == "V02" else "apache-2.0"
        access = "gated" if pid == "I01" else "public_metadata"
        require((record["license_label"], record["access"], record["rights_review"])
                == (label, access, "pending"), "rights")
        role, mode = ("candidate", "service_candidate") if pid in ("I02", "V02") else (
            "control", "specialist_reference")
        require((record["role"], case["mode"], case["candidate"], case["checkpoint_ids"])
                == (role, mode, repo, "external"), "role")
        require(case["task"] == ("image" if pid.startswith("I") else "video"), "task")
        require(all(case[device + "_correctness"] == "untested" and case[device + "_performance"] == "unmeasured"
                    for device in ("b300", "mi355x")), "unverified qualification")
    for group, wanted in BINDINGS.items():
        row = bound[group]
        require(tuple(row[k] for k in ("transport", "path", "request_schema", "response_schema")) == wanted,
                "wire contract")
    core_ids = indexed(core, ("profile",))
    active = [c for c in core if c["disposition"] == "candidate"]
    require(len(core_ids) == 28 and len(active) == 24 and not set(core_ids).intersection(p), "core partition")
    core_pairs = {(c["transport"], c["path"]) for c in active}
    require(len(core_pairs) == 7 and len(core_pairs | {spec[:2] for spec in BINDINGS.values()}
            | {("GET", "/v1/models")}) == 13, "operation count")


def fetch(suffix):
    with urlopen("https://huggingface.co/" + suffix, timeout=30) as reply:
        raw = reply.read(2_000_001)
    require(len(raw) <= 2_000_000, "oversized metadata")
    return json.loads(raw)


def online(revisions):
    for record in revisions:
        pid = record["profile"]
        repo, sha, component = PINS[pid]
        data = fetch(f"api/models/{repo}/revision/{sha}")
        require(data["sha"] == sha and data["id"] == repo, "public identity")
        card = data["cardData"]
        label = card.get("license_name") if card["license"] == "other" else card["license"]
        require(label == record["license_label"] and data["gated"] in (False, "auto", "manual")
                and bool(data["gated"]) == (record["access"] == "gated"), "public label or gate changed")
        files = {f["rfilename"] for f in data["siblings"]}
        suffix = "FL2VA/model_index.json" if pid == "V02" else "model_index.json"
        require(suffix in files, "absent component")
        if pid != "V02":
            require(data["config"]["diffusers"]["_class_name"] == component, "pipeline")
        if pid in ("I02", "V02"):
            cfg = fetch(f"{repo}/raw/{sha}/{suffix}")
            if pid == "I02":
                require(cfg["_class_name"] == component and cfg["scheduler"][1] == "FlowMatchEulerDiscreteScheduler"
                        and cfg["text_encoder"][1] == "Qwen2_5_VLForConditionalGeneration"
                        and cfg["vae"][1] == "AutoencoderKLQwenImage", "image configuration")
            else:
                h3 = cfg["_minimax_h3"]
                require(cfg["_class_name"] == "MiniMaxH3Pipeline" and h3["partition"] == "fl2va"
                        and "t2va" in h3["tasks"] and cfg["video_vae"][1] == "MiniMaxH3VideoVAE"
                        and cfg["audio_vae"][1] == "MiniMaxH3AudioVAE", "clip configuration")
        print("PASS  metadata", pid, repo, sha, component, label, record["access"])


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--online", action="store_true", help="recheck public labels and candidate configurations")
    args = parser.parse_args()
    inputs = [table(k) for k in HEADERS]
    validate(*inputs)
    changes = [
        (1, "V02", "component", "Ref2VA", "identity"), (1, "I02", "revision", "0"*40, "identity"),
        (1, "V02", "license_label", "apache-2.0", "rights"), (1, "I01", "access", "public_metadata", "rights"),
        (1, "I02", "rights_review", "approved", "rights"), (1, "I01", "role", "candidate", "role"),
        (0, "I02", "candidate", "Qwen/Qwen-Image-Edit", "role"), (0, "V02", "task", "image", "task"),
        (0, "V02", "b300_performance", "passed", "unverified qualification"),
        (2, "cancel", "transport", "DELETE", "wire contract"), (2, "content", "path", "/v1/videos", "wire contract"),
        (2, "submit", "response_schema", "video.mp4.v1", "wire contract"),
        (2, "generate", "profile", "I01", "operations"), (2, "content", "action", "cancel", "duplicate"),
    ]
    for pos, key, column, replacement, cause in changes:
        mutated = deepcopy(inputs)
        row = next(r for r in mutated[pos] if r[("id", "profile", "action")[pos]] == key)
        row[column] = replacement
        try:
            validate(*mutated)
        except ValueError as exc:
            require(str(exc) == cause, ("unexpected rejection", str(exc), cause))
        else:
            raise ValueError(("mutation accepted", key, column))
    if args.online:
        online(inputs[1])
    print(f"PASS  4 visual revisions, 5 bindings, 13 method/path pairs including discovery, {len(changes)} mutations rejected. No activation.")


if __name__ == "__main__":
    main()
