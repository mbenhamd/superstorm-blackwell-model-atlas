# Tâches de qualification du benchmark AMD

L’application doit pouvoir mesurer chaque profil AMD compatible avec le même moteur de benchmark, depuis un endpoint déjà démarré jusqu’au résultat dans PostgreSQL et la console. Le moteur d’inférence, la révision des poids et le nombre de GPU varient selon le profil. Le [manifeste de campagne](../config/campaigns/mi355x.csv) donne les candidats. Une ligne en attente reste visible avec son motif.

État initial au commit `3e96736`. Chaque case est une tâche ouverte. Pour la fermer, consigner le commit, le test ou le run, le résultat et les limites. Un comportement déjà couvert peut être validé par son test existant. Pour les changements de code, faire une première revue CodeRabbit du lot, traiter les remarques, puis relancer la revue sur le diff corrigé et conserver le SHA relu. Les identifiants de campagne `MI-…` désignent des essais matériels, les identifiants `AMD-…` ci-dessous désignent des travaux sur l’application.

| Ordre | Tâche | Dépendances |
|---|---|---|
| 1 | AMD-01 fixe la référence d’acceptation | Aucune |
| 2 | AMD-02, 03, 05 et 07 traitent respectivement les données PERF, l’évaluation, PostgreSQL et le runner | Peuvent commencer en parallèle |
| 3 | AMD-04 fixe l’identité des requêtes, AMD-06 la sémantique des métriques et AMD-08 la restitution | Aligner les contrats communs avant intégration |
| 4 | AMD-09 raccorde les profils AMD au parcours existant | AMD-04, 06, 07 et 08 |
| 5 | AMD-10 qualifie une première mesure de bout en bout et sa portabilité | AMD-01 à 09 pour les fonctions exercées |

### AMD-01 · Référence de reproduction et inventaire — P0

- [ ] Désigner le commit et l’inventaire de l’édition à reproduire. Attribuer à chaque chemin un propriétaire et un mode de vérification. Pour une copie autorisée, vérifier les octets à la révision déclarée. Pour un fichier réimplémenté, vérifier le contrat observable. Documenter le sens des dépendances et résoudre les attributions contradictoires des scripts, des fichiers web et des outils de build.
- **Recette.** Deux instantanés de la même révision, avant et après le build web, donnent le même inventaire Git. Ajouter un fichier suivi inattendu ou modifier un fichier verrouillé fait échouer le contrôle. Une référence historique indisponible donne un statut explicite. Les règles de cette édition et ses propres tests restent exécutables. [Règles du dépôt](../AGENTS.md)

### AMD-02 · Octets et composition des jeux de performance — P0

- [ ] Tracer la chaîne du corpus à l’empreinte du JSONL. Figer les entrées, la version du tokenizer, son vocabulaire et son empreinte, le générateur pseudo-aléatoire, les règles de longueur, les suffixes et l’ordre de sérialisation. Comparer le générateur local à une référence autorisée avant toute revendication de compatibilité historique. Le générateur local construit aujourd’hui un corpus de 4 096 identifiants de jetons.
- **Recette.** Deux constructions indépendantes avec les mêmes entrées produisent les mêmes octets. Vérifier l’empreinte attendue du registre et les 300 conversations réparties en 75/150/75, avec des pools de dépôts de 24/48/12. Modifier une entrée doit être détecté. Un hash différent exige une investigation ou une nouvelle version du dataset. [Générateur](../apps/engine/domains/benchmarks/datasets_v3/corpus.py) · [Paramètres](../apps/engine/domains/benchmarks/datasets_v3/spec.py) · [Registre](../config/datasets.yml)

### AMD-03 · Jeu d’évaluation, preuves et notation — P0

- [ ] Définir les champs d’entrée requis, la sélection des premiers tours, la graine par conversation et par tour, la limite de tentatives et la solution de repli. Fixer la règle des distracteurs et les champs de preuve exportés, dont les empreintes des documents et des questions. Vérifier que le correcteur retrouve la bonne question après réordonnancement. Faire l’inventaire des contrôles PERF et EVAL dans leur ordre réel.
- **Recette.** Une fixture inclut une réponse littérale, une valeur numérique du programme, des questions proches et un cas qui épuise les candidats. Vérifier sélection, absence de fuite de réponse, jointure du correcteur et reproductibilité du manifeste. Les deux entrées EVAL du registre ont une empreinte tout-zéro. Le chargeur la traite comme une empreinte absente. Enregistrer et vérifier le hash réel des mêmes octets sur chaque modèle avant de comparer les scores. [Constructeur](../apps/engine/domains/benchmarks/datasets_v3/eval_builder.py) · [Vérificateur](../apps/engine/domains/benchmarks/datasets_v3/verification.py) · [Tests du correcteur](../tests/engine/domains/benchmarks/test_eval_grader.py)

### AMD-04 · Amendements de requête et identité d’expérience — P0

- [ ] Distinguer les corps de sondes des transformations effectivement appliquées à une requête mesurée. Tracer les suppressions ou renommages de paramètres, les réglages réellement acceptés et leur effet sur la clé canonique de configuration. Vérifier la prévalidation du tokenizer, les paramètres explicites du modèle et la limite totale entrée + sortie.
- **Recette.** Deux configurations équivalentes ont les mêmes sept axes après normalisation. Un changement effectif de modèle, précision, moteur, cache, spéculation ou politique de requête reste identifiable. Un paramètre ignoré ou refusé apparaît dans le résultat de qualification. Un rapport ancien est relu sous son contrat d’origine. [Sondes](../apps/engine/infra/endpoint_probe.py) · [Identité](../apps/engine/models/run_identity.py) · [Prévalidation](../apps/engine/domains/benchmarks/eval_preflight.py)

### AMD-05 · PostgreSQL, concurrence et reprise des anciens résultats — P0

- [ ] Tester création neuve et mise à niveau d’une base de test contenant des cartes et résultats anciens. Les colonnes `grid_row`, `grid_col`, `gpu_footprint` et `early_stop_settings` existent déjà dans le DDL courant. Vérifier leur usage de bout en bout, le remappage des anciens statuts, les colonnes obsolètes et les anciens arguments de rapport. Identifier les scripts qui écrivent, les triggers et la projection appliquée aux données persistées.
- **Recette.** Deux écrivains concurrents sur la même identité acquièrent le verrou avant la vérification d’existence. Un conflit au milieu d’un lot annule tout le lot. Un export puis deux imports dans une autre base conservent les sept axes, les métriques et les valeurs nulles, sans doublons. Sur un environnement de test passant par une passerelle gérée, relever le schéma effectivement sélectionné avant d’annoncer ce support. [DDL](../scripts/db/create_scheduled_experiments_table.py) · [Écriture transactionnelle](../apps/engine/domains/benchmarks/database.py) · [Test interbases](../tests/scripts/test_backfill_results.py)

### AMD-06 · Débit par utilisateur et latences — P0

- [ ] Documenter pour chaque métrique sa population, son unité et son dénominateur. Le code courant calcule les percentiles à partir des débits de requêtes réussies. Un ancien format peut fournir seulement des percentiles d’ITL. Conserver la provenance et nommer séparément les deux méthodes. Distinguer TTFT réseau, temps au premier texte visible, débit de décodage, débit agrégé et durée de la tâche.
- **Recette.** Une fixture aux latences asymétriques révèle une inversion de percentile ou une erreur secondes/millisecondes. Pour une dérivation réciproque, 2 ms au p05 d’ITL correspondent à 500 jetons/s au percentile complémentaire, sous la convention explicitée. Vérifier séparément le calcul direct par requête, le cas zéro, les mesures manquantes et l’import de rapports anciens. Les deux méthodes gardent leur libellé jusque dans la console. [Calcul local](../apps/engine/domains/benchmarks/database.py) · [Tests de persistance et de métriques](../tests/engine/domains/benchmarks/test_database.py)

### AMD-07 · Runner, lecture de flux et annulation — P1

- [ ] Vérifier les arguments réellement transmis à la CLI, la destination de stockage choisie, les options du ladder, les lignes de progression sans retour final, et qui écrit et relit le motif d’arrêt. Fixer le comportement d’une carte encore en file et celui d’une carte déjà en cours. Tester annulation, libération de la grille, terminaison du worker et reprise après interruption.
- **Recette.** Des tests couvrent les arguments dans l’ordre, la dernière ligne complète reçue sans saut de ligne, un dernier fragment JSON incomplet, une annulation avant démarrage et une annulation pendant le travail. Deux échecs SLO provoquent l’arrêt prévu. Vérifier les artefacts et la base séparément. Distinguer tests simulés et tests PostgreSQL réellement exécutés. [Runner](../apps/engine/domains/scheduling/runner.py) · [Tableau](../apps/engine/domains/scheduling/board.py) · [Lecture de progression](../apps/engine/domains/benchmarks/progress.py) · [Ladder](../apps/engine/domains/benchmarks/ladder.py)

### AMD-08 · Contrat API, catalogue et affichage des mesures — P1

- [ ] Figer l’ensemble des opérations publiques de cette application. À la révision initiale, le test local attend 22 opérations et compare l’ensemble exact. Vérifier que les routes API précèdent la route générique du frontend, que les mutations en conflit ont le bon code et que le catalogue de secours reste lisible selon le contrat hors ligne. Contrôler les lecteurs de datasets, le cache du catalogue et les constructeurs de vues de comparaison et de débit soutenable.
- **Recette.** Le test OpenAPI compare méthodes et chemins. Tester les modes avec et sans base, l’expiration du cache et l’absence de secrets dans les diagnostics. Une référence publiée et une ligne planifiée n’entrent jamais dans le classement mesuré. Les résultats CLI, API et web concordent pour une même identité. [Test OpenAPI](../tests/api/test_openapi_contract.py) · [API](../apps/api/main.py) · [Vues](../apps/engine/domains/dashboard)

### AMD-09 · Sélectionner tout profil AMD depuis l’application — P1

- [ ] Raccorder le manifeste à la sélection d’un endpoint existant et au parcours moteur → API → console. Réutiliser les objets de métadonnées et le scheduler existants. Préserver révision des poids, digest d’image, moteur et plugin effectifs, TP, contexte, précision et paramètres. Vérifier le modèle servi avant chaque run. Une empreinte ou une capacité invérifiable reste signalée.
- **Recette.** Parcourir automatiquement tous les identifiants de campagne. Tester au moins deux familles et deux moteurs avec des endpoints simulés, dont un couple vLLM natif / plugin distinct. Une ligne en attente explique son blocage et ne lance aucun appel. Une tâche non compatible avec la fenêtre disponible ou les outils demandés reste visible avec son motif. Les essais utilisent les mêmes entrées et préservent les différences de tokenizer et de réglages effectifs. [Manifeste](../config/campaigns/mi355x.csv) · [Matrice des moteurs](mi355x-runtime-matrix.md)

### AMD-10 · Première mesure AMD et passage aux autres modèles — P1

- [ ] Valider un premier parcours avec MI-001, DeepSeek 1017, TP8, un client et 262 144 jetons de contexte. Relever TTFT, temps au premier texte visible, débit de sortie, erreurs, troncatures, réussite d’un appel d’outil multitour et temps jusqu’à un correctif validé. Relever le cache et l’acceptation réelle du draft quand le moteur les expose. Conserver les résultats du client et du serveur avec leur périmètre.
- **Recette.** Retrouver la même expérience dans la CLI, PostgreSQL, l’API, la console et après import dans une seconde base. Répéter sur une autre famille, par exemple Mistral, puis ouvrir le reste de la campagne selon les capacités observées. Les mesures d’un profil ne sont attribuées à aucun autre. Un test de compatibilité ou une valeur publiée reste étiqueté comme tel. [Plan MI355X](mi355x-campaign.md) · [Pilote de code](mi355x-coding-pilot.md)
