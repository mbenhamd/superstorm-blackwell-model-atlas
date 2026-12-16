#!/usr/bin/env python3
"""Check model identity offline, or verify the pinned public configs without loading weights."""
import argparse
import csv
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
import re
from urllib.request import urlopen

FLEET = Path(__file__).resolve().parents[1] / 'models/fleet/checkpoints.csv'
HASHES = ('config_sha256_raw', 'config_sha256_normalized', 'text_sha256_normalized', 'quant_sha256_normalized')


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(value):
    canonical = json.dumps(value, sort_keys=True, ensure_ascii=True, separators=(',', ':'), allow_nan=False)
    return sha256(canonical.encode('ascii')).hexdigest()


def unique(entries):
    data = {}
    for key, value in entries:
        require(key not in data, f'duplicate key {key}')
        data[key] = value
    return data


def number(token):
    x = float(token)
    return int(x) if x.is_integer() and abs(x) < 2**53 else x


def inspect(r, raw):
    i = r['id']
    require(sha256(raw).hexdigest() == r[HASHES[0]], f'{i} raw config changed')
    obj = json.loads(raw, object_pairs_hook=unique, parse_float=number)
    text = {k:v for k,v in obj.get('text_config', obj).items() if k != 'quantization_config'}
    direct = 'quantization_config' in obj
    quant = (obj if direct else obj['text_config'])['quantization_config']
    for col, value in zip(HASHES[1:], (obj,text,quant), strict=True):
        require(digest(value) == r[col], f'{i} {col} mismatch')
    values = {'wrapper':obj.get('architectures',[''])[0], 'root_type':obj['model_type'],
              'text_type':text.get('model_type'), 'depth':text['num_hidden_layers'],
              'hidden':text['hidden_size'], 'attention_heads':text.get('num_attention_heads'),
              'kv_heads_field':text.get('num_key_value_heads'),
              'routed_field':text.get('n_routed_experts',text.get('num_experts')),
              'topk_field':text.get('num_experts_per_tok',text.get('num_experts_per_token')),
              'context_field':text.get('max_position_embeddings',text.get('model_max_length')),
              'quant_path':('' if direct else 'text_config.') + 'quantization_config',
              'quant_method':quant['quant_method'],
              'exclusion_entries':len(quant.get('exclude') or quant.get('ignore')
                                      or quant.get('modules_to_not_convert') or []),
              'layer_quant_entries':len(quant.get('layer_quant_config',{}))}
    for key, value in values.items():
        require(('' if value is None else str(value)) == r[key], f'{i} {key} mismatch')
    if i == '14':
        mtp = [s for s in quant['exclude'] if s.startswith('mtp.')]
        require(len(set(mtp)) == len(mtp) == 15 and not any(s.endswith('.weight') for s in mtp)
                and 'mtp.layers.0.self_attn.q_proj' in mtp, '14 MTP selectors')
    return obj, text, quant


def fetch(r):
    raw = None
    for commit in dict.fromkeys([r['observed_tree_commit'], r['config_last_change']]):
        url = f'https://huggingface.co/{r["repository"]}/raw/{commit}/config.json'
        with urlopen(url, timeout=60) as response:
            data = response.read(4 * 1024**2 + 1)
        require(len(data) <= 4 * 1024**2, 'oversized config')
        require(raw is None or raw == data, f'{r["id"]} inconsistent snapshots')
        raw = data
    return raw


def check_task_table(rows):
    # This is the only human-readable, per-checkpoint index. Keep it tied to the manifest.
    table = FLEET.with_name('task-audit.md').read_text(encoding='utf-8')
    entries = [line.split(' | ') for line in table.splitlines() if re.match(r'^\| \[\d\d\]\(', line)]
    require(len(entries) == len(rows), 'task and fleet counts differ')
    for r, entry in zip(rows, entries, strict=True):
        key = r['id']
        base = 'https://huggingface.co/' + r['repository']
        pins = [base+'/blob/'+r['config_last_change']+'/config.json', base,
                base+'/commit/'+r['observed_tree_commit']]
        require(entry[0].startswith('| ['+key+'](') and re.findall(r'\]\(([^)]+)\)', entry[0]) == pins,
                f'{key} task table revision mismatch')
        label = ' · '+r['supplied_label']+' · '+r['datasets_reported']+'/'+r['datasets_total']
        require(entry[1].startswith('['+r['group']+'](') and entry[1].endswith(label),
                f'{key} task table group, export or dataset mismatch')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    source = p.add_mutually_exclusive_group()
    source.add_argument('--online',action='store_true',help='read the pinned public JSON files only')
    source.add_argument('--configs',type=Path,help='directory containing <row number>/config.json')
    p.add_argument('--compare',nargs=2,type=int,choices=range(1,24),metavar=('A','B'))
    args = p.parse_args()
    with FLEET.open(encoding='utf-8',newline='') as f:
        rows = list(csv.DictReader(f))
    require([r['id'] for r in rows] == [f'{i:02}' for i in range(1,24)], 'fleet order')
    require(len({r['repository'] for r in rows}) == 23, 'duplicate repository')
    check_task_table(rows)
    for r in rows:
        coverage = {'18':'0', '20':'2', '22':'0', '23':'1'}.get(r['id'], '3')
        require(r['datasets_total'] == '3' and r['datasets_reported'] == coverage, 'dataset count')
    for r in rows:
        require(re.fullmatch(r'[\w.-]+/[\w.-]+', r['repository']), 'repository')
        for k in ('observed_tree_commit','config_last_change', *HASHES):
            require(re.fullmatch('[a-f0-9]{64}' if k in HASHES else '[a-f0-9]{40}',r[k]), k)
        for vendor in ('b300','mi355x'):
            require((r[vendor+'_correctness'],r[vendor+'_performance']) == ('untested','unmeasured'),
                    'device status changed without updating qualification evidence')
    require([len({r[k] for r in rows}) for k in HASHES] == [19,19,11,18], 'fingerprint groups')
    counts = [0]*4
    for a,b in combinations(rows,2):
        matches = [bool(a['wrapper']) and a['wrapper']==b['wrapper']] + [a[k]==b[k] for k in HASHES[1:]]
        require(matches[2] == (a['group']==b['group']), 'recipe partition')
        counts = [x+y for x,y in zip(counts, matches, strict=True)]
    require(counts == [20,5,20,6], f'pair comparison {counts}')
    print('PASS 23 identities, 46 device status pairs and 253 configuration comparisons')
    if args.compare:
        a,b = [rows[n-1] for n in args.compare]
        print('Equal fields:', ', '.join(k for k in ('wrapper', *HASHES) if a[k] and a[k]==b[k]) or 'none')
    if not (args.online or args.configs):
        return
    objects = {}
    for n,r in enumerate(rows,1):
        if args.compare and n not in args.compare:
            continue
        raw = fetch(r) if args.online else (args.configs / str(n) / 'config.json').read_bytes()
        objects[n] = inspect(r,raw)
    print(f'PASS {len(objects)} byte digests, projections and field sets')
    if args.compare:
        a,b = [objects[n] for n in args.compare]
        for label,x,y in zip(('full','text','quant'),a,b,strict=True):
            diff = sorted(k for k in x.keys() | y.keys() if k not in x or k not in y or x[k]!=y[k])
            print(label, 'changed top-level keys:', ', '.join(diff) or 'none')


if __name__ == '__main__':
    main()
