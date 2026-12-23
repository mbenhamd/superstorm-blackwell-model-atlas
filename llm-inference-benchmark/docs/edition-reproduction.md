# Édition reproductible du banc d'essai

Cette page décrit le contrôle d'inventaire de l'édition `benchmark-895c886`.
Le manifeste `config/edition/manifest.json` est la source de vérité : il liste
chaque chemin suivi, son propriétaire, son mode de vérification et, pour les
fichiers verrouillés, son empreinte Git et SHA-256.

## Identité de l'édition

| Champ | Valeur |
|---|---|
| Identifiant | `benchmark-895c886` |
| Commit de base | `895c88641396f067ac11094222be0b860f5a5448` |
| Référence historique | `faa757f`, statut `unavailable` |
| Inventaire | chemins suivis par `git ls-files`, moins le manifeste |
| Manifeste | exclu de son propre inventaire et de ses verrous |

Le commit de base contient les 548 fichiers suivis lors de l’import dans l’atlas.
Les chemins de l’inventaire sont relatifs à `llm-inference-benchmark/`.
Les modifications ailleurs dans l’atlas ne changent pas cet inventaire.

La référence `faa757f` n'est pas présente dans l'historique Git local. Le
vérificateur la déclare explicitement indisponible ; il ne prétend donc pas
reproduire ses octets. Le contrôle par défaut valide l'édition courante.

Le contrôle `--require-reference` échoue avec le code `3` quand le manifeste
déclare la référence `unavailable`. Si le manifeste la déclare `available` mais
que l'objet Git manque, la vérification signale `REFERENCE_STATUS_MISMATCH` et
échoue avec le code `1`. Récupérer l'objet Git ne suffit donc pas : il faut
aussi passer `edition.reference.status` à `available` dans le manifeste,
committer ce changement, puis relancer la vérification stricte. Le statut
déclaré et la présence effective de l'objet sont contrôlés séparément.

## Propriétaires et sens des dépendances

| Propriétaire | Périmètre | Dépend de |
|---|---|---|
| `release` | projet Python, CI, conteneurs, licences | aucune |
| `engine` | moteur, identité, jeux de données, template de rapport | `data`, `config`, `tokenizers` |
| `api` | routes FastAPI et service de la console | `engine` |
| `web` | console React, serveur POC, schéma et tests web | `api`, données web figées |
| `web-build` | outils, configuration et sorties du build web | `web/src` |
| `web-data` | données figées consommées par la console | aucune |
| `ops` | scripts d'exploitation, schéma, backfill | `engine`, `api` |
| `quality` | vérificateur, fixtures et tests Python | tous les périmètres testés |
| `data` | données et provenance épinglées | aucune |
| `config` | configuration figée et manifestes de campagne | aucune |
| `tokenizers` | tokenizer `cl100k_base` figé | aucune |
| `docs` | documentation publique et décisions | aucune |
| `agent` | configuration et assets des agents | aucune |

Les règles du manifeste sont ordonnées ; la première règle dont le chemin
exact ou le préfixe de segment correspond gagne. Les exceptions exactes sont
placées avant les préfixes génériques. Un chemin suivi qui ne correspond à
aucune règle est refusé (`UNOWNED_PATH`).

## Modes de vérification

- `bytes` : le fichier est une copie ou une donnée figée. Le manifeste verrouille
  son blob Git et son SHA-256. Toute modification de l'index ou de l'arbre de
  travail échoue.
- `contract` : le fichier est réimplémenté. Le manifeste ne verrouille pas ses
  octets ; le contrat observable est exécuté par `verify --contracts`.
- `generated` : le fichier est une sortie de build. Le vérificateur exige que
  l'index et l'arbre de travail soient identiques à sa source déclarée.

Les sorties ignorées (`apps/web/public/assets/`, `apps/web/preview.html`) ne
font pas partie de l'inventaire. Elles ne peuvent donc ni masquer un fichier
suivi ni provoquer une fausse dérive.

## Attributions auparavant contradictoires

- `public/index.html` à la racine est le template de rapport GuideLLM du moteur,
  en mode `bytes`, propriétaire `engine`.
- `apps/web/public/index.html` est la coquille de la console, générée depuis
  `apps/web/src/client/index.html`, propriétaire `web-build`.
- `apps/web/scripts/` appartient au build web ; `scripts/` à la racine appartient
  aux opérations.
- `apps/web/src/data/` et `apps/web/data/` sont des données web figées ;
  `apps/web/db/` est le schéma SQL copié de la console.
- `apps/web/tsconfig.tsbuildinfo` reste un cache suivi et verrouillé. Le
  typecheck courant ne le réécrit pas ; le supprimer changerait l'inventaire
  sans preuve de reproduction.
- Les fichiers générés dans `apps/web/public/assets/` ne sont pas suivis ; ils
  sont reconstruits par le build.

## Commandes

La vérification exige un historique suffisant : le commit de base
`895c88641396f067ac11094222be0b860f5a5448`, son chemin d'ascendance jusqu'à
`HEAD` et les révisions citées par les verrous doivent être résolvables. Dans
un clone superficiel, récupérer cet historique avant de vérifier :

```sh
git fetch --unshallow
# ou, si le dépôt doit rester superficiel, répéter par exemple :
git fetch --deepen=200
```

Répéter l'approfondissement jusqu'à ce que le commit de base, son ascendance
jusqu'à `HEAD` et toutes les révisions citées par les verrous soient
résolvables. Vérifier ensuite que la base est bien un ancêtre de `HEAD`.

Cette exigence est distincte de la référence historique optionnelle `faa757f`.

Depuis le répertoire `llm-inference-benchmark/` de l’atlas, lancer les commandes suivantes.

```sh
uv run python -m scripts.quality.verify_edition verify
uv run python -m scripts.quality.verify_edition inventory
uv run python -m scripts.quality.verify_edition snapshot --json
uv run python -m scripts.quality.verify_edition reference
uv run python -m scripts.quality.verify_edition update --check
```

`update` régénère l'inventaire et les verrous après une modification suivie.
L'inventaire et le contenu verrouillé viennent de l'index Git ; les règles,
propriétaires et contrats viennent du manifeste lu dans l'arbre de travail.
Relisez donc le manifeste avant de régénérer, puis inspectez son diff avant de
le stage. Stagez d'abord les fichiers destinés au commit, lancez `update`,
puis stagez et commitez le manifeste régénéré. Une modification non stageée,
comme `uv.lock`, n'entre pas dans les verrous. `update` refuse un chemin sans
règle et n'écrit rien avec `--check`. `--at-revision` ancre les nouveaux
verrous sur un commit ancêtre de `HEAD`.

Le contrôle complet de l'édition, y compris les contrats :

```sh
uv run python -m scripts.quality.verify_edition verify --contracts
```

Un contrat nommé peut être exécuté seul :

```sh
uv run python -m scripts.quality.verify_edition verify --contracts quality
```

Le contrat `web` exécute le typecheck ; `web-unit` exécute la suite unitaire
de la console sans base de données ni navigateur. Les contrats s'exécutent
avant l'inventaire final : toute modification suivie, tout changement de
`HEAD` ou tout lancement impossible est signalé.

## Preuve de build

Le script `tests/acceptance/edition-build.sh` exige un arbre suivi propre,
prend un instantané, exécute `bun --cwd=apps/web run build`, prend un second
instantané et compare les deux octets pour octets. Il vérifie ensuite que
l'arbre suivi est toujours propre.

```sh
tests/acceptance/edition-build.sh
```

Cette preuve compare l'inventaire Git avant et après le build. Elle ne prétend
pas que les octets du build sont identiques à une autre révision : elle prouve
que le build ne crée ni ne modifie de fichier suivi et que la sortie générée
reste égale à sa source.

## Limites explicites

- La référence `faa757f` est absente ; aucune comparaison octet à octet avec
  elle n'est possible.
- Le manifeste ne peut pas se hacher lui-même ; il est exclu de l'inventaire et
  des verrous.
- Le contrôle porte sur les fichiers suivis. Un fichier non suivi et non ignoré
  n'est pas un écart d'inventaire ; il reste visible par `git status`.
- Les liens symboliques et les sous-modules sont refusés par le contrôle.
- Les contrats sont opt-in : `verify` seul ne les exécute pas.
- Aucune exécution Docker, GPU ou campagne MI355X n'est prouvée par cette page.

## Tests

```sh
uv run pytest -q tests/scripts/test_verify_edition.py
uv run ruff check scripts/quality/verify_edition.py tests/scripts/test_verify_edition.py
uv run ruff format --check scripts/quality/verify_edition.py tests/scripts/test_verify_edition.py
uv run ty check scripts/quality/verify_edition.py tests/scripts/test_verify_edition.py
```
