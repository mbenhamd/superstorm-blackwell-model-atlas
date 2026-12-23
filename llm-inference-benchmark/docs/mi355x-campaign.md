# Campagne MI355X sur un seul nœud

## Campagne prioritaire sur trois charges

La [sélection](../config/campaigns/mi355x_priority.csv) retient une seule recette candidate par couple dépôt de poids et révision éligible. Le [catalogue](../config/campaigns/mi355x.csv) garde les témoins pour les diagnostics. Une carte de modèle confirme la provenance des poids. Seule une mesure sur les tâches visées peut départager les recettes. Pour DeepSeek 1017, commencer par MI-004 avec vérification réelle du draft K5. Conserver le profil exact de tout service déjà actif qui diffère de cette configuration.

Faire le smoke `unique-prompts-smoke` séparément. Vérifier la réponse en flux, un appel d’outil et la réponse au retour d’outil. Pour chaque recette qualifiée, exécuter `chatbot-multiturn`, `agentic-code` et `unique-prompts` sur la même réplique avant de libérer ses GPU. Ces charges synthétiques mesurent les performances. Compléter le classement par le [pilote de code](mi355x-coding-pilot.md) à effort et paramètres de génération identiques.

```bash
uv run python -m scripts.mi355x_dispatch --free-gpus 8 --all-waves
uv run python -m scripts.mi355x_dispatch --free-gpu-ids 0 1 4 5 --active MI-040 --done MI-004:agentic-code
uv run python -m scripts.mi355x_context --output /tmp/mi355x-context-candidates.csv
```

Le [calcul de placement](../apps/engine/domains/campaigns/dispatch.py) maximise le nombre de GPU occupés à chaque libération. Un profil n’exécute qu’une charge à la fois. En cas d’égalité, le calcul privilégie les travaux qui risquent d’allonger la fin de la campagne, puis le maintien en mémoire des recettes indiquées par `--loaded-model` avec leur empreinte de lancement. Passer `--drain-tp8` pour laisser les huit GPU se libérer avant une recette TP8. Un contrôleur doit encore réserver les périphériques, vérifier la topologie RCCL et confirmer les affectations KServe. La simulation ne crée ni cartes ni services.

Sur la sélection publiée, 23 profils couvrent les deux charges courtes. Trois admettent aussi le budget de 126 976 jetons de `agentic-code`. Les 49 couples compatibles demandent 208 places GPU à durée égale. La simulation les place en 26 groupes de huit, soit la borne inférieure. Mesurer séparément la durée de chargement, l’activité réelle par GPU et les interférences. Rejouer les finalistes en isolation.

Pour les 20 autres profils, le [générateur](../scripts/mi355x_context.py) crée des candidats distincts à 163 840 jetons, bloqués en attente de qualification. Vérifier la limite native des poids, le tokenizer et le gabarit réels, la place du cache KV, la marge mémoire de chaque GPU et la réussite du dernier tour. Le chargement d’un modèle à contexte court ne prouve pas sa capacité à terminer la conversation longue.

### Placement par recette avec les trois charges

`uv run python -m scripts.mi355x_rotation` simule le cas où les artefacts sont tous disponibles et les vingt variantes longues ont passé leurs contrôles. Chaque ligne indique la révision, le digest de l’image, l’empreinte de lancement, les GPU et les charges. Le champ `repeat` identifie les répétitions. La simulation ne valide aucune recette et ne lance aucun service.

Le calcul suppose explicitement `--single-client` dans `apps.engine.main` pour chaque charge. La grille par défaut du banc comporte onze niveaux et demande un autre budget. Le réglage C1 limite les requêtes simultanées du client. Il ne modifie pas le plafond de séquences du serveur.

Les 23 poids se répartissent en sept TP8, six TP4, deux TP2 et huit TP1. Une passe sur les trois charges demande 92 × 3 × 360 secondes GPU, soit 27,6 heures GPU. Le minimum théorique sur huit GPU est de 3 h 27. Avec les trois charges successives par réplique, les douze groupes donnent 3 h 36 de fenêtres de mesure, avant chargement, contrôle des sorties, compilation, synchronisation et sauvegarde. La durée des transferts se mesure séparément. Le dernier groupe contient quatre TP1 et une répétition TP4 courte. Les GPU de cette répétition sont à réaffecter dès sa fin.

Le [planificateur](../apps/engine/domains/campaigns/rotation.py) prend la topologie réelle, les GPU libres et les couples manquants. Le simulateur suppose deux domaines NUMA de quatre GPU. Le contrôleur doit vérifier les périphériques exposés par le runtime. Les groupes larges sont placés en premier, de préférence dans un seul domaine. Avec un compteur de reports, le contrôleur recalcule le placement dès la libération d’un groupe. Si une grande recette attend, deux décisions de placement peuvent utiliser les GPU libres pour des charges courtes. Le contrôleur incrémente le compteur uniquement quand il lance des travaux. Il réserve ensuite la largeur de la recette prioritaire et remplit les places restantes. Sans compteur, la simulation laisse immédiatement les huit GPU se libérer pour une recette TP8. Pendant les transferts, seule une attente bornée peut donner priorité à une répétition TP8 devant une première passe partielle. Pour relancer les mesures, l’ancienneté de la dernière réussite est pondérée par la largeur TP afin de limiter la famine des grands modèles.

La [recette vLLM Mistral Large](https://raw.githubusercontent.com/vllm-project/vllm/4cc0dd4cb95e7cbe783e2532778520cfda95b914/recipes/models/mistralai/Mistral-Large-4-1T-A52B.yaml) distingue les poids FP8 convertis au chargement et les poids Quark déjà quantifiés. Les deux profils TP4 exigent de vérifier le noyau réellement sélectionné et les compteurs DSpark. Pour [Kimi](https://www.amd.com/en/developer/resources/technical-articles/2026/kimi-k3-1-pro-on-amd-instinct-gpus.html), le profil SGLang sans brouillon reste un test de compatibilité. La variante vLLM avec DSpark exige un autre environnement et un brouillon apparié. Les [mesures AMD de Qwen3.8](https://rocm.blogs.amd.com/software-tools-optimization/megakernel-intro/README.html) avec DFlash2 ne valident pas la variante FP8 MTP3. Contrôler chaque couple poids et moteur sur ses propres sorties avant de le classer.

### Comparer deux moteurs sur les mêmes poids

Le [plan de comparaison](../scripts/mi355x_comparisons.py) ajoute onze recettes aux 23 références. Avec trois charges, cela donne 69 mesures de référence et 33 mesures complémentaires possibles. Une paire comparable exige deux résultats valides sur la même charge. Chaque côté doit réussir son propre contrôle de contexte. Les 30 variantes élargies restent en attente jusque-là.

| Poids | Référence → seconde recette | Interprétation |
|---|---|---|
| DeepSeek 1017 | MI-004 → MI-102 | DSpark K5 côté vLLM et cible seule côté SGLang |
| Qwen3.8 FP8 et GLM Red Hat Flash ou complet | MI-014 → MI-015, MI-040 → MI-041, MI-051 → MI-052 | MTP et EAGLE changent avec le moteur |
| Gemma natif et FP8 par blocs | MI-026 → MI-027, MI-028 → MI-030 | Vérifier le gabarit et les outils sur chaque export |
| GLM éditeur Flash ou complet | MI-103 → MI-035, MI-104 → MI-046 | Comparer aussi les noyaux et le format du cache KV |
| Kimi | MI-070 → MI-069 | Compatibilité sans modèle de brouillon |
| Mistral Small et Medium | MI-087 → MI-089, MI-091 → MI-093 | Contrôler le cache de préfixes et le tokenizer |

La sélection vérifie le dépôt, la révision, le TP, les limites de contexte et de séquences et le paramètre explicite de quantification. Deux moteurs peuvent interpréter différemment les valeurs implicites. Consigner les options effectives. Pour chaque poids, servir une seule recette à la fois. Si les deux sont disponibles, terminer la référence puis mesurer l’autre moteur avant de répéter la plus ancienne. Une recette bloquée laisse passer son homologue. Une mesure isolée ne donne aucune victoire par défaut.

Le budget de 360 secondes par charge réserve 20 % à la chauffe et 20 % à la fin de charge, soit 216 secondes de mesure nominale. Rapporter séparément les temps réellement observés et les requêtes retenues. Un essai à une seule requête simultanée échantillonne les conversations. Il ne prouve ni la couverture exhaustive ni la capacité à forte concurrence.

### Mesures répétées et reprise

Injecter `BENCH_ENDPOINT_API_KEY` et `BENCH_ENDPOINT_AUTH_ORIGIN` dans le processus de mesure depuis le gestionnaire de secrets pour une route authentifiée. Les requêtes authentifiées exigent HTTPS avec vérification du certificat, sauf en boucle locale. L’origine contient le schéma, l’hôte et le port éventuel. Le client refuse une origine différente et désactive les redirections. Un processus ne doit recevoir que le secret de sa propre route. Avec GuideLLM 0.8.1, `BENCH_STREAM_SYNTHETIC=1` produit les conversations synthétiques à la demande en conservant la graine et le budget. Contrôler que le client alimente le moteur sans attente et consigner ce réglage par série.

Pour conserver toutes les répétitions dans une base de mesure dédiée au schéma public, examiner puis appliquer le script facultatif avant la première répétition.

```bash
uv run python -m scripts.db.create_measurement_history
uv run python -m scripts.db.create_measurement_history --apply
```

Accorder les droits affichés au rôle du banc. Chaque insertion de métrique crée une observation dans `measurement_history` au sein de la même transaction. Le tableau de bord garde le dernier état de chaque expérience. L’historique conserve les compteurs, les percentiles et les empreintes des configurations. Pour les lignes préexistantes, `captured_at` indique l’heure de la reprise en historique. Le transfert standard exporte seulement les tables courantes. Sauvegarder l’historique séparément et vérifier une restauration hors du nœud. [Décision](adr/0009-mi355x-continuous.md)

## Comparaisons contrôlées facultatives

| Quand | Quoi lancer | Décision |
|---|---|---|
| Jour 1, prise en main | Vérifier les huit cartes, le calcul BF16 et RCCL sur le sous-ensemble choisi. Si un endpoint 1017 correspondant à MI-001 tourne déjà, utiliser celui-ci après contrôle de son identité. Sinon charger MI-001 sur les huit GPU disponibles. Qwen FP8 TP1 (MI-009/010) est le diagnostic court si le chargement du grand modèle bloque. | Génération complète, streaming, appel d’outil et réponse au deuxième tour. Une erreur de parseur ou de chargement bloque la mesure. |
| Jour 1, latence d’un seul agent | Comparer MI-001 et MI-102 sans spéculation. Reprendre MI-001 avant MI-002 DSpark K5, MI-003 groupe mono/indexeur et MI-004 les deux. MI-005 désactive le cache de préfixes sur la cible seule. | Pour chaque paire, garder mêmes tâches, effort, graine, cap de sortie et condition de cache. Comparer succès, temps de résolution, TTFT et débit de décodage par requête. |
| Jour 2, qualité et provenance | Mesurer les deux meilleurs points sur le [pilote SWE-bench](mi355x-coding-pilot.md). MI-006 et MI-007 testent la lignée de septembre. MI-008 teste Quark dérivé de septembre, avec 8 192 jetons de préremplissage par lot. | Comparer MI-006 à MI-008 pour l’effet du changement d’export. Vérifier le backend MXFP4 et la résidence des poids. Réserver les mesures de qualité à l’image, au checkpoint et à l’effort effectivement utilisés. |
| Jour 2, choix des modèles | Les 14 lignes `first pass` couvrent sept modèles sur vLLM et SGLang. Qwen27 et Gemma BF16 TP1 coûtent peu à diagnostiquer. GLM Flash TP4 et GLM complet TP8 explorent l’attention sparse. Qwen4 teste les chemins hybrides. Garder Kimi TP8 pour un créneau où tout le nœud est libre. | Choisir le prochain modèle selon la tâche et le temps disponible. La comparaison TP4 de DeepSeek est optionnelle dans la matrice générale. |
| Jour 3 et suivants, service | Sur les configurations retenues, mesurer la route KServe avec les charges de préremplissage, multitour et capacité. Les 44 lignes `follow-up` permettent de choisir une variation de TP, de cap, de quantification ou de draft. | Répéter les finalistes en ordre alterné et retenir les requêtes réussies sous le SLO annoncé. |

## Moteurs et modèles ajoutés

Les points MI-076 à MI-079 comparent DeepSeek septembre en TP8/C1 sur vLLM, SGLang, ATOM et vLLM avec ATOM. Les points MI-080 et MI-082 à MI-085 couvrent ATOM natif sur Qwen, GLM Flash et Kimi Pro. Les lignes MI-086 à MI-100 couvrent Small 4, Medium 3.5 et Large 4. MI-101 est le témoin MAX sur Small 3.1. Les profils ATOM natif et MAX sont des essais de laboratoire. Qualifier les finalistes de service dans KServe avec vLLM ou SGLang. [Matrice, réglages et preuves](mi355x-runtime-matrix.md)

## Préparer une comparaison sur huit GPU

La [matrice CSV](../config/campaigns/mi355x.csv) contient **94 profils**. Le runner accepte 87 candidats sur 23 dépôts de poids et huit images épinglées, dont 56 vLLM, 30 SGLang et un vLLM avec plugin ATOM. Les sept autres restent visibles avec leur motif. MI-078, MI-080 et MI-082 à MI-085 utilisent ATOM natif et MI-101 utilise MAX. Le statut `ready` indique une recette exploitable par le client. Le chargement sur gfx950, les noyaux sélectionnés, la qualité et les performances restent à mesurer.

Utiliser **une réplique fixe**. TP8 réserve le nœud entier. Pour TP1, TP2 et TP4, réserver uniquement la largeur annoncée et contrôler l’absence de trafic concurrent pendant les mesures comparatives. Relever les GPU réellement actifs par rang. Diviser le débit par huit seulement si les huit GPU ont servi pendant toute la fenêtre. Un test de huit répliques TP1 répondrait à une autre question.

| Poids et objectif | Première paire KServe | Variation suivante et contrôle |
|---|---|---|
| DeepSeek V4.1 Flash 1017 natif, code | MI-001 vLLM et MI-102 SGLang, TP8/C1, 262 144 jetons | Contrôler le gabarit, l’effort, la résidence Engram et la politique de cache. MI-001 fixe Engram sur GPU et active le cache de préfixes. Relever les choix effectifs de MI-102. Côté vLLM, comparer 001/002 puis 003/004 pour isoler DSpark K5 dans chaque groupe. 003 change aussi le bloc et l’indexeur. |
| DeepSeek septembre, export et plugin | MI-006 natif et MI-008 Quark MXFP4, vLLM TP8 | MI-076/077/079 comparent vLLM, SGLang et le plugin à cache désactivé sur le même natif de septembre. Vérifier la classe chargée pour 079. |
| Qwen3.8 27B | MI-009/010 FP8 TP1 | MI-011 Red Hat MXFP4 et MI-012 AMD Quark AWQ MXFP4 sur vLLM. Évaluer les mêmes tâches avant de retenir un gain. |
| Gemma 4 31B IT | MI-026/027 Google BF16 TP1 | MI-028/030 FP8 bloc et MI-029 FP8 dynamique. Pour MI-031 BF16 Red Hat, comparer aussi gabarit et tokens. |
| GLM 5.3 Flash | MI-035/103 Z.ai FP8 TP4 | MI-033/034 Red Hat FP8, puis MI-038 à 041 avec spéculation. MI-042 change l’export vers AMD Quark. |
| GLM 5.3 complet | MI-046/104 Z.ai FP8 TP8 | MI-044/045 Red Hat FP8, puis MI-054/055 AMD MXFP4 avec attention FP8. MI-053 change aussi la largeur vers TP4. |
| Qwen4 35B A3B | MI-064/065 TP1, source FP8, MTP3 | 064 convertit les experts en MXFP4. MI-066 retire aussi MTP et le groupe mono. Relever la précision effective dans chaque image. |
| Kimi K3.1 Pro | MI-069/070 natif TP8 | MI-071/072 réduisent le contexte à 8 192 et la limite à quatre séquences. MI-073 change d’image SGLang. |
| Mistral Small 4 et Medium 3.5 | MI-086/088 et MI-090/092 FP8 TP1 | MI-087/089 et MI-091/093 TP2. Contrôler les appels d’outils et la mémoire maximale par rang. |
| Mistral Large 4 | MI-094 source FP8 convertie et MI-097 Quark préquantifié, vLLM TP4 | MI-095/098 ajoutent DSpark K3. MI-096/099 testent le décodage spécialisé. Sur 096, les activations changent aussi. MI-100 SGLang FP8 TP8 change plusieurs facteurs. |

Les paires de moteurs donnent vLLM puis SGLang. Comparer les résultats à messages sérialisés, budget de sortie, graine, effort, état du cache et charge identiques. Quand les backends ou les formats diffèrent, attribuer le résultat à la configuration complète. Les profils de code, de comparaison de runtime et de qualification Mistral imposent **C1** dans le plan et dans GuideLLM. Pour les autres profils, la grille client vient du dataset ou des paramètres GuideLLM. La limite de séquences du serveur reste un paramètre distinct.

## Remplir la grille pendant la qualification

**Plan de contrôle sur huit MI355X.** Chaque profil prêt passe une fois sur `unique-prompts-smoke`. Les 32 TP8, 23 TP4, 10 TP2 et 22 TP1 demandent 390 places GPU au total. Un groupe peut en fournir huit. Il faut donc au moins 49 groupes. Le [planificateur](../apps/engine/domains/campaigns/packing.py) atteint cette borne en conservant les largeurs et les révisions. Sans complément, 48 groupes sont pleins et le dernier utilise six GPU.

Pour remplir aussi le dernier groupe, ajouter **MI-016 sur `chatbot-multiturn`** après son smoke réussi. Ce contrôle Qwen 27B FP8 TP2 utilise les deux places restantes. Il compte comme un second workload, avec sa propre identité. Ne le lancer que si le service et son gabarit sont qualifiés.

| Composition d’un groupe | Groupes | Exemple |
|---|---:|---|
| 1 × TP8 | 32 | MI-001 puis MI-102, chacun seul |
| 2 × TP4 | 11 | MI-017 et MI-018 |
| 1 × TP4 et 2 × TP2 | 1 | MI-099, MI-016 et MI-023 |
| 4 × TP2 | 2 | MI-024, MI-032, MI-036 et MI-037 |
| 8 × TP1 | 2 | MI-009, 010, 026, 027, 064, 065, 011 et 012 |
| 6 × TP1 et 1 × TP2 complémentaire | 1 | MI-067, 068, 086, 088, 090, 092 et MI-016 sur le second workload |

Le tableau de bord propose **Plan MI355X** dans le panneau des cartes. Choisir la capacité disponible de 1 à 8, le dataset et, si nécessaire, un complément. La simulation utilise une grille vide. Elle ne modifie ni les cartes ni les services. Le même calcul est disponible en JSON et en CSV depuis le dépôt d’exécution.

```bash
uv run python -m scripts.mi355x --plan --gpus 8 --fill-with chatbot-multiturn --csv
uv run python -m scripts.mi355x --plan --gpus 6 --done MI-001 MI-102
uv run python -m scripts.mi355x --plan --gpus 8 --only MI-017 MI-016 MI-009 MI-026
uv run python -m scripts.mi355x --plan --dataset agentic-code --isolated
```

- **À chaque libération**, recalculer avec la capacité réellement disponible et les profils restants. `--only` limite la sélection et `--done` écarte les profils déjà traités ou indisponibles. Le JSON donne le motif de chaque exclusion. Le CSV ne contient que les travaux retenus. Les identifiants retirés restent vacants.
- **Placement.** `wave` commence à 1. `grid_col` et `grid_row` commencent à 0. Un travail occupe `tp` lignes contiguës à partir de `grid_row`. Ces lignes logiques ne désignent pas des périphériques physiques. Utiliser un InferenceService KServe et une route distincts par bras concurrent, même avec le même alias. Vérifier les GPU attribués, la topologie RCCL, le stockage, la mémoire hôte et la capacité du client. Ne pas lancer deux charges sur le même service.
- **Interprétation.** Les 392 places occupées sur 392 avec complément représentent un calcul à durées égales. Les chargements et les exécutions se terminent à des instants différents. Le scheduler peut enchaîner des cartes sur les lignes libérées avant la fin des autres. Relever les temps d’occupation réels et l’activité de chaque GPU séparément.
- **Comparaisons.** Conserver les contrôles partagés hors classement, en local ou dans une base de qualification distincte. Le runner des cartes écrit en base. Pour les mesures de latence, débit, mémoire et qualité, utiliser `--isolated`, lancer un seul bras à la fois sur un nœud sans trafic concurrent et alterner l’ordre. Le plan ne mesure ni les interférences ni le temps mural.

## Contrôle hors ligne et garage YAML

Depuis le dépôt d’exécution, ces commandes ne contactent ni le service ni la base. La troisième vérifie les 18 points AMD de l’atlas séparé retenus pour la campagne si sa configuration est disponible.

```bash
uv run python -m scripts.mi355x
uv run python -m scripts.mi355x --profile MI-001
uv run python -m scripts.mi355x --atlas "$ATLAS_ROOT/catalog/configurations.json"
```

Le sélecteur et la commande par profil indiquent les incompatibilités du registre. Pour les données synthétiques, le budget de travail inclut le plus grand préfixe et les entrées et sorties de chaque tour. Par exemple, `agentic-code` demande 4 096 + 48 × (2 048 + 512) = **126 976** jetons nominaux. Sur une fenêtre de 16 384, commencer par `unique-prompts-smoke`, puis `chatbot-multiturn`. Le nombre réel dépend du tokenizer et du gabarit. Pour les fichiers, vérifier le SHA et recompter l’historique de chaque requête.

Le contrat [PERF v3](../apps/engine/domains/benchmarks/datasets_v3/spec.py) fixe un budget de 237 056 jetons pour les préfixes et les 19 tours de `agentic-code-long-v3`. Réserver ce test aux profils de 262 144 jetons et contrôler la longueur avec le tokenizer servi. Les deux fichiers EVAL ont des empreintes provisoires à zéro dans le [registre](../config/datasets.yml). Ils restent bloqués jusqu’à la validation des fichiers et de leurs SHA-256. Leurs [seuils de contexte](../apps/engine/domains/benchmarks/dataset.py) sont 131 072 pour `agentic-code-long-v3-eval-sm` et 400 000 pour `agentic-code-long-v3-eval`. Ce dernier dépasse toutes les fenêtres de la campagne. Sélectionner explicitement les workloads pour éviter la sélection par défaut qui inclut EVAL.

1. Relever la version KServe installée, la ressource admise, le runtime et la version du moteur dans l’image retenue. Renseigner `RUNTIME_VERSION` avec la version constatée sous la forme `vllm-vX.Y.Z` ou `sglang-vX.Y.Z`. Le digest demeure l’identité de l’image, y compris pour les builds spécialisés.
2. Afficher le fragment du prédicteur et le rapprocher du rendu réel. Le fragment omet volontairement le type de ressource, la route, le stockage et les sondes du site. Le lecteur de campagne accepte un `InferenceService` avec un seul conteneur de prédiction explicite, ou le bloc `predictor.model` équivalent du rendu. Une installation différente exige de vérifier son adaptation avant la mesure.
3. Dans le dépôt GitOps privé, conserver `garage/<board>/<arm>/manifest.yaml`. Monter sous `/model` la révision vérifiée, confirmer le digest de la plateforme du pod, la ressource GPU, les sondes et la route. Garder les annotations `benchmark.io/model-repo`, `benchmark.io/model-revision`, `benchmark.io/runtime-version` et `benchmark.io/gpu-product`. Les valeurs décrivent les artefacts vérifiés par l’opérateur. Le lecteur compare exactement commande, arguments ordonnés et variables explicites de la recette. Les variables indirectes ou supplémentaires exigent une recette adaptée. Ne jamais intégrer de secret dans ce fichier.
4. Valider le fichier avec sa Route, son Ingress ou son URL de statut. En mode GitOps, contrôler la réconciliation et le pod servi après publication dans `drop-zone/<board>/<arm>/manifest.yaml`. Au repli, attendre la disparition du pod et la libération effective des cartes. En mode `existing`, le runner ne publie et ne retire rien. Vérifier que le fichier correspond au service KServe déjà démarré.

```bash
uv run python -m scripts.mi355x --profile MI-001 --runtime-version "$RUNTIME_VERSION"
uv run python -m scripts.mi355x --profile MI-001 --manifest "$DEPLOYMENT_YAML"
```

Le SHA-256 du manifeste porte sur ses octets exacts, commentaires et fins de ligne compris. Le SHA-256 de la recette distingue notamment les optimisations qui partagent le même nom servi. Une carte antérieure à ces empreintes doit être recréée après validation. Voir la [décision de traçabilité](adr/0007-mi355x-provenance.md). Le champ `preview`, lorsqu’il existe, concerne le kit de laboratoire distinct. Les profils MI-102 à 104 se préparent directement avec `scripts.mi355x`.

## Essai TP8 depuis le kit de laboratoire

Sur le Mac, `plan` fonctionne hors ligne. Sur l’hôte Linux avec Docker et des GPU disponibles, utiliser le stockage local prévu pour les poids et les résultats privés. Lancer `pull`, `doctor` puis `weights --fetch --verify` seulement pour l’image et le checkpoint sélectionnés. MI-001 nécessite environ **510,31 GB de fichiers de modèle**, plus le stockage de l’image, les caches et les temporaires. Pour le jeu de huit checkpoints initiaux, les arbres épinglés totalisent **3,495 TB décimaux**.

```bash
python3 bench.py plan ds vllm --coding
python3 bench.py pull ds vllm --coding
python3 bench.py doctor ds vllm --coding
python3 bench.py weights ds --fetch --verify
python3 bench.py start ds vllm --coding
python3 bench.py smoke
python3 bench.py smoke --tools
```

Le smoke emploie une réponse courte sans raisonnement. Le profil `--coding` utilise par défaut le corps ci-dessous pour `run` et `agent`. Le passer explicitement permet de relire la requête. Vérifier avec une réponse réelle que le parseur expose le raisonnement et la réponse finale. Le cap demandé de 98 304 jetons est une réservation maximale par réponse. Sur un contexte de 262 144, compter aussi le gabarit et tout l’historique avant de dépasser 163 840 jetons d’entrée.

```bash
BODY='{"temperature":1.0,"top_p":0.95,"chat_template_kwargs":{"thinking":true,"reasoning_effort":100}}'
python3 bench.py run --workloads code --c 1 --requests 8 --max-tokens 98304 --body "$BODY"
python3 bench.py agent --c 1 --requests 6 --max-tokens 98304 --body "$BODY"
python3 tools/retrieval.py --records 256 --cases 10
python3 bench.py stop
```

Reprendre avec `start ds vllm --coding --spec 5`, puis avec `--mono`, puis `--mono --spec 5`. Arrêter uniquement la session démarrée par le kit. Une API existante exposée via un tunnel peut être testée avec le client indépendant `tools/stream.py` et le pilote de code ; `bench.py run` et `agent` recherchent une session démarrée par le kit. Le profil de travail adopte top-p 0,95. La carte 1017 publie top-p 1. Pour tester cet écart, changer ce seul paramètre. [Carte 1017](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1017/blob/08c8657f02291e11b6f6b63e0e16014f8e748518/README.md)

## Mesures et contrôles

| Essai | Valeurs à conserver | Interprétation |
|---|---|---|
| Streaming C1, préfixes nouveaux | TTFT p50/p95 jusqu’au premier contenu ou raisonnement, temps au premier texte visible, débit de décodage médian par requête, sortie totale/temps mural, troncatures | Une rafale SSE peut contenir plusieurs jetons. Le TPOT client estime la moyenne entre premier et dernier bloc. Un seul bloc donne une valeur absente. |
| Cache froid puis réutilisé | Même suite de messages, serveur fraîchement lancé dans chaque bras. Amorcer explicitement le préfixe partagé pour le bras chaud. Relever les deltas de compteurs de tokens de cache et leur dénominateur sur la fenêtre mesurée. | Les compteurs avant/après de la suite peuvent aussi inclure le préflight et le warm-up. Isoler ces phases dans la télémétrie ou indiquer leur inclusion. Un compteur indisponible reste inconnu. |
| Draft K5 réel | Tokens proposés, acceptés, nombre de tours de vérification, débit et réussite des mêmes tâches | Décrire le dénominateur du taux d’acceptation. Le 812 tok/s publié utilisait une acceptation simulée. [Recette InferenceX](https://github.com/vllm-project/vllm/blob/61fffbc9c81d802c8c0b61cc647f5291e6f59f5f/recipes/models/deepseek-ai/DeepSeek-V4.1-Flash.yaml) |
| Deux tours avec outil | Fonction, JSON et identifiant corrects, reçu reproduit au tour suivant, taux de réussite et p95 des sessions réussies | Complète le streaming. Le pilote de code ajoute la correction du patch par des tests. |
| Service et clients Mac | Distinguer route KServe, tunnel et boucle locale. Exécuter DSH, Pi et OpenCode successivement avec même modèle et même tâche. Consigner version, prompt système, outils, nombre d’appels, retries, temps mural et tests passés. | Trois harnais peuvent fabriquer des contextes différents. Le résultat décrit le couple harnais + service. Garder une mesure directe de l’API comme témoin. |

Les huit requêtes du premier passage servent à détecter une panne. Pour comparer des queues de distribution, faire plusieurs centaines de requêtes par point quand le coût le permet et au moins trois répétitions des finalistes. Garder nombres d’échecs et de troncatures au dénominateur des tentatives. Présenter médiane et variation par répétition. Un plafond de contexte ne teste la qualité au-delà de 128k que si l’entrée atteint réellement cette longueur.

## Mesurer un endpoint KServe avec l’application

Passer le fichier privé contrôlé ci-dessus et le profil exact. Vérifier le pilote ROCm, les huit périphériques, BF16, RCCL, le maximum HBM par rang, la version chargée et la route avant le smoke. Le client vérifie que le nom demandé figure dans `/v1/models`. Ce contrôle ne prouve ni le contenu du montage ni les noyaux actifs. La première commande conserve un dossier local. La seconde écrit dans la base configurée et retire le dossier après validation de la transaction. [Workloads](../config/datasets.yml) · [Moteur GuideLLM](guidellm-benchmarking-stack.md)

```bash
uv run python -m apps.engine.main --target-deployment-filepath "$DEPLOYMENT_YAML" --campaign-profile MI-001 --datasets unique-prompts-smoke
uv run python -m apps.engine.main --target-deployment-filepath "$DEPLOYMENT_YAML" --campaign-profile MI-001 --datasets chatbot-multiturn --datasets agentic-code --write-to-remote-storage
```

Le smoke local ne qualifie pas les outils. Avant de passer à la seconde commande, contrôler une génération en flux, un appel de fonction valide et le retour de son résultat au deuxième tour. `agentic-code` est une charge synthétique. Le temps jusqu’au correctif validé exige le [pilote de code](mi355x-coding-pilot.md) et les tests associés. Fixer les seuils de qualité et de latence avant de classer les résultats. Un échec de chargement, de gabarit ou de parseur suspend le point concerné.

Étendre ensuite vers `unique-prompts`, `agentic-code-long` et les profils `prefill-intensive-{16,32,64,128}k-for-slo-threshold` dans les limites du service. Le kit utilise GuideLLM 0.9.0, l’application épingle 0.8.1. Indiquer version, forme des prompts, EOS, concurrence et nombre de répliques avant de mettre deux résultats côte à côte.

Les trois charges applicatives `agentic-code-long-v3*` dépendent de fichiers externes. Le jeu non noté a une empreinte attendue. Les deux jeux notés ont encore un SHA nul dans la configuration inspectée. Le grand jeu noté déclare 380 000 jetons d’entrée et dépasse le cap de 262 144. Leur promotion exige le corpus réel, son empreinte et un budget compatible. Le pilote public SWE-bench permet d’évaluer dès le premier créneau GPU un correctif avec ses tests.
