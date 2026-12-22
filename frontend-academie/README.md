# Superstorm Académie

**Catalogue du 21 décembre.** Le [répertoire de recherche](../README.md#model-families) distingue 25 entrées. Les 18 leçons de ce parcours ont chacune une activité et des figures traduites. Les nouvelles fiches de recherche sont accessibles directement ici.

[Muse Glimmer 1.5 30B](../companies/meta/muse-glimmer-1.5-30b/README.md) · [NemoChonk Nano 95B A7B Preview](../companies/mistral-ai/nemochonk-nano-95b-a7b-preview/README.md) · [NemoChonk Flash 422B A24B Preview](../companies/mistral-ai/nemochonk-flash-422b-a24b-preview/README.md)


L’Académie propose dix parcours illustrés en français. Deux d’entre eux suivent un modèle de vision de l’apprentissage à l’inférence. Les autres couvrent la détection, la génération de texte, le déploiement KServe et OpenShift, le traitement des requêtes, l’ingénierie des noyaux GPU (NVIDIA Blackwell CUDA et AMD ROCm CDNA4) et les architectures de cache KV avec FlashInfer et `llm-d`. Les 313 notions et les 33 dossiers de publications comportent chacun un atelier illustré.

## Ouvrir l’application

Depuis ce dossier, avec Bun installé :

```sh
bun install --frozen-lockfile
bun run dev
```

Ouvrir **http://127.0.0.1:4174/**. La commande construit la version statique puis lance le serveur de lecture local. Pour choisir un autre port, définir `PORT`. Après une modification, reconstruire avec `bun run build` et recharger la page.

Pour la lecture hors ligne sur ordinateur, construire avec `bun run build`, puis ouvrir **dist/index.html** dans un navigateur. Distribuer le dossier `dist` entier pour conserver le code, les styles et les figures. Lorsqu’elle est servie en HTTPS (ou sur `localhost`), l’application expose un manifeste PWA (`manifest.webmanifest`), des icônes d’écran d’accueil et un Service Worker (`sw.js`) qui met en cache les fiches et les figures pour la consultation sans réseau. Les liens externes vers les publications nécessitent une connexion.

### Lire sur un téléphone

Connecter le téléphone et l’ordinateur au même Wi-Fi. Sur le Mac, relever l’adresse IP dans Réglages Système → Wi-Fi → Détails → TCP/IP. Depuis ce dossier, remplacer `192.168.1.42` par cette adresse et lancer la commande suivante. Le serveur écoutera sur cette interface. On peut le fermer avec `Ctrl+C`.

```sh
ACADEMIE_HOST=192.168.1.42 PORT=4175 bun run dev
```

Ouvrir l’adresse affichée dans le navigateur du téléphone, par exemple `http://192.168.1.42:4175/`.

Le bouton de menu en haut à gauche ouvre la bibliothèque. Dans une fiche, toucher le sommaire pour rejoindre une section. Quand les deux figures d’un atelier sont l’une sous l’autre, « Voir la variante » rejoint la seconde. Dans un exemple de code, « Retour à la ligne » permet de lire une commande longue sur la largeur de l’écran. « Copier » conserve la commande d’origine.

## Explorer

Dans le [laboratoire de convolution](http://127.0.0.1:4174/#/notion/convolution?section=laboratoire), déplacer la fenêtre pour relier les pixels lus, les coefficients du noyau et la case de sortie. Dans le [laboratoire DINOv3](http://127.0.0.1:4174/#/notion/dinov3?section=laboratoire), faire tourner les vecteurs ensemble, puis un seul, et comparer les matrices. Les graphiques des [résultats de DINOv2](http://127.0.0.1:4174/#/article/article-dinov2?section=resultat) reprennent les chiffres du tableau publié.

- Chaque notion et chaque article commence par le problème auquel il répond, puis montre un cas où cette idée permet de calculer, choisir ou diagnostiquer quelque chose. « Source du mécanisme » donne le passage de référence. Le lien voisin ouvre directement la figure ou l’atelier. La recherche « à quoi sert le cache KV » mène à la rubrique correspondante.
- La barre latérale classe les 313 notions en 12 chapitres et 66 sous-thèmes, et les 33 articles en 10 thèmes. Ouvrir un lien direct déplie sa branche. Les flèches du clavier permettent de parcourir les éléments et de développer ou replier les branches. La recherche inclut les termes français et anglais des fiches, les exemples et les tableaux des articles. Une expression trouvée dans un passage permet d’ouvrir directement la section correspondante. Le raccourci est `⌘K` sur macOS ou `Ctrl+K` sur les autres plateformes.
- Dans [Du modèle au moteur](http://127.0.0.1:4174/#/notion/runtime?section=execution), choisir un des 18 modèles et suivre ce que le moteur conserve en lisant le prompt puis le premier token généré. Chaque fiche présente aussi ce parcours juste après son exemple chiffré, par exemple [gpt-oss-120b](http://127.0.0.1:4174/#/notion/modele-gpt-oss-120b?section=execution). Dans le [simulateur](http://127.0.0.1:4174/#/notion/requete-jusqu-au-gpu?section=trace), comparer deux architectures fictives à 8 ou 2 têtes KV, puis changer le préfixe et le lieu du décodage. Distinguer les positions recalculées, le cache logique, les pages et la copie entre processus.
- Ouvrir `#/parcours/moteurs-et-dynamo` pour suivre le routage, la formation d’un lot et le déplacement du cache KV. Dans `#/notion/requete-jusqu-au-gpu?section=trace`, modifier le préfixe en cache sur A puis placer le décodage sur B. Les deux quantités à comparer sont le nombre de positions à calculer et le volume à copier. Le parcours `#/parcours/du-modele-au-kernel` poursuit la lecture avec les formes de tenseurs, le choix du backend, FlashInfer, la fusion et la lecture d’une trace GPU, complété par `#/parcours/ingenierie-noyaux-cuda-rocm` (NVIDIA Blackwell SM103 vs AMD CDNA4 `gfx950`, banques SMEM/LDS, TMA/LDS, FlashInfer, AITER/CUTLASS, NSA, MoE, megakernels et profilage) et `#/parcours/architectures-kv-et-service-distribue` (MLA, FlashInfer BSR, NSA, vAttention CUDA VMM, Mamba-2/SSD, Mooncake, `llm-d` et OpenShift/KServe). Les laboratoires `#/notion/flashinfer?section=laboratoire`, `#/notion/memoire-partagee-lds?section=laboratoire`, `#/notion/transferts-asynchrones-tma?section=laboratoire`, `#/notion/noyaux-moe-groupes?section=laboratoire` et `#/notion/llm-d?section=laboratoire` permettent de manipuler l’équilibrage `plan()` / `run()`, la cascade BSR, les conflits de banques XOR, le pipelining TMA/LDS, le chevauchement TBO et la courbe Roofline log–log B300/MI355X.
- Le chapitre `#/chapitre/these` rassemble 19 notions du manuscrit du 12 novembre 2026. Pour retrouver un passage, ouvrir « Sources et passages » sur la fiche. La notice donne la page physique de `main.pdf`, la rubrique et le fichier Typst. Dix fiches de vision déjà présentes ont aussi un renvoi au manuscrit. Les liens vers les publications publiques s’ouvrent directement.
- Sur la page d’accueil, choisir un token met en évidence la ligne correspondante de la table de plongements et les coordonnées de son vecteur.
- Sur chacune des dix-huit fiches de modèles, l’explication de son utilité mène au schéma d’architecture. Par exemple, `#/notion/modele-gemma-4-31b-it?section=architecture` montre les chemins local et global de Gemma, `#/notion/modele-inkling-2-mini?section=architecture` déplie le cœur bouclé d’Inkling 2 Mini et `#/notion/modele-qwen4-35b-a3b?section=architecture` sépare la table PLE, GDN/QSA et le cache KV NVFP4 de Qwen4 35B A3B. Choisir un repère explique ce qui est lu ou conservé. Agrandir le détail isole la zone correspondante. Un calcul guidé et une question permettent ensuite de vérifier sa prédiction. La carte des couches (`?section=carte`) conserve l’ordre et la révision de la configuration. Chaque cellule mène à la notion associée.
- Chaque atelier donne les données de départ d’un problème concret. À l’ouverture, « Comparer au départ » affiche le point de départ et la première variante. On peut désactiver la comparaison pour ne lire qu’un état. Revenir au point de départ montre le dessin une seule fois et conserve le réglage pour la variante suivante. La réponse dépliable explique comment transposer le raisonnement quand une hypothèse change. L’encadré « Cas documenté » renvoie à la publication ou au guide technique.
- La section « Pas à pas » décompose un mécanisme sur chaque fiche et dans chaque dossier. Les flèches du clavier changent l’étape. Chaque figure peut être agrandie. Un lien comme `#/notion/ibm-cloud-container-registry?section=pas-a-pas` ouvre la séquence directement. Le parcours `#/parcours/icr-openshift` relie les cinq fiches IBM aux notions de digest et de readiness.
- Comparer `#/notion/modele-gpt-oss-120b?section=carte` et `#/notion/modele-nemotron-3-super-120b-a12b?section=carte` pour distinguer une alternance locale et globale d’une suite de blocs Mamba, MoE et attention. `#/notion/modele-mistral-small-4?section=architecture` détaille le cache latent. `#/notion/modele-nemotron-3-ultra-550b-a55b?section=architecture` distingue les états récurrents de l’historique KV.
- La section « Code et commandes » fournit l’extrait, le résultat attendu et son interprétation. Un exemple Python peut se copier ou se télécharger avec ses données associées lorsqu’il en faut. Les scripts des dix-huit cartes de modèles se lancent depuis la racine du dépôt. Les commandes d’observation de plateforme précisent l’outil, l’accès nécessaire et les champs à examiner. Pour partager une section précise, utiliser par exemple `#/notion/kserve?section=code` ou `#/notion/scalaire?section=atelier`.
- Le lecteur peut agrandir les figures du guide iCTrainer et consulter leurs annotations. Les illustrations pédagogiques du guide fourni conservent leur attribution. Deux figures reproduites dans le guide portent le crédit de leur publication d’origine. La licence générale du dépôt ne confère aucun droit supplémentaire sur ces éléments tiers.
- Chaque dossier d’article propose un schéma original avec des zones à examiner et à agrandir. Il explicite les termes, déroule le mécanisme et un exemple construit, puis détaille le protocole et les limites d’une comparaison publiée. Les renvois ouvrent le passage cité dans la révision du PDF. Une question avec réponse dépliable permet de tester sa compréhension. Les versions et le routage de l’installation KServe réelle restent à établir.

### Préentraînement visuel et inférence ONNX

| Question | Où la travailler dans l’application |
| --- | --- |
| Que doit prédire un modèle sans étiquettes ? | Ouvrir `#/parcours/preentrainement-visuel`. Les laboratoires de MAE, DINOv2 et DINOv3 montrent les pixels à reconstruire, les distributions de l’enseignant et les ressemblances entre paires de régions. |
| Comment lire les résultats des articles ? | Dans la bibliothèque d’articles, ouvrir MAE, DINOv2 ou DINOv3. Chaque dossier relie une comparaison chiffrée à la page correspondante du PDF. |
| Quel processeur exécute une opération ONNX ? | Ouvrir `#/parcours/inference-onnx`. Suivre une projection numérique sur CPU, puis examiner le placement avec CUDA, TensorRT et OpenVINO. Le premier atelier fournit le code Python qui crée le fichier ONNX et vérifie sa sortie de référence sur CPU. |

### Explorer les tables, les moteurs locaux et les interconnexions

| Question | Où la travailler |
| --- | --- |
| Deux motifs peuvent-ils lire la même ligne de poids ? | Chercher « Manipuler la table Engram ». Modifier le motif puis la porte du simulateur. Le dossier de l’article Engram relie l’expérience aux équations et aux mesures publiées. |
| Qu’y a-t-il dans le fichier et quel matériel le lit ? | Ouvrir GGUF, puis llama.cpp pour suivre le chargement, le placement des couches et le décodage. |
| Comment savoir si un calcul utilise le NPU Qualcomm ? | Partir du NPU, puis ouvrir QNN et le partitionnement du graphe pour examiner les opérateurs attribués à chaque périphérique. |
| Comment les GPU de deux machines échangent-ils leurs données ? | Commencer par NVIDIA InfiniBand pour identifier le lien et le débit, puis suivre les tampons dans GPUDirect RDMA. |

### Noyaux GPU, CUDA, ROCm, FlashInfer et cache KV

| Question | Où la travailler dans l’application |
| --- | --- |
| Comment fonctionnent FlashInfer (`BSR`, cascade de préfixes et `plan()` / `run()` dans CUDA Graph) ? | Ouvrir `#/notion/flashinfer?section=laboratoire` (équilibrage Split-KV sur 4 SM, matrice BSR partagée, chronologie CPU/GPU) et le dossier `#/article/article-flashinfer`. |
| Comment fonctionnent Blackwell SM103 et CDNA4 `gfx950` au niveau matériel ? | Ouvrir `#/parcours/ingenierie-noyaux-cuda-rocm` (SM vs CU/XCD, Warp-32 vs Wave-64, banques SMEM/LDS, TMA/`buffer_load_lds`, compilation PTX/AMDGCN, AITER/CUTLASS, GEMM, MoE, megakernels et profilage `nsys`/`rocprofv3`). |
| Comment supprimer un conflit de banques, pipeliner TMA/LDS ou situer le basculement Roofline ? | Manipuler `#/notion/memoire-partagee-lds?section=laboratoire` (banques XOR), `#/notion/transferts-asynchrones-tma?section=laboratoire` (TMA/LDS), `#/notion/noyaux-moe-groupes?section=laboratoire` (MoE & TBO) et `#/notion/llm-d?section=laboratoire` (courbe Roofline SVG B300/MI355X & budget KV/NIXL). |
| Comment MLA, NSA, vAttention, Mamba-2, Mooncake, FlashInfer et `llm-d` s’articulent-ils sous OpenShift/KServe ? | Ouvrir `#/parcours/architectures-kv-et-service-distribue` ainsi que les huit dossiers d’articles illustrés (FlashAttention-3, FlashAttention-4, DeepSeek-V2 MLA, Mamba-2 SSD, Mooncake, FlashInfer, NSA et vAttention). |

## Contenu et vérification

Les notions se trouvent dans `src/content/`, leurs motivations et usages ainsi que ceux des articles dans `src/purposes/`, les dossiers de lecture dans `src/readings/` et les études de cas dans `src/ateliers/`. Chaque dossier de modèle sous `companies/` réunit le rapport, le schéma `architecture-flow.svg` et sa lecture française `architecture-reading.json`. La construction embarque la géométrie du rapport avec les libellés français des attributs `data-fr`. Les titres et descriptions accessibles proviennent de la lecture française. Les autres illustrations se trouvent dans `public/figures/`. Les pixels de la bottine et du pull proviennent des deux premiers exemples de test de Fashion-MNIST. [Licence de Fashion-MNIST](public/figures/ateliers/Fashion-MNIST-LICENSE.txt).

La construction résout les citations et embarque les notices utilisées. Le 12 décembre 2026, les configurations des dix-huit modèles de référence étaient identiques entre les révisions épinglées et les têtes consultées sur le Hub. Quatre fiches README avaient évolué. Les études conservent leurs révisions épinglées. Les versions stables relevées étaient **vLLM 0.35.0**, **SGLang 1.0.0**, **KServe 0.21.0** et **NVIDIA Dynamo 1.7.1**. KServe 0.22.0-rc1 était une préversion. Les branches de développement et les canaux nocturnes sont suivis séparément. La version installée de KServe, ses ressources et le moteur déployé restent à confirmer. [Registre des sources](../evidence/sources.json) · [Identités amont](../evidence/upstreams.lock.json).

```sh
bun run check
bun run build
bun run test
```

La vérification contrôle la couverture de l’arborescence, les liens entre fiches, les parcours, les pages citées, les coordonnées des repères graphiques, les tableaux et les dix-huit cartes. Les tests de navigation utilisent Chromium installé par Playwright (`bunx playwright install chromium`).

Les tests mobiles vérifient la recherche, la conservation de la section lue après rotation, le texte agrandi et les commandes tactiles. Ils contrôlent notamment les décimales de la grille INT4, les tailles de lot TensorRT, les scores comparés dans les articles, les cartes de couches et la sélection de pixels.

Playwright émule un Pixel 7 dans Chromium. Pour rejouer ces parcours avec un profil iPhone 13 dans WebKit, installer `bunx playwright install webkit`, puis lancer `ACADEMIE_TEST_WEBKIT=1 bun test tests/mobile.test.ts tests/request-trace.test.ts`. Cette émulation ne couvre pas tous les comportements d’un appareil physique, notamment le clavier virtuel et les barres du navigateur.
