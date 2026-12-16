#!/usr/bin/env python3
"""Check the frozen export table locally. --online regenerates metadata and compares it."""
import argparse
import csv
from hashlib import sha1, sha256
import json
from math import prod
from pathlib import Path
import re
from urllib.request import Request, urlopen

FLEET = Path(__file__).resolve().parents[1] / "models" / "fleet"
HF = "https://huggingface.co"
SHA = re.compile(r"[0-9a-f]{64}")
WIDTH = {"F32": 4, "BF16": 2, "F8_E4M3": 1, "F8_E8M0": 1, "I8": 1, "U8": 1}
SINGLE = "model.safetensors"


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def unique(items):
    result = {}
    for key, value in items:
        check(key not in result, f"duplicate key {key}")
        result[key] = value
    return result


def digest(rows):
    return sha256(json.dumps(sorted(rows), separators=(",", ":")).encode("ascii")).hexdigest()


def read(url, cap, start=None, size=None):
    headers = {"Accept-Encoding": "identity"}
    if start is not None:
        end = start + cap - 1
        headers["Range"] = f"bytes={start}-{end}"
    with urlopen(Request(url, headers=headers), timeout=120) as r:
        if start is not None:
            check(r.status == 206 and r.headers.get("Content-Range") == f"bytes {start}-{end}/{size}",
                  "header range not honored")
        check(int(r.headers.get("Content-Length", 0)) <= cap, "oversize response")
        data = r.read(cap if start is not None else cap + 1)
        check(len(data) == cap if start is not None else len(data) <= cap, "invalid response length")
        return data


def fetch_header(url, size):
    length = int.from_bytes(read(url, 8, 0, size), "little")
    check(2 <= length <= min(4 << 20, size - 8), "invalid header length")
    return read(url, length, 8, size)


def parse_header(data, size):
    fields = json.loads(data, object_pairs_hook=unique)
    fields.pop("__metadata__", None)
    cursor = 0
    for name, entry in sorted(fields.items(), key=lambda pair: pair[1]["data_offsets"]):
        lo, hi = entry["data_offsets"]
        shape = entry["shape"]
        check(type(lo) is int and type(hi) is int, f"bad offsets {name}")
        check(isinstance(shape, list) and all(type(n) is int and n >= 0 for n in shape),
              f"bad shape {name}")
        check(lo == cursor and hi - lo == prod(shape) * WIDTH[entry["dtype"]], f"bad span {name}")
        cursor = hi
    check(cursor + len(data) + 8 == size, "header extents differ from published size")
    return fields


def audit(row, source, samples, files, index, headers):
    if source == SINGLE:
        weight_map = dict.fromkeys(parse_header(headers[SINGLE], files[SINGLE]["size"]), SINGLE)
        index = headers[SINGLE]
    else:
        info = files[source]
        check(info["size"] == len(index), "index length mismatch")
        if "lfs" in info:
            check(sha256(index).hexdigest() == info["lfs"]["sha256"], "index SHA-256 mismatch")
        else:
            blob = f"blob {len(index)}\0".encode() + index
            check(sha1(blob).hexdigest() == info["blobId"], "index Git blob mismatch")
        weight_map = json.loads(index, object_pairs_hook=unique)["weight_map"]
    selected = set(weight_map.values())
    manifest = []
    for path in selected:
        check(path.endswith(".safetensors"), "bad shard suffix")
        f = files[path]
        check(f["size"] == f["lfs"]["size"] and SHA.fullmatch(f["lfs"]["sha256"]), path)
        manifest.append((path, f["size"], f["lfs"]["sha256"]))
    check(samples and set(samples) <= selected, "sample not in export")
    seen, extra, hashes = set(), set(), []
    for path in samples:
        data = headers[path]
        names = parse_header(data, files[path]["size"]).keys()
        check(not seen.intersection(names), "duplicate sampled tensor")
        seen.update(names)
        expected = {key for key, target in weight_map.items() if target == path}
        check(expected <= names, f"listed tensor absent from {path}")
        check(not (names - expected).intersection(weight_map), f"misassigned tensor in {path}")
        extra.update(names - expected)
        hashes.append((path, sha256(data).hexdigest()))
    check(all(k.endswith(".weight_scale") and k[:-6] in seen for k in extra), "unclassified extra key")
    name = row["repository"]
    rev = row["observed_tree_commit"]
    result = [row["id"], f"{HF}/{name}/blob/{rev}/{source}", sha256(index).hexdigest(),
              len(manifest), sum(x[1] for x in manifest), digest(manifest), len(weight_map),
              *[sum(fragment in key for key in weight_map) for fragment in (".experts.", "vis", "audio", "mtp")],
              " ".join(samples), digest(hashes), len(seen), len(extra)]
    return list(map(str, result))


def remote(row, cases):
    name, rev = row["repository"], row["observed_tree_commit"]
    base = f"{HF}/{name}/resolve/{rev}/"
    tree = json.loads(read(f"{HF}/api/models/{name}/revision/{rev}?blobs=true", 4 << 20))
    check(tree["sha"] == rev and tree["id"] == name, "different revision")
    files = unique((v["rfilename"], v) for v in tree["siblings"])
    sources = sorted(k for k in files if k.endswith(".safetensors.index.json")) or [SINGLE]
    check(sources == sorted(c["source"].split("/")[-1] for c in cases), "different export set")
    for record in cases:
        source = record["source"].split("/")[-1]
        samples = record["header_files"].split()
        check(all(f in files and f.endswith(".safetensors") for f in samples), "unknown header")
        headers = {p: fetch_header(base + p, files[p]["size"]) for p in samples}
        index = None if source == SINGLE else read(base + source, 75 << 20)
        computed = audit(row, source, samples, files, index, headers)
        check(computed == list(record.values()), f"metadata mismatch {name} {source}")
        print(f"PASS metadata {name} {source}", flush=True)


def table(file):
    with (FLEET / file).open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--online", action="store_true", help="compare with pinned public metadata")
    args = parser.parse_args()
    rows = unique((r["id"], r) for r in table("checkpoints.csv"))
    cases = table("weight-inventory.csv")
    check(len(cases) == 25 and set(rows) == {f"{i:02}" for i in range(1, 24)}, "fleet coverage")
    unique(((c["id"], c["source"]), c) for c in cases)
    check(sum(len(c['header_files'].split()) for c in cases) == 43, 'header count')
    first = {}
    for key, row in rows.items():
        group = [c for c in cases if c["id"] == key]
        check(len(group) == (2 if key in {"16", "17"} else 1), f"export count {key}")
        first[key] = group[0]
        for c in group:
            base = f"{HF}/{row['repository']}/blob/{row['observed_tree_commit']}/"
            check(c["source"].startswith(base) and c["source"][len(base):] in
                  {SINGLE, SINGLE + ".index.json", "consolidated.safetensors.index.json"}, "source pin")
            check(all(SHA.fullmatch(v) for k, v in c.items() if k.endswith("sha256")), "digest")
            sampled = c["header_files"].split()
            check(0 < len(set(sampled)) == len(sampled) <= int(c["shards"]), "header scope")
            check(int(c["extra_weight_scales"]) == (410 if key == "21" else 0), "index drift")
            known = int(c["header_keys"]) - int(c["extra_weight_scales"])
            check(0 < known <= int(c["keys"]) and
                  (known == int(c["keys"])) == (len(sampled) == int(c["shards"])), "coverage")
        if args.online:
            remote(row, group)
    check(all(int(c["bytes"]) > 0 for c in cases), "missing file sizes")
    complete = {c['id'] for c in cases if len(c['header_files'].split()) == int(c['shards'])}
    check(complete == {'13', '14', '20', '21'}, 'changed full header coverage')
    check((first['21']['keys'], first['21']['header_keys']) == ('1188', '1598'), 'row 21 changed')
    check(first["01"]["metadata_sha256"] == first["02"]["metadata_sha256"], "index identity")
    for a, b, same in [("01", "02", False), ("05", "06", True), ("09", "10", True)]:
        check((first[a]["lfs_manifest_sha256"] == first[b]["lfs_manifest_sha256"]) == same,
              f"shard identity {a} {b}")
    fixture = b'{"a":{"dtype":"BF16","shape":[2],"data_offsets":[0,4]}}'
    size = 8 + len(fixture) + 4
    check("a" in parse_header(fixture, size), "positive header control")
    for damaged in (fixture.replace(b"[0,4]", b"[1,4]"), fixture.replace(b"[2]", b"[3]"),
                    fixture.replace(b"[0,4]", b"[false,4]")):
        try:
            parse_header(damaged, size)
        except ValueError as exc:
            check(str(exc) in {'bad span a', 'bad offsets a'}, 'wrong header rejection')
        else:
            raise ValueError("invalid span passed")
    print("PASS 23 pins, 25 export records, 43 header samples and span controls. Row 21 on hold.")


if __name__ == "__main__":
    main()
