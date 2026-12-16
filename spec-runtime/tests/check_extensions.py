#!/usr/bin/env python3
"""Independent, bounded design checks. No external packages or device runtime."""
import argparse
from bisect import bisect_left
import csv
from fractions import Fraction
from itertools import accumulate, permutations, product
import os
from pathlib import Path
import shlex
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def require(condition, detail):
    if not condition:
        raise ValueError(detail)


def table(name):
    with (ROOT / name).open(encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream))
    require(rows and all(None not in row and None not in row.values() for row in rows), name)
    return rows


def graph(rows, optional):
    # Compare declared imports with an independent design policy by module role.
    direct, roles, paths, files = {}, {}, set(), {}
    for r in rows:
        k, d = r["target"], r["directory"]
        require(k.startswith("sr_") and k.isidentifier() and k not in direct, f"invalid target {k}")
        require(d not in paths and all(v.strip() for f,v in r.items() if f != "allowed_direct"),
                f"duplicate directory or incomplete module {k}")
        paths.add(d)
        proposed = r["proposed_files"].split()
        for path in [d, *proposed]:
            require("\\" not in path and not {".", "..", ""}.intersection(path.split("/")), path)
        for file in proposed:
            full = d + "/" + file
            require(full not in files, f"duplicate file {full}")
            files[full] = k
        deps = r["allowed_direct"].split()
        require(len(deps) == len(set(deps)), f"duplicate import {k}")
        direct[k] = set(deps)
        roles.setdefault(r["domain"], set()).add(k)

    require(files.get("include/sr/abi/provider.h") == "sr_abi", "provider bootstrap header")
    if optional:
        direct["sr_serve"].add("sr_visual")
        direct["sr_inspect"].update(("sr_model_flux", "sr_model_wan", "sr_model_qwen_image", "sr_model_minimax_h3"))

    closure = {}
    def walk(k, stack):
        require(k in direct and k not in stack, f"unknown or cyclic import {k}")
        if k not in closure:
            reach = {k}
            for dst in direct[k]:
                reach.update(walk(dst, stack | {k}))
            closure[k] = reach
        return closure[k]

    for k in direct:
        walk(k, set())

    def names(group):
        return {"sr_" + s for s in group.split()}

    def check(group, imports):
        for k in group:
            require(k in direct, f"missing module {k}")
            require(direct[k] == imports, f"{k} changed imports {sorted(direct[k] ^ imports)}")

    # The service selects task and processor routines. Only the inspector sees readers.
    # No provider, collective or ABI declaration imports any C++ host module.
    fixed = {
        "base abi": "",
        "math layout work oracle": "base",
        "contract policy state transport": "base work",
        "artifact": "base math",
        "plan": "base math layout work contract",
        "edges flow study": "base work contract",
        "replica": "base work layout policy state transport",
        "rank": "base work layout transport abi",
        "cuda hip nccl rccl": "abi",
        "rank_cuda": "rank cuda nccl",
        "rank_hip": "rank hip rccl",
        "supervise": "transport",
        "check": "base work contract oracle state policy flow replica rank transport",
    }
    for owners, deps in fixed.items():
        check(names(owners), names(deps))
    tasks, readers, processors = (roles.get(d, set()) for d in ("task", "reader", "processor"))
    check(tasks, names("base work contract"))
    check(readers, names("base math artifact"))
    check(processors, names("base work"))
    check({"sr_inspect"}, readers | names("artifact plan math contract layout work"))
    check({"sr_serve"}, tasks | processors | names("base work contract layout flow replica transport edges"))
    covered = names(" ".join(fixed) + " serve inspect") | readers | tasks | processors
    require(covered == set(direct), f"unclassified modules {sorted(set(direct) - covered)}")
    for d in ("base", "math", "layout", "work", "contract", "transport", "rank", "abi"):
        require(roles.get(d) == {"sr_" + d}, f"incorrect {d} ownership")
    for d, group in [("root", "inspect serve supervise rank_cuda rank_hip"),
                     ("test", "oracle study check"), ("edge", "edges"),
                     ("control", "policy state flow replica"), ("load", "artifact plan"),
                     ("cuda", "cuda nccl"), ("hip", "hip rccl")]:
        require(roles.get(d) == names(group), f"incorrect {d} ownership")
    for k, deps in closure.items():
        require(k in roles["test"] or not deps & roles["test"], f"{k} imports tests")
        require(k == "sr_inspect" or not (deps - {k}) & readers, f"{k} reaches reader")
    return (len(direct), sum(map(len, direct.values())), sum(len(v)-1 for v in closure.values()),
            *(len(closure["sr_"+k]) for k in ("serve","inspect","rank_cuda","rank_hip","policy")))


def modules():
    base = table("architecture/modules.csv")
    extra = table("architecture/visual-modules.csv")
    for optional, rows in [(False, base), (True, base+extra)]:
        actual = graph(rows, optional)
        expected = (54,179,196,20,26,9,9,3) if optional else (49,159,176,19,22,9,9,3)
        require(actual == expected, actual)
        print("PASS graph targets, direct, reachable, service, inspector, CUDA, HIP, policy", actual)
    bad = [("policy","ocr"), ("flow","model_qwen"), ("serve","math"), ("rank","speech"),
           ("model_glm","cuda"), ("rank_hip","nccl"), ("inspect","hip"), ("edges","replica"),
           ("serve","oracle"), ("base","work"), ("serve","missing"), ("audio","embedding"),
           ("model_qwen_image","model_qwen"), ("model_minimax_h3","cuda"),
           ("visual","cuda"), ("model_flux","model_wan"), ("serve","model_wan"),
           ("flow","replica"), ("replica","flow"), ("visual","speech"), ("inspect","visual"), ("rank_cuda","rccl")]
    # Each substitution also preserves total reachability and all reported root sizes.
    swaps = [("plan","layout","artifact"), ("state","work","layout"),
             ("replica","transport","contract"), ("oracle","base","abi"),
             ("check","base","layout"), ("study","contract","math"),
             ("serve","work","state"), ("inspect","layout","base")]
    for owner, old, new in [(a, None, b) for a,b in bad] + swaps:
        changed = [dict(r) for r in base + extra]
        row = next(r for r in changed if r["target"] == "sr_"+owner)
        deps = row["allowed_direct"].split()
        if old is not None:
            deps.remove("sr_"+old)
        deps.append("sr_"+new)
        row["allowed_direct"] = " ".join(deps)
        try:
            graph(changed, True)
        except ValueError as exc:
            require("changed imports" in str(exc) or "unknown or cyclic" in str(exc), exc)
            continue
        raise ValueError((owner, old, new))
    print("PASS", len(bad), "bad imports and", len(swaps), "count-preserving swaps refused")
    profile_bindings(base, extra, table("bench/task-profiles.csv"), table("bench/visual-profiles.csv"))


def profile_bindings(base, extra, original, visual):
    """Check proposed role bindings. A row is a test obligation, never an activation."""
    fleet = table("models/fleet/checkpoints.csv")
    groups = {}
    for c in fleet:
        groups.setdefault(c["group"], set()).add(c["id"])
    require(len(fleet) == len({r["id"] for r in fleet}) == 23, "fleet IDs")
    order = "Q38 G53F G53 D41 Q4 MS MM ML GE K31 INK".split()
    families = "qwen glm glm deepseek qwen mistral mistral mistral gemma kimi inkling".split()
    require(set(order) == set(groups), "text recipe inventory")
    # Independent route oracle. Generated text must cover each full recipe.
    expected = {}
    for i, (g, family) in enumerate(zip(order, families), 1):
        expected[f"G{i:02}"] = ("generation", "generation", family, " ".join(sorted(groups[g])))
    for prefix, task, readers in (
            ("E", "embedding", "qwen bge colpali qwen qwen"),
            ("S", "speech", "whisper wav2vec2 fastconformer unbound"),
            ("O", "ocr", "ppocr paddleocr_vl qwen")):
        for i, reader in enumerate(readers.split(), 1):
            pid = f"{prefix}{i:02}"
            chain = ("multimodal " if pid in {"E03", "E04", "O02", "O03"} else "") + task
            expected[pid] = ("ranking" if pid == "E05" else task, chain, reader, "external")
    for i, (reader, rows) in enumerate((("gemma","20 21"), ("qwen","12"), ("glm","09 10 11"), ("inkling","23")), 1):
        expected[f"M{i:02}"] = ("multimodal", "multimodal generation", reader, rows)
    expected["X01"] = ("composed","ocr embedding","ppocr qwen","composed")
    expected["I01"] = ("image","visual","flux","external")
    expected["V01"] = ("video","visual","wan","external")
    expected["I02"] = ("image","visual","qwen_image","external")
    expected["V02"] = ("video","visual","minimax_h3","external")
    opt = {"I01", "V01", "I02", "V02"}
    manifest = {r["target"]:r for r in base + extra}
    service = set(manifest["sr_serve"]["allowed_direct"].split()) | {"sr_visual"}
    inspector = set(manifest["sr_inspect"]["allowed_direct"].split()) | {"sr_model_flux","sr_model_wan",
        "sr_model_qwen_image","sr_model_minimax_h3"}

    # External names cannot authorize execution. Guard the identity of each test
    # fixture independently so changing a name cannot silently change its route.
    external = {
        "E01": "Qwen/Qwen3-Embedding-0.6B", "E02": "BAAI/bge-m3",
        "E03": "vidore/colpali-v1.3", "E04": "Qwen/Qwen3-VL-Embedding-2B",
        "E05": "Qwen/Qwen3-Reranker-0.6B", "S01": "openai/whisper-large-v3-turbo",
        "S02": "facebook/wav2vec2-base-960h", "S03": "nvidia/nemotron-speech-streaming-en-0.6b",
        "S04": "nvidia/parakeet-tdt-0.6b-v3", "O01": "PP-OCRv5 mobile detector and recognizer",
        "O02": "PP-DocLayoutV4 and PaddleOCR-VL-1.8", "O03": "OvisOCR2", "X01": "O01 then E01",
        "I02": "Qwen/Qwen-Image", "V02": "MiniMaxAI/MiniMax-H3",
        "I01": "black-forest-labs/FLUX.1-schnell", "V01": "Wan-AI/Wan2.1-T2V-1.3B-Diffusers",
    }

    def validate(rows):
        actual = {r["id"]:r for r in rows}
        require(len(rows) == len(actual) and set(actual) == set(expected), "profile IDs")
        assigned = []
        for pid, (task, chain, readers, checkpoints) in expected.items():
            r = actual[pid]
            if pid in external:
                label = external[pid]
            else:
                ids = checkpoints.split()
                label = "row " + ids[0] if len(ids) == 1 else "rows " + ids[0] + "-" + ids[-1]
                require(ids == [f"{i:02}" for i in range(int(ids[0]), int(ids[-1])+1)],
                        pid+" non-contiguous row label")
            require(r["candidate"] == label, pid+" changed candidate")
            if pid.startswith("G"):
                assigned.extend(r["checkpoint_ids"].split())
                require(r["inputs"] == "text", pid+" non-text baseline")
            owners = ["sr_"+k for k in chain.split()]
            targets = [k if k == "unbound" else "sr_model_"+k for k in readers.split()]
            mode = "native_candidate"
            if pid in ("I01", "V01", "S04", "O02"):
                mode = "specialist_reference"
            elif pid in ("I02", "V02"):
                mode = "service_candidate"
            elif pid == "X01":
                mode = "composed"
            require((r["task"],r["checkpoint_ids"],r["mode"]) == (task,checkpoints,mode), pid+" binding")
            require(r["owner_chain"].split() == owners and r["reader_targets"].split() == targets,
                    pid+" route")
            require(all(k in service and manifest[k]["domain"] == "task" for k in owners), pid+" service")
            require(all(k in inspector and manifest[k]["domain"] == "reader"
                        for k in targets if k != "unbound"), pid+" inspector")
            for column in ("candidate","inputs","first_required_output","negative_case","missing_contract"):
                require(r[column].strip(), pid+" empty "+column)
            for device in ("b300", "mi355x"):
                require(r[device+"_correctness"] == "untested" and
                        r[device+"_performance"] == "unmeasured", pid+" unreviewed qualification")

        require(sorted(assigned) == [f"{i:02}" for i in range(1,24)], "generation partition")

    require({r["id"] for r in visual} == opt, "visual separation")
    all_rows = original + visual
    validate(all_rows)
    faults = [("E01","candidate","Qwen/Qwen3-Reranker-0.6B"), ("M02","candidate","row 15"),
              ("G01","checkpoint_ids","12 13 14 15"), ("S04","mode","native_candidate"),
              ("G04","checkpoint_ids","01 02 03"), ("G07","reader_targets","sr_model_glm"),
              ("M03","owner_chain","sr_multimodal"), ("O02","mode","native_candidate"),
              ("S04","reader_targets","sr_model_fastconformer"), ("E05","owner_chain","sr_generation"),
              ("X01","owner_chain","sr_embedding sr_ocr"), ("V01","b300_correctness","passed"),
              ("I02","reader_targets","sr_model_qwen"), ("V02","mode","specialist_reference"),
              ("V02","candidate","MiniMaxAI/MiniMax-H3-Image")]
    for pid, key, wrong in faults:
        changed = [dict(r, **{key:wrong}) if r["id"] == pid else r for r in all_rows]
        try:
            validate(changed)
        except ValueError as exc:
            require(str(exc).startswith(pid+" "), (pid, str(exc)))
        else:
            raise ValueError(f"{pid} accepted {key}={wrong}")
    print("PASS", len(original), "base and", len(visual), "visual profiles,",
          len(fleet), "generation obligations,", len(faults), "misbindings rejected")


def scheduled():
    # One 16-step job, one foreground arrival. All times are invented integer ticks.
    for group, tiles in product((1,2,4,8,16), (1,5)):
        lengths = [1+4*group]*(16//group) + ([21] if tiles == 1 else [5]*5)
        boundaries = [0, *accumulate(lengths)]
        base = boundaries[-1]
        ok_fg, ok_bg, both, worst, delay = 0,0,0,0,0
        for arrival in range(106):
            i = bisect_left(boundaries, arrival)
            start = boundaries[i] if i < len(boundaries) else arrival
            response = start - arrival + 4
            finish = base + (5 if start < base else 0)
            ok_fg += response <= 12
            ok_bg += finish <= 106
            both += response <= 12 and finish <= 106
            worst = max(worst, response)
            delay += response-4
        yield [group, tiles, base, worst, delay, ok_fg, ok_bg, both]


def scheduling():
    expected = [[int(v) for v in r.values()] for r in table("bench/evidence/yields.csv")]
    rows = list(scheduled())
    require(expected == rows, rows)
    # Countercheck by summing disjoint deadline-failing residues for each whole interval.
    for group, tiles, base, worst, delay, fg, bg, both in rows:
        sizes = [4*group+1]*(16//group) + ([21] if tiles == 1 else [5]*5)
        require(sum(sizes) == base <= 106, base)
        misses = sum(max(0, length-9) for length in sizes)
        require(106-fg == misses and max(sizes)+3 == worst, (fg, worst))
        require(delay == sum(length*(length-1)//2 for length in sizes), delay)
    require([r[:2] for r in rows if r[-1] == 106] == [[2,5]], "unique robust choice")
    # Repeat at half-tick resolution. An integer-only guard can give false confidence.
    def misses(lengths):
        cuts = [0, *accumulate(lengths)]
        bad_fg, bad_bg = 0,0
        for n in range(212):
            a = Fraction(n,2)
            launch = next((t for t in cuts if t >= a), a)
            bad_fg += launch-a+4 > 12
            bad_bg += cuts[-1] + (5 if launch < cuts[-1] else 0) > 106
        return bad_fg,bad_bg
    for group, tiles, *_ in rows:
        lengths = [1+4*group]*(16//group) + ([21] if tiles == 1 else [5]*5)
        f,b = misses(lengths)
        require(f == sum(max(0,2*(s-8)-1) for s in lengths), (f,b))
        require(f+b > 0, "half-tick counterexample missing")
        if (group,tiles) == (2,5):
            require((f,b) == (8,0), "borderline")
    require(misses([Fraction(19,4)]*16 + [5]*5) == (0,0), "sensitivity")
    print("PASS 1060 integer, 2120 half-tick cases and 212 sensitivity cases")


def coverage():
    # Frozen media occurrence tuples. Reuse an identical payload at two distinct positions.
    expected = ((0,"A",0,3), (1,"A",3,6), (2,"B",6,9))
    alternatives = list(expected) + [(0,"A",0,2), (1,"NULL",3,6), (2,"A",6,9)]
    total, length_only, exact = 0,0,0
    for n in range(5):
        for actual in product(alternatives, repeat=n):
            total += 1
            length_only += len(actual) == 3
            # This profile promises canonical processor order. A prevalidated inverse
            # permutation must be applied before this check if the backend rebatches.
            curs = 0
            ok = True
            for ordinal, digest, lo, hi in actual:
                if not (ordinal == curs < 3 and digest == "AAB"[curs] and
                        lo == 3*curs and hi-lo == 3):
                    ok = False
                    break
                curs += 1
            ok = ok and curs == 3
            require(ok == (actual == expected), actual)
            exact += ok
    require((total,length_only,exact) == (1555,216,1), "coverage")
    print("PASS 1555 input traces, 215 false accepts by length alone")


def arithmetic():
    require(44*(3*3072+48*64*128)*2 == 35414016, "SSM bytes")
    require(2*80*8*128*2*32768 == 10*(1<<30), "KV bytes")
    require(21*90*160*16*2 == 9676800, "latent")
    full, tile = 81*720*1280*128*2, 17*256*256*128*2
    require((full,tile) == (19110297600,285212672), "tile")
    require(16*21*60*104*4 == 8386560 and 81*480*832*3 == 97044480, "V01")
    require(3728270*1152 == 2**32-256 and 237000*1152*16 > 2**32, "cache offset")
    require(4*2*1500*1280*2 == 30720000, "turbo cross memory")
    states = [(Fraction(x+m,2), Fraction(x+m,2)-Fraction(m,4)) for x,m in [(2,0),(0,2)]]
    require(states == [(1,1),(1,Fraction(1,2))], "warmup")
    print("PASS shape, offset and solver examples")


def fork_shapes():
    # Compare one interleaved plane against pooled 64-token slots. KiB units.
    def retained(b, f, a, streams, stride, unit):
        whole, tail = divmod(b*stride, unit)
        n = whole + (tail != 0) + f*((tail+a*stride+unit-1)//unit)
        return streams*unit*n, streams*f*tail
    layouts = ((20,1,2048), (1,20,2048), (1,20,1280))
    require([retained(2051,2,1,*v)[0] for v in layouts] ==
            [163840,47104,44800], "fork worked example")
    counts = [0,0,0]
    for b,f,a in product(range(4097), (1,2,8), (1,4,64)):
        packed = retained(b,f,a,*layouts[1])[0]
        pooled = retained(b,f,a,*layouts[2])[0]
        require(pooled == 1280*((b+63)//64 + f*((b%64+a+63)//64)), "slots")
        counts[0 if packed < pooled else 1 if packed == pooled else 2] += 1
    require(counts == [2624,920,33329], counts)
    magnitudes = (0,Fraction(1,2),1,Fraction(3,2),2,3,4,6)
    require(all(v * Fraction(2)**e != Fraction(5,4)
                for v,e in product(magnitudes,range(-127,128))), "E2M1 times E8M0")
    print("PASS 36873 fork shapes and 2040 scale pairs")


def probe_layout(cc, cxx):
    # Compile only the two reviewed C fragments in the local ABI proposal.
    text = (ROOT / "runtime/providers/binary-contract.md").read_text(encoding="utf-8")
    fence = chr(96)*3
    parts = text.split(fence + "c\n")[1:]
    require(len(parts) == 2, "expected two reviewed C blocks")
    source = "\n".join(p.split(fence)[0] for p in parts)
    compilers = []
    for driver, lang, std in ((cc,"c","c11"),(cxx,"c++","c++23")):
        base = [driver, "-x",lang,"-std="+std,"-Wall","-Wextra","-pedantic-errors","-Werror"]
        compilers.append(base)
        for extra in [[], ["-fshort-enums"]]:
            subprocess.run([*base,"-fsyntax-only",*extra,"-"],input=source,text=True,check=True)
        result = subprocess.run([*base,"-fsyntax-only","-fpack-struct=1","-"],input=source,text=True,
                                capture_output=True)
        require(result.returncode != 0 and "alignment" in result.stderr, result.stderr)
        print("PASS", std, "normal and short enums. Packed alignment refused.")

    # Synthetic linked translation units. Each specimen is backed by a full object,
    # including malformed byte counts. No core, extension or device call is made.
    source += """
#ifdef __cplusplus
extern "C"
#endif
void select_case(unsigned);
"""
    provider = source + """
static unsigned which;
void select_case(unsigned i) { which = i; }
int32_t sr_provider_query_v1(uint64_t host, uint64_t needs, const struct sr_offer_v1 **out) {
    static const uint32_t marker = 0;
#define OFFER(n,m,p,h,r) {n,m,7,p,h,&marker,sizeof(marker),r,0}
    static const struct sr_offer_v1 offers[] = {
        OFFER(48,1,UINT64_MAX,1,0), OFFER(47,1,2,1,0), OFFER(49,1,2,1,0),
        OFFER(48,2,2,1,0), OFFER(48,1,2,1,1), OFFER(48,1,1,1,0), OFFER(48,1,2,4,0)
    };
    if (!out || *out || host != 1 || needs != 2) return -1;
    if (which == 7) return -2;
    if (which < sizeof(offers)/sizeof(offers[0])) *out = &offers[which];
    return 0;
}
"""
    host = source + """
int main(void) {
    const uint64_t host = 1, needs = 2;
    for (unsigned i = 0; i < 9; ++i) {
        select_case(i);
        const struct sr_offer_v1 *p = 0;
        int32_t rc = sr_provider_query_v1(host, needs, &p);
        if (rc != (i == 7 ? -2 : 0) || (p == 0) != (i >= 7)) return 1;
        int ok = !rc && p && p->bytes == sizeof(*p) && p->major == 1 &&
            !p->reserved && !(needs & ~p->provides) && !(p->needs_host & ~host);
        if (ok != (i == 0)) return 2;
    }
    return 0;
}
"""
    with tempfile.TemporaryDirectory() as work:
        for index in (0,1):
            objs = []
            for n, body in enumerate((host, provider)):
                obj = str(Path(work) / f"{n}.o")
                cmd = [*compilers[index ^ n], *(["-fshort-enums"] if n else []), "-c", "-o",obj,"-"]
                subprocess.run(cmd,input=body,text=True,check=True)
                objs.append(obj)
            exe = str(Path(work) / "query")
            subprocess.run([cxx,*objs,"-o",exe],check=True)
            subprocess.run([exe],check=True)
    print("PASS C11 and C++23 bootstrap in both directions, nine host cases each")


def transfers(cxx, sanitizers):
    orders = ["".join(s) for s in permutations("XWDPHR")
              if s.index("W") < s.index("D") < s.index("H") and s.index("W") < s.index("P")]
    def first(s, needed):
        return max(s.index(c) for c in needed)+1
    counts = [len(orders)] + [sum(first(s, needed)<6 for s in orders)
                              for needed in ("XWDPR","X","XWDH")]
    require(counts == [90,40,75,35], counts)
    expected = "PASS transfer orders=%d alias_wrong=%d cancel_wrong=%d copy_out_first=%d" % tuple(counts)
    flags = [["-O3","-DNDEBUG"]]
    if sanitizers:
        print("ASAN_OPTIONS", os.environ.get("ASAN_OPTIONS","(default)"))
        flags.append(["-O1","-g","-fno-omit-frame-pointer","-fsanitize=address,undefined",
                      "-fno-sanitize-recover=all"])
    with tempfile.TemporaryDirectory() as d:
        for mode in flags:
            exe = str(Path(d)/"handoff")
            cmd = [cxx,"-std=c++23","-Wall","-Wextra","-Wpedantic","-Wconversion","-Werror",
                   "-D_GLIBCXX_ASSERTIONS",*mode,str(ROOT/"tests/conformance/transfer_contracts.cpp"),"-o",exe]
            print(shlex.join(cmd), flush=True)
            subprocess.run(cmd, check=True)
            out = subprocess.check_output([exe], text=True).strip()
            require(out == expected, out)
            print(out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--abi", action="store_true", help="probe Linux x86-64 ABI layout with GCC")
    parser.add_argument("--cc", default=os.environ.get("CC","gcc"))
    parser.add_argument("--cxx", default=os.environ.get("CXX","g++"))
    parser.add_argument("--sanitizers", action="store_true")
    args = parser.parse_args()
    modules()
    scheduling()
    coverage()
    arithmetic()
    fork_shapes()
    if args.abi:
        probe_layout(args.cc, args.cxx)
    transfers(args.cxx, args.sanitizers)
