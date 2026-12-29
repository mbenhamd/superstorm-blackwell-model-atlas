#!/usr/bin/env python3
"""Executable CPU reference and deterministic test suite for ScaleShift B300 speculative verification.

Validates:
  1. Ragged multi-request row expansion, visible lengths, truncated page tables and graph padding.
  2. Exact (position, query-head) tile coverage for whole-position and flattened packing.
  3. ScaleShift Walk::geom / Walk::tile out-of-order geometry and +1 page-crossing item upper bounds.
  4. Causal visibility with poisoned future keys/NaNs under fixed-max + power-of-two s_P = 2^r scaling.
  5. Partial rejection state advance and adjacent packed V^T E2M1 nibble preservation.
  6. Known tile counts, 36/108/144/288 GiB Qwen3.8-27B NVFP4 traffic, B300 8 TB/s floors, TP GQA
     geometry, and explicit rejection of invalid inputs.

Optional `--scaleshift <path>` checks SHA-256 digests against pinned bosungan/ScaleShift@7bae98d8.
No GPU, CUDA toolkit, PyTorch, or model weights are required.
"""

from __future__ import annotations

import argparse
import hashlib
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

VALID_PAGES = (16, 32, 64)
TILE_SIZE = 128
LOG2_E5M2_MAX = math.log2(57344.0)
LOG2_SV_MAX = math.log2(448.0 / 6.0)
LOG2_SAT_THRESHOLD = LOG2_E5M2_MAX - LOG2_SV_MAX  # ~= 9.5849625
R_MAX = 64

# Pinned file digests from bosungan/ScaleShift commit 7bae98d8a7c114766a1f0fb8e6c2c7aa218e0e3c.
PINNED_SHA256 = {
    "setup.py": "9ec8dce7859a09e2c161fdb7983eed951565c3d9f872f04842a85a6aaf5ab4a0",
    "requirements.txt": "b445ad437ac78fc2063bf086806b0017ab6a154fbfd70984e26717779531b704",
    "python/scaleshift/vllm_backend.py": (
        "2a4331e641bf000e7d2d463efc77ac5be76671abb26258aa8fd78daea88e0aec"
    ),
    "csrc/bindings.cpp": "b8b358de7eb2f06ccbbbeae3c0e7293160d6c6d5bd67e375d9174893716de507",
    "csrc/cache/kv_writer.cu": "fdcf2398c2b88e35847040b911fa969e0a58f0e48e66f84ccce4d5ed5b72cd4b",
    "csrc/decode/runner.cu": "87a853b533a618c7b434f1f7f7f8836949123d08aef416e38f08b87dc2ba07ff",
    "csrc/decode/config.cuh": "0894fe6b8eae168f6c7594a9f7a9867e2413cc7ce23ee442b7eff35a697ce758",
    "csrc/decode/roles/contracts/walk.cuh": (
        "dab28fdde6c0eeeb1d75bf6a5e4097a7a88141463b74cdf45fde92edc7583e97"
    ),
    "csrc/decode/roles/softmax/p_range.cuh": (
        "0d8c19feb95401ce0e8867c41dd054c5e5bcfecab407ee402b49553c54f62430"
    ),
    "csrc/decode/split.cuh": "96309833622729175d9381629888c442c82cc00ab405a843bba2bab4b553cbcf",
}


def check(ok: bool, msg: str) -> None:
    if not ok:
        raise ValueError(msg)


def ceil_div(a: int, b: int) -> int:
    return (a + b - 1) // b


@dataclass(frozen=True)
class ExpandedRow:
    req_idx: int
    local_pos: int
    out_row: int
    visible_len: int
    last_page_idx: int
    block_table: tuple[int, ...]
    is_padding: bool = False


@dataclass(frozen=True)
class TileRow:
    local_pos: int
    local_head: int
    visible_len: int
    out_row: int
    valid: bool = True


@dataclass(frozen=True)
class PackedWorkItem:
    req_idx: int
    tile_rows: int
    last_page_idx: int
    max_visible_len: int
    rows: tuple[TileRow, ...]


@dataclass(frozen=True)
class WalkGeom:
    n_pages: int
    recent_page: int
    leftover_pages: int
    n_full: int
    n_tiles: int
    recent_live: int
    leftover_live: int


def walk_geom(ctx: int, page: int) -> WalkGeom:
    """Mirror scaleshift::Walk::geom from csrc/decode/roles/contracts/walk.cuh."""
    if page not in VALID_PAGES:
        raise ValueError(f"unsupported page size {page}; expected one of {VALID_PAGES}")
    if ctx <= 0:
        raise ValueError(f"ctx must be positive; got {ctx}")
    q_pages = TILE_SIZE // page
    n_pages = ceil_div(ctx, page)
    if n_pages <= q_pages:
        recent_page = 0
        leftover_pages = 0
        n_full = 0
        n_tiles = 1
    else:
        rem = n_pages - q_pages
        leftover_pages = rem % q_pages
        n_full = rem // q_pages
        recent_page = rem
        n_tiles = n_full + (1 if leftover_pages > 0 else 0) + 1
    recent_live = ctx - recent_page * page
    leftover_live = leftover_pages * page
    return WalkGeom(
        n_pages=n_pages,
        recent_page=recent_page,
        leftover_pages=leftover_pages,
        n_full=n_full,
        n_tiles=n_tiles,
        recent_live=recent_live,
        leftover_live=leftover_live,
    )


def walk_tile_order(n_tiles: int) -> list[int]:
    """Mirror scaleshift::Walk::tile bijection (sink 0, recent descending, then middle)."""
    k_init = 2  # Roles::kSoftmaxWarpgroups
    w = min(n_tiles, k_init)
    order: list[int] = []
    for s in range(n_tiles):
        if s == 0:
            order.append(0)
        elif s < w:
            order.append(n_tiles - s)
        else:
            order.append(s - w + 1)
    return order


def tile_key_range(t: int, geom: WalkGeom, page: int) -> tuple[int, int]:
    """Logical key range [start, end) visited by tile index t under Walk::geom."""
    if t == geom.n_tiles - 1:
        start = geom.recent_page * page
        return start, start + geom.recent_live
    if geom.leftover_live > 0 and t == geom.n_full:
        start = geom.n_full * TILE_SIZE
        return start, start + geom.leftover_live
    start = t * TILE_SIZE
    return start, start + TILE_SIZE


def expand_ragged_verify(
    query_start_loc: Sequence[int],
    seq_lens: Sequence[int],
    req_block_tables: Sequence[Sequence[int]],
    page: int,
    table_width: int,
    null_block_id: int = 0,
    graph_pad_rows: int = 0,
) -> list[ExpandedRow]:
    """Expand ragged batch verification metadata using live offsets."""
    if page not in VALID_PAGES:
        raise ValueError(f"unsupported page size {page}")
    num_reqs = len(seq_lens)
    if len(query_start_loc) != num_reqs + 1 or len(req_block_tables) != num_reqs:
        raise ValueError("mismatched batch metadata lengths")
    if graph_pad_rows < 0:
        raise ValueError("graph_pad_rows must be >= 0")

    rows: list[ExpandedRow] = []
    for b in range(num_reqs):
        q = query_start_loc[b + 1] - query_start_loc[b]
        seq_len = seq_lens[b]
        if q <= 0:
            raise ValueError(f"request {b}: non-positive query count q={q}")
        if seq_len < q:
            raise ValueError(f"request {b}: seq_len={seq_len} < q={q}")
        prefix = seq_len - q
        if prefix < 0:
            raise ValueError(f"request {b}: negative prefix {prefix}")
        need_max_pages = ceil_div(seq_len, page)
        if len(req_block_tables[b]) < need_max_pages or table_width < need_max_pages:
            raise ValueError(f"request {b}: block table narrower than {need_max_pages} pages")
        for j in range(q):
            visible = prefix + j + 1
            live_pages = ceil_div(visible, page)
            bt = list(req_block_tables[b][:live_pages]) + [null_block_id] * (
                table_width - live_pages
            )
            rows.append(
                ExpandedRow(
                    req_idx=b,
                    local_pos=j,
                    out_row=query_start_loc[b] + j,
                    visible_len=visible,
                    last_page_idx=(visible - 1) // page,
                    block_table=tuple(bt),
                    is_padding=False,
                )
            )

    null_row = tuple([null_block_id] * table_width)
    for _ in range(graph_pad_rows):
        rows.append(
            ExpandedRow(
                req_idx=-1,
                local_pos=-1,
                out_row=-1,
                visible_len=0,
                last_page_idx=-1,
                block_table=null_row,
                is_padding=True,
            )
        )
    return rows


def pack_verify_items(
    req_idx: int,
    prefix: int,
    q: int,
    out_start: int,
    page: int,
    group_size: int,
    tile_rows: int = 16,
    flatten: bool = False,
) -> list[PackedWorkItem]:
    """Pack causal verification positions into 8- or 16-row ScaleShift work items.

    Splits groups whenever floor((visible - 1) / page) changes so every item retains
    uniform Walk::geom recent/leftover page geometry.
    """
    if page not in VALID_PAGES:
        raise ValueError(f"unsupported page size {page}")
    if tile_rows not in (8, 16):
        raise ValueError(f"tile_rows must be 8 or 16; got {tile_rows}")
    if prefix < 0 or q <= 0:
        raise ValueError(f"invalid prefix={prefix}, q={q}")
    if group_size <= 0 or group_size > tile_rows:
        raise ValueError(f"group_size={group_size} out of bounds for tile_rows={tile_rows}")

    # Split consecutive positions into contiguous same-last-page spans.
    spans: list[tuple[int, list[int]]] = []
    for j in range(q):
        visible = prefix + j + 1
        lp = (visible - 1) // page
        if not spans or spans[-1][0] != lp:
            spans.append((lp, [j]))
        else:
            spans[-1][1].append(j)

    items: list[PackedWorkItem] = []
    for lp, positions in spans:
        if not flatten:
            cap_pos = tile_rows // group_size
            for start in range(0, len(positions), cap_pos):
                chunk = positions[start : start + cap_pos]
                packed: list[TileRow] = []
                for j in chunk:
                    vis = prefix + j + 1
                    for h in range(group_size):
                        packed.append(TileRow(j, h, vis, out_start + j, valid=True))
                while len(packed) < tile_rows:
                    packed.append(TileRow(-1, -1, 0, -1, valid=False))
                items.append(
                    PackedWorkItem(
                        req_idx=req_idx,
                        tile_rows=tile_rows,
                        last_page_idx=lp,
                        max_visible_len=prefix + chunk[-1] + 1,
                        rows=tuple(packed),
                    )
                )
        else:
            flat_rows = [
                TileRow(j, h, prefix + j + 1, out_start + j, valid=True)
                for j in positions
                for h in range(group_size)
            ]
            for start in range(0, len(flat_rows), tile_rows):
                chunk = list(flat_rows[start : start + tile_rows])
                max_vis = max(r.visible_len for r in chunk)
                while len(chunk) < tile_rows:
                    chunk.append(TileRow(-1, -1, 0, -1, valid=False))
                items.append(
                    PackedWorkItem(
                        req_idx=req_idx,
                        tile_rows=tile_rows,
                        last_page_idx=lp,
                        max_visible_len=max_vis,
                        rows=tuple(chunk),
                    )
                )
    return items


def scaleshift_tile_attention(
    scores_by_row: Sequence[Sequence[float]],
    values_by_key: Sequence[float],
    v_scales_by_key: Sequence[float],
    visible_lens: Sequence[int],
    valid_mask: Sequence[bool],
    max_visible_len: int,
    page: int,
) -> list[float]:
    """Scalar reference of ScaleShift's out-of-order Walk + fixed-max + s_P=2^r attention.

    Masks k >= visible_len[r] BEFORE fix_max, exp2 and P-range votes so poisoned future
    scores or NaNs cannot leak into earlier speculative positions.
    """
    n_rows = len(scores_by_row)
    if max_visible_len == 0:
        return [0.0] * n_rows
    geom = walk_geom(max_visible_len, page)
    order = walk_tile_order(geom.n_tiles)
    init_tiles = set(order[: min(2, geom.n_tiles)])

    # Phase A: fixed max over init tiles (sink + recent), strictly respecting per-row visible_len.
    fixed_max = [-math.inf] * n_rows
    for t in order:
        if t not in init_tiles:
            continue
        k_lo, k_hi = tile_key_range(t, geom, page)
        for r in range(n_rows):
            if not valid_mask[r] or visible_lens[r] <= 0:
                continue
            lim = min(k_hi, visible_lens[r])
            for k in range(k_lo, lim):
                s = scores_by_row[r][k]
                if s > fixed_max[r]:
                    fixed_max[r] = s

    # Phase B: walk all tiles in ScaleShift order with per-row power-of-two range raise s_P = 2^r.
    log2e = math.log2(math.e)
    r_exp = [0] * n_rows
    l_acc = [0.0] * n_rows
    o_acc = [0.0] * n_rows

    for t in order:
        k_lo, k_hi = tile_key_range(t, geom, page)
        for r in range(n_rows):
            if not valid_mask[r] or visible_lens[r] <= 0 or math.isinf(fixed_max[r]):
                continue
            lim = min(k_hi, visible_lens[r])
            if lim <= k_lo:
                continue
            # Per-row range check strictly over live causal keys in this tile.
            x_max = -math.inf
            xs: list[tuple[int, float]] = []
            for k in range(k_lo, lim):
                x = (scores_by_row[r][k] - fixed_max[r]) * log2e - r_exp[r]
                xs.append((k, x))
                if x > x_max:
                    x_max = x
            if x_max > LOG2_SAT_THRESHOLD:
                d = min(int(math.ceil(x_max)), R_MAX - r_exp[r])
                if d > 0:
                    r_exp[r] += d
                    l_acc[r] *= math.ldexp(1.0, -d)
                    xs = [(k, x - d) for k, x in xs]
            scale_p = math.ldexp(1.0, r_exp[r])
            for k, x in xs:
                p_scaled = math.pow(2.0, min(x, LOG2_SAT_THRESHOLD))
                l_acc[r] += p_scaled
                # Fold V scale into flavor and multiply s_P = 2^r back inside PV MMA.
                o_acc[r] += (p_scaled * v_scales_by_key[k]) * values_by_key[k] * scale_p

    out: list[float] = []
    for r in range(n_rows):
        if not valid_mask[r] or visible_lens[r] <= 0 or l_acc[r] <= 0.0:
            out.append(0.0)
        else:
            l_total = l_acc[r] * math.ldexp(1.0, r_exp[r])
            out.append(o_acc[r] / l_total)
    return out


def naive_causal_attention(
    scores: Sequence[float],
    values: Sequence[float],
    v_scales: Sequence[float],
    visible_len: int,
) -> float:
    """Clean FP64 causal attention reference over [0, visible_len)."""
    if visible_len <= 0:
        return 0.0
    m = max(scores[:visible_len])
    ws = [math.exp(scores[k] - m) for k in range(visible_len)]
    denom = sum(ws)
    num = sum(ws[k] * v_scales[k] * values[k] for k in range(visible_len))
    return num / denom


class PackedVtSlabCache:
    """Simulates ScaleShift kv_writer.cu 16-token V^T slab with 2 token E2M1 nibbles per byte."""

    def __init__(self, num_slots: int) -> None:
        check(num_slots > 0 and num_slots % 16 == 0, "num_slots must be a positive multiple of 16")
        self.num_slots = num_slots
        self.packed_bytes = bytearray(num_slots // 2)

    def write_tokens(self, slots: Sequence[int], nibbles: Sequence[int]) -> None:
        check(len(slots) == len(nibbles), "slots/nibbles length mismatch")
        n = len(slots)
        for i, (slot, nib) in enumerate(zip(slots, nibbles)):
            if slot < 0:
                if slot != -1:
                    raise ValueError(f"invalid negative slot {slot}; only -1 skip sentinel allowed")
                continue
            if slot >= self.num_slots or not (0 <= nib <= 0xF):
                raise ValueError(f"out-of-range slot={slot} or nibble={nib}")
            s_next = slots[i + 1] if i + 1 < n else -1
            s_prev = slots[i - 1] if i > 0 else -1
            byte_idx = slot // 2
            if slot % 2 == 0 and s_next == slot + 1:
                # VtPart::Pair — even thread writes both nibbles atomically.
                hi = nibbles[i + 1]
                check(0 <= hi <= 0xF, "high nibble out of range")
                self.packed_bytes[byte_idx] = (hi << 4) | nib
            elif slot % 2 == 1 and s_prev == slot - 1:
                # VtPart::None — handled by the paired even token.
                continue
            else:
                # VtPart::Nibble — preserve the opposite nibble in the shared byte.
                cur = self.packed_bytes[byte_idx]
                if slot % 2 == 0:
                    self.packed_bytes[byte_idx] = (cur & 0xF0) | nib
                else:
                    self.packed_bytes[byte_idx] = (cur & 0x0F) | (nib << 4)

    def read_nibble(self, slot: int) -> int:
        check(0 <= slot < self.num_slots, f"slot {slot} out of range")
        b = self.packed_bytes[slot // 2]
        return (b & 0x0F) if (slot % 2 == 0) else ((b >> 4) & 0x0F)


# ---- Six deterministic tests -----------------------------------------------------------------


def test_1_ragged_expansion_and_padding() -> None:
    expanded = expand_ragged_verify(
        query_start_loc=[0, 4, 5, 13],
        seq_lens=[34, 100, 65544],
        req_block_tables=[
            [11, 22],
            [30, 31, 32, 33],
            list(range(1000, 1000 + ceil_div(65544, 32))),
        ],
        page=32,
        table_width=2050,
        null_block_id=0,
        graph_pad_rows=3,
    )
    check(len(expanded) == 13 + 3, "expected 13 live rows + 3 pad rows")
    # Req 0: prefix=30, q=4 -> visible 31,32 (1 page: [11]) then 33,34 (2 pages: [11, 22]).
    check([r.visible_len for r in expanded[:4]] == [31, 32, 33, 34], "req 0 visible_len mismatch")
    check(expanded[0].block_table[:3] == (11, 0, 0), "row 0 must mask page 1 with null ID")
    check(expanded[1].block_table[:3] == (11, 0, 0), "row 1 ends page 0 exactly")
    check(expanded[2].block_table[:3] == (11, 22, 0), "row 2 crosses onto page 1")
    check(expanded[3].block_table[:3] == (11, 22, 0), "row 3 uses pages [11, 22]")
    check([r.out_row for r in expanded[:13]] == list(range(13)), "out_row order broken")
    # Graph padding rows carry seq_len=0 and null block table.
    for pad in expanded[13:]:
        check(pad.is_padding and pad.visible_len == 0 and all(x == 0 for x in pad.block_table),
              "invalid graph padding row")


def test_2_exact_head_and_tile_coverage() -> None:
    for group_size in (1, 4, 6, 8, 16):
        for q in (1, 2, 3, 4, 5, 8, 9):
            for prefix in (0, 29, 30, 31, 32, 65536):
                for flatten in (False, True):
                    items = pack_verify_items(
                        req_idx=0,
                        prefix=prefix,
                        q=q,
                        out_start=100,
                        page=32,
                        group_size=group_size,
                        tile_rows=16,
                        flatten=flatten,
                    )
                    seen: dict[tuple[int, int], int] = {}
                    for it in items:
                        check(len(it.rows) == 16, "tile row width must be fixed 16")
                        pages = set()
                        for tr in it.rows:
                            if not tr.valid:
                                check(tr.visible_len == 0 and tr.out_row == -1, "bad pad row")
                                continue
                            key = (tr.local_pos, tr.local_head)
                            check(key not in seen, f"duplicate writer for {key}")
                            seen[key] = tr.out_row
                            check(tr.visible_len == prefix + tr.local_pos + 1, "wrong visible_len")
                            check(tr.out_row == 100 + tr.local_pos, "wrong out_row")
                            pages.add((tr.visible_len - 1) // 32)
                        check(len(pages) == 1 and next(iter(pages)) == it.last_page_idx,
                              "item mixes different last_page_idx values")
                    expected = {(j, h) for j in range(q) for h in range(group_size)}
                    check(set(seen.keys()) == expected, "missing or extra (pos, head) coverage")


def test_3_page_geometry_and_crossing_bound() -> None:
    # Check Walk::geom and Walk::tile bijection across tricky boundary lengths.
    for page in VALID_PAGES:
        for ctx in (1, 15, 16, 17, 31, 32, 33, 64, 127, 128, 129, 255, 256, 257, 300, 1025):
            g = walk_geom(ctx, page)
            order = walk_tile_order(g.n_tiles)
            check(sorted(order) == list(range(g.n_tiles)), f"Walk::tile not bijection for ctx={ctx}")
            covered: list[int] = []
            for t in range(g.n_tiles):
                lo, hi = tile_key_range(t, g, page)
                covered.extend(range(lo, hi))
            check(covered == list(range(ctx)), f"Walk::geom key partition mismatch ctx={ctx}, P={page}")

    # Exhaustive proof of +1 item upper bound for any page crossing when q <= P.
    for page in VALID_PAGES:
        for tile_rows in (8, 16):
            for group_size in (1, 2, 3, 4, 6, 8):
                if group_size > tile_rows:
                    continue
                cap = tile_rows // group_size
                for q in range(1, min(page, 16) + 1):
                    max_whole = ceil_div(q, cap) + 1
                    max_flat = ceil_div(q * group_size, tile_rows) + 1
                    for offset in range(page):
                        prefix = 2 * page + offset
                        n_whole = len(pack_verify_items(0, prefix, q, 0, page, group_size, tile_rows, False))
                        n_flat = len(pack_verify_items(0, prefix, q, 0, page, group_size, tile_rows, True))
                        check(n_whole <= max_whole, f"whole bound violated: {n_whole} > {max_whole}")
                        check(n_flat <= max_flat, f"flat bound violated: {n_flat} > {max_flat}")


def test_4_causal_visibility_poisoned_future() -> None:
    # Exercise multi-tile Walk::tile (ctx > 256 -> sink + middle + leftover + recent)
    # AND force a late high score to trigger ScaleShift's P-range raise (s_P = 2^r).
    page = 32
    prefix = 286  # 286 + 4 = 290 crosses page 8 (256..287) -> page 9 (288..319)
    q = 8
    group_size = 6
    total_len = prefix + q

    # Deterministic scores/values with a huge peak in the middle tile (triggers r > 0)
    # and poisoned future keys at >= visible.
    base_v = [((k * 17) % 13 - 6) * 0.25 for k in range(total_len)]
    base_sv = [1.0 + ((k * 7) % 5) * 0.5 for k in range(total_len)]
    q_scores = {}
    for j in range(q):
        for h in range(group_size):
            row = []
            for k in range(total_len):
                s = math.sin(0.13 * (k + 1) + 0.7 * j + 1.1 * h)
                # Spike in middle tile (index 160) to force P-range scaling r > 0 on valid keys.
                if k == 160 and h % 2 == 0:
                    s += 12.0
                row.append(s)
            q_scores[(j, h)] = row

    # Variant 1: clean baseline; Variant 2: poison every future key k >= prefix + j + 1 with +1e4 / NaN!
    for flatten in (False, True):
        items = pack_verify_items(0, prefix, q, 0, page, group_size, tile_rows=16, flatten=flatten)
        for it in items:
            # Build clean vs future-poisoned score matrices for the packed item.
            clean_scores, poison_scores, vis_lens, valid = [], [], [], []
            for tr in it.rows:
                if not tr.valid:
                    clean_scores.append([math.nan] * total_len)
                    poison_scores.append([math.nan] * total_len)
                    vis_lens.append(0)
                    valid.append(False)
                    continue
                s_clean = list(q_scores[(tr.local_pos, tr.local_head)])
                s_poison = list(s_clean)
                for k in range(tr.visible_len, total_len):
                    s_poison[k] = 1.0e4 if (k % 2 == 0) else math.nan
                clean_scores.append(s_clean)
                poison_scores.append(s_poison)
                vis_lens.append(tr.visible_len)
                valid.append(True)

            out_clean = scaleshift_tile_attention(
                clean_scores, base_v, base_sv, vis_lens, valid, it.max_visible_len, page
            )
            out_poison = scaleshift_tile_attention(
                poison_scores, base_v, base_sv, vis_lens, valid, it.max_visible_len, page
            )
            for idx, tr in enumerate(it.rows):
                check(math.isfinite(out_clean[idx]) and math.isfinite(out_poison[idx]), "non-finite output")
                check(out_clean[idx] == out_poison[idx], "poisoned future key leaked into earlier row")
                if not tr.valid:
                    check(out_clean[idx] == 0.0, "inactive tile row must emit 0.0")
                else:
                    ref = naive_causal_attention(
                        q_scores[(tr.local_pos, tr.local_head)], base_v, base_sv, tr.visible_len
                    )
                    check(abs(out_clean[idx] - ref) < 1e-11, f"attention mismatch: {out_clean[idx]} vs {ref}")


def test_5_rejection_and_packed_vt_nibbles() -> None:
    # Simulate 30 committed prefix tokens (slots 0..29), then anchor + 3 drafts -> slots 30, 31, 32, 33.
    # Test every forced acceptance count a in 0..3 (rejected = 3 - a), verifying:
    #   - computed_next = prefix + (q - rejected) = prefix + 1 + a
    #   - slot 30 (even, low nibble) and slot 31 (odd, high nibble) share byte 15
    #   - slot 32 (even, low nibble) and slot 33 (odd, high nibble) share byte 16
    #   - rewriting the rejected correction slot preserves the adjacent accepted nibble intact.
    prefix = 30
    k_draft = 3
    q = k_draft + 1
    for accepted in range(k_draft + 1):
        rejected = k_draft - accepted
        cache = PackedVtSlabCache(64)
        # Initial prefix write (slots 0..29) + skipped padded slot -1.
        prefix_slots = list(range(prefix)) + [-1]
        prefix_nibs = [(i % 15) + 1 for i in range(prefix)] + [0xF]
        cache.write_tokens(prefix_slots, prefix_nibs)

        # Verification step writes slots 30, 31, 32, 33 once.
        step_slots = [30, 31, 32, 33]
        step_nibs = [0xA, 0xB, 0xC, 0xD]
        cache.write_tokens(step_slots, step_nibs)
        check([cache.read_nibble(s) for s in step_slots] == step_nibs, "initial verify write failed")

        # Advance computed length by q - rejected.
        computed_next = prefix + (q - rejected)
        check(computed_next == prefix + 1 + accepted, "computed_next formula mismatch")

        # Next step writes correction token into slot `computed_next` (and a new draft into +1 or alone).
        corr_nib = 0x5
        cache.write_tokens([computed_next], [corr_nib])
        check(cache.read_nibble(computed_next) == corr_nib, "correction nibble not written")

        # Verify every committed position [0, computed_next) retained its exact original nibble
        # (including when computed_next is odd and shares a byte with accepted even slot computed_next - 1!).
        for s in range(prefix):
            check(cache.read_nibble(s) == (s % 15) + 1, f"prefix slot {s} corrupted")
        for j in range(q - rejected):
            s = prefix + j
            check(cache.read_nibble(s) == step_nibs[j],
                  f"accepted slot {s} corrupted when writing correction at odd/even neighbor {computed_next}")


def test_6_tile_counts_traffic_and_invalid_inputs() -> None:
    # Known page-aligned tile counts from the plan's table (prefix=65536 is divisible by 32).
    cases = [
        # (name, prefix, q, page, G, tile_rows, flatten, expected_items)
        ("MiMo MTP", 8192, 2, 32, 4, 8, False, 1),
        ("Qwen3-8B EAGLE-3", 8192, 4, 32, 4, 16, False, 1),
        ("Qwen3-8B DSpark", 8192, 8, 32, 4, 16, False, 2),
        ("Qwen3.8-27B MTP", 65536, 2, 32, 6, 16, False, 1),
        ("Qwen3.8-27B DSpark whole", 65536, 8, 32, 6, 16, False, 4),
        ("Qwen3.8-27B DSpark flattened", 65536, 8, 32, 6, 16, True, 3),
        # Page-crossing checks (prefix=30, P=32 -> 2 positions on page 0, rest on page 1).
        ("Qwen3-8B EAGLE-3 crossing", 30, 4, 32, 4, 16, False, 2),
        ("Qwen3.8-27B DSpark whole crossing", 65535, 8, 32, 6, 16, False, 5),
        ("Qwen3.8-27B DSpark flat crossing", 65535, 8, 32, 6, 16, True, 4),
    ]
    for name, prefix, q, page, g, r_tile, flat, exp in cases:
        got = len(pack_verify_items(0, prefix, q, 0, page, g, r_tile, flat))
        check(got == exp, f"{name}: got {got} items, expected {exp}")

    # Qwen3.8-27B NVFP4 logical KV traffic: 16 full layers, 4 KV heads, D=256, B=32, 64K ctx.
    bytes_per_tok_layer_head = 2 * 256 * (0.5 + 1.0 / 16.0)
    check(bytes_per_tok_layer_head == 288.0, "NVFP4 K+V bytes per token per head (D=256) must be 288")
    bytes_per_tok_model = int(16 * 4 * bytes_per_tok_layer_head)
    check(bytes_per_tok_model == 18_432, "Qwen3.8-27B NVFP4 KV must be 18 KiB/token")
    one_scan_bytes = 32 * 65_536 * bytes_per_tok_model
    gib = 1024 ** 3
    check(one_scan_bytes == 36 * gib, "one full scan must be exactly 36 GiB")
    check(8 * one_scan_bytes == 288 * gib, "8 scans must be 288 GiB")
    check(4 * one_scan_bytes == 144 * gib, "4 scans must be 144 GiB")
    check(3 * one_scan_bytes == 108 * gib, "3 scans must be 108 GiB")
    check(abs((288 - 108) / 288 - 0.625) < 1e-12, "reduction must be exactly 62.5%")

    # B300 8 TB/s idealized HBM KV-read floors (decimal bytes / 8e12 B/s).
    floor_3_ms = (3 * one_scan_bytes) / 8e12 * 1e3
    floor_4_ms = (4 * one_scan_bytes) / 8e12 * 1e3
    floor_8_ms = (8 * one_scan_bytes) / 8e12 * 1e3
    check(abs(floor_3_ms - 14.495514624) < 1e-6, "3-scan B300 floor mismatch")
    check(abs(floor_4_ms - 19.327352832) < 1e-6, "4-scan B300 floor mismatch")
    check(abs(floor_8_ms - 38.654705664) < 1e-6, "8-scan B300 floor mismatch")

    # Qwen3.8-27B TP=1/2/4/8 local GQA ratio (Hq=24, Hkv=4 -> KV head replication at TP=8).
    for tp, exp_g in ((1, 6), (2, 6), (4, 6), (8, 3)):
        hq_local = 24 // tp
        hkv_local = max(1, 4 // tp)
        check(hq_local // hkv_local == exp_g, f"TP={tp} GQA mismatch")

    # Invalid input rejections.
    bad_calls = [
        lambda: pack_verify_items(0, -1, 4, 0, 32, 4, 16),
        lambda: pack_verify_items(0, 30, 0, 0, 32, 4, 16),
        lambda: pack_verify_items(0, 30, 4, 0, 24, 4, 16),
        lambda: pack_verify_items(0, 30, 4, 0, 32, 0, 16),
        lambda: pack_verify_items(0, 30, 4, 0, 32, 12, 8),
        lambda: expand_ragged_verify([0, 4], [3], [[0]], 32, 1),
        lambda: PackedVtSlabCache(16).write_tokens([-2], [1]),
    ]
    for idx, fn in enumerate(bad_calls):
        try:
            fn()
        except ValueError:
            continue
        raise AssertionError(f"invalid input case {idx} did not raise ValueError")


def verify_pinned_scaleshift(repo_root: Path) -> None:
    for rel, expected in PINNED_SHA256.items():
        path = repo_root / rel
        check(path.is_file(), f"missing pinned ScaleShift file: {path}")
        actual = hashlib.sha256(path.read_bytes()).hexdigest()
        check(actual == expected, f"SHA-256 mismatch for {rel}: {actual} != {expected}")
    print(f"PASS  verified {len(PINNED_SHA256)} pinned bosungan/ScaleShift@7bae98d8 files")


def print_example(prefix: int, draft: int, page: int, group: int) -> None:
    q = draft + 1
    whole = pack_verify_items(0, prefix, q, 0, page, group, tile_rows=16, flatten=False)
    flat = pack_verify_items(0, prefix, q, 0, page, group, tile_rows=16, flatten=True)
    vis = [prefix + j + 1 for j in range(q)]
    pages = [(v - 1) // page for v in vis]
    crossed = len(set(pages)) > 1
    print(
        f"Example: prefix={prefix}, draft={draft} (q={q}), page={page}, G={group} | "
        f"visible={vis[0]}..{vis[-1]}, pages={sorted(set(pages))}, page_crossing={crossed}"
    )
    print(
        f"  expanded scans={q}, whole-position 16-row items={len(whole)} "
        f"(active rows={[sum(r.valid for r in it.rows) for it in whole]}), "
        f"flattened 16-row items={len(flat)} "
        f"(active rows={[sum(r.valid for r in it.rows) for it in flat]})"
    )


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--example", action="store_true", help="print packing geometry for a given shape")
    ap.add_argument("--prefix", type=int, default=30)
    ap.add_argument("--draft", type=int, default=3)
    ap.add_argument("--page", type=int, default=32)
    ap.add_argument("--group", type=int, default=4)
    ap.add_argument(
        "--scaleshift",
        type=Path,
        default=None,
        help="optional path to a pinned bosungan/ScaleShift@7bae98d8 checkout",
    )
    args = ap.parse_args()

    if args.example:
        print_example(args.prefix, args.draft, args.page, args.group)
        return 0

    tests = [
        ("test_1_ragged_expansion_and_padding", test_1_ragged_expansion_and_padding),
        ("test_2_exact_head_and_tile_coverage", test_2_exact_head_and_tile_coverage),
        ("test_3_page_geometry_and_crossing_bound", test_3_page_geometry_and_crossing_bound),
        ("test_4_causal_visibility_poisoned_future", test_4_causal_visibility_poisoned_future),
        ("test_5_rejection_and_packed_vt_nibbles", test_5_rejection_and_packed_vt_nibbles),
        ("test_6_tile_counts_traffic_and_invalid_inputs", test_6_tile_counts_traffic_and_invalid_inputs),
    ]
    for name, fn in tests:
        fn()
        print(f"PASS  {name}")
    if args.scaleshift is not None:
        verify_pinned_scaleshift(args.scaleshift)
    print(f"PASS  {len(tests)}/6 deterministic ScaleShift verification CPU tests. No GPU qualification.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
