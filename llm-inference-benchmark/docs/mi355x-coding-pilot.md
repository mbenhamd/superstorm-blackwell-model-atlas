# Pilote de code à un client avec notation SWE-bench

Six tickets publics du split **dev** de SWE-bench Lite. Le pilote choisit le premier identifiant par ordre lexicographique dans chacun des six dépôts représentés parmi les 23 tickets. Conserver le même lot pour chaque configuration. Rapporter « 4/6 résolus » plutôt qu’un score sur le benchmark complet. Les six révisions des projets et les digests Linux amd64 des images pour l’agent sont dans le [manifeste](../config/campaigns/mi355x-swebench.json). [Dataset épinglé](https://huggingface.co/datasets/SWE-bench/SWE-bench_Lite/tree/b0dde1093fe417d83b7184254edf8199c1f0dff5)

Utiliser un hôte d’évaluation Linux x86-64 doté de Docker, avec de la place pour les six images de tâches. Il peut être distinct du serveur GPU. Le processus du harnais doit joindre l’API compatible Chat Completions. Les conteneurs de tâches travaillent dans leurs propres copies des projets. Conserver les trajectoires et les sorties de notation dans un espace privé. La suite suivante suppose Bash et commence à la racine du kit ou du dépôt d’exécution.

## Préparer le lot une fois

```bash
export PILOT_DATA="${PILOT_DATA:?choisir un chemin absolu privé hors dépôt}"
umask 077
mkdir -p "$PILOT_DATA/tasks"
uv venv --python 3.13 "$PILOT_DATA/venv"
uv pip install --python "$PILOT_DATA/venv/bin/python" mini-swe-agent==2.4.6 swebench==5.0.2 datasets==5.2.0 litellm==1.113.2
source "$PILOT_DATA/venv/bin/activate"
uv pip freeze --python "$VIRTUAL_ENV/bin/python" > "$PILOT_DATA/client.lock"
curl --fail --location --output "$PILOT_DATA/dev.parquet" 'https://huggingface.co/datasets/SWE-bench/SWE-bench_Lite/resolve/b0dde1093fe417d83b7184254edf8199c1f0dff5/data/dev-00000-of-00001.parquet'
```

Le split officiel possède les champs de notation exigés par SWE-bench 5.0.2. Le fichier complet sert au correcteur. Le harnais reçoit un fichier distinct contenant l’identifiant, l’énoncé et l’image du projet. Les tests de référence et le patch attendu restent du côté du correcteur.

```bash
python - <<'PY'
import hashlib, json, os
from pathlib import Path
import pyarrow as pa
import pyarrow.parquet as pq
from swebench.harness.utils import make_test_spec

data = Path(os.environ["PILOT_DATA"])
source = data / "dev.parquet"
expected = "b90bcbfaca1b5f65155500124a977876c264a4003ab384aca4dfc39a54bef89f"
if hashlib.sha256(source.read_bytes()).hexdigest() != expected:
    raise SystemExit("Empreinte du split dev inattendue")
manifest = json.loads(Path("config/campaigns/mi355x-swebench.json").read_text())
rows = {r["instance_id"]: r for r in pq.read_table(source).to_pylist()}
tasks, grading = [], []
for item in manifest:
    row = rows[item["instance_id"]]
    if (row["repo"], row["base_commit"]) != (item["repo"], item["base_commit"]):
        raise SystemExit("Identité du ticket inattendue")
    if row["image"].split(":")[0] != item["image"].split("@")[0]:
        raise SystemExit("Image de notation inattendue")
    scored = dict(row, image=item["image"])
    make_test_spec(scored)
    grading.append(scored)
    tasks.append(dict(instance_id=row["instance_id"], problem_statement=row["problem_statement"],
                      image_name=item["image"]))
pq.write_table(pa.Table.from_pylist(grading), data / "grading.parquet")
pq.write_table(pa.Table.from_pylist(tasks), data / "tasks" / "validation.parquet")
(data / "ids.txt").write_text("".join(t["instance_id"] + "\n" for t in tasks))
PY
```

Précharger les images sur l’hôte d’évaluation pour retirer le temps de téléchargement de la mesure.

```bash
python - <<'PYTHON'
import json, subprocess
from pathlib import Path
for task in json.loads(Path("config/campaigns/mi355x-swebench.json").read_text()):
    subprocess.run(["docker", "pull", "--platform", "linux/amd64", task["image"]], check=True)
PYTHON
```

## Exécuter un bras puis le noter

`BENCH_API` désigne la base OpenAI du service, suffixe `/v1` inclus. `SERVED_MODEL` est l’identifiant exact renvoyé par `/v1/models`. Fournir à l’adaptateur OpenAI la clé de ce service si nécessaire. Sur un endpoint local sans authentification, un identifiant factice suffit au SDK. L’exemple fixe le profil DeepSeek discuté, 50 appels maximum par tâche et un seul worker. Assigner un nouvel identifiant à chaque bras et répétition ; mini reprend automatiquement les tickets déjà présents dans son fichier de prédictions.

```bash
: "${BENCH_API:?base de l API}" "${SERVED_MODEL:?alias servi}" "${PILOT_DATA:?dossier du pilote}" "${ARM:?identifiant neuf}"
source "$PILOT_DATA/venv/bin/activate"
RUN="$PILOT_DATA/$ARM"
mkdir "$RUN" || exit 1
export MSWEA_COST_TRACKING=ignore_errors
time mini-extra swebench --subset "$PILOT_DATA/tasks" --split validation --workers 1 \
  --environment-class docker --model-class litellm --model "openai/$SERVED_MODEL" \
  -c benchmarks/swebench.yaml -c agent.step_limit=50 -c agent.cost_limit=0 \
  -c "model.model_kwargs.api_base=$BENCH_API" -c model.model_kwargs.drop_params=false \
  -c model.model_kwargs.temperature=1.0 -c model.model_kwargs.top_p=0.95 \
  -c model.model_kwargs.max_tokens=98304 \
  -c model.model_kwargs.extra_body.chat_template_kwargs.thinking=true \
  -c model.model_kwargs.extra_body.chat_template_kwargs.reasoning_effort=100 \
  --output "$RUN/agent"
```

Avec Bash, charger les six identifiants puis noter le fichier produit par mini. Le correcteur 5.0.2 accepte le dictionnaire `preds.json` et un dataset Parquet local. Le fichier de notation fixe le même digest que le harnais pour chaque ticket. Précharger ces six images avant de chronométrer. Le temps de notation se rapporte séparément du temps de l’agent.

```bash
mapfile -t IDS < "$PILOT_DATA/ids.txt"
(
  cd "$RUN" || exit 1
  python -m swebench.harness.run_evaluation --dataset_name "$PILOT_DATA/grading.parquet" \
    --split dev --instance_ids "${IDS[@]}" --predictions_path "$RUN/agent/preds.json" \
    --max_workers 1 --run_id "$ARM"
)
```

Conserver le statut de chaque ticket : résolu, test échoué, absence de patch, plafond de pas ou erreur d’infrastructure. Pour calculer le taux, prendre les six tickets planifiés au dénominateur. Pour chaque ticket, associer temps mural de l’agent, appels, jetons et résultats du correcteur. Alterner l’ordre des bras et répéter les finalistes. Avec six tickets et un échantillonnage non déterministe, une différence d’un ticket mérite un nouvel essai. [mini-SWE-agent 2.4.6](https://pypi.org/project/mini-swe-agent/2.4.6/) · [Correcteur SWE-bench 5.0.2](https://pypi.org/project/swebench/5.0.2/)
