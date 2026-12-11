# Travailler sur AMD Accelerator Cloud

Ce guide suit le parcours d’un nœud dédié AMD Instinct MI355X, de la première connexion à l’interprétation d’une mesure d’inférence. Commencer par vérifier **où le shell s’exécute et quels GPU il voit**. Une session SSH réussie valide le compte sur cet hôte. L’accès au calcul se vérifie séparément.

| Question | Guide | Ce qui permet de poursuivre |
| --- | --- | --- |
| Comment entrer, travailler à distance et récupérer les fichiers ? | [Accès SSH et données](acces/README.md) | Identité d’hôte vérifiée, clé acceptée, transfert testé |
| Comment demander des MI355X depuis le tableau de bord ? | [Obtenir un workload GPU dans Plexus](acces/plexus.md) | Workload passé à Running et cartes visibles dans son terminal |
| Les GPU et le stockage sont-ils disponibles depuis le conteneur ? | [Nœud, ROCm et communications](materiel/README.md) | Inventaires hôte et conteneur cohérents avec l’allocation |
| Quel modèle est réellement chargé et avec quel moteur ? | [Cache, AIM et vLLM](inference/README.md) | Révision du modèle, image, GPU et configuration effective identifiés |
| Quelles recettes qualifier sur MI355X pour un agent de code ? | [Modèles, versions et comparaisons](inference/mi355x.md) | Artefact, moteur et tâche identifiés pour chaque comparaison |
| Comment comparer deux configurations et diagnostiquer un écart ? | [Mesures et diagnostic](mesures/README.md) | Même charge, même périmètre et même critère de qualité |

### Choisir le bon parcours AAC

- **Nœud dédié en SSH avec Docker**. Utiliser la destination communiquée pour l’allocation. Vérifier les périphériques, le stockage et le moteur local. C’est le parcours développé ici.
- **Cluster Bare Metal géré par Slurm**. Le serveur de connexion donne accès à l’ordonnanceur. Identifier la partition autorisée avec `sinfo`, demander une allocation selon les paramètres fournis par AMD, puis faire les vérifications GPU dans le contexte de calcul attribué. [Guide Slurm AAC](https://aac.amd.com/help/bare-metal/accessing-the-cluster/)
- **Plexus**. Partir de l’équipe, de la file et de l’application accordées dans le portail. Suivre l’état du workload puis ouvrir son propre terminal. Un compte Plexus et une autorisation SSH Bare Metal ont des modalités distinctes. [Parcours dans le tableau de bord](acces/plexus.md) · [Présentation AAC](https://aac.amd.com/help/) · [Accès Bare Metal](https://aac.amd.com/help/bare-metal/overview/)

### Sur le poste de travail

Les paramètres de la session et son état figurent dans `amd/instructions_importants.md` si ce fichier privé est présent. La [clé publique d’inscription](aac-benchmark.pub) peut être transmise au formulaire AMD. Un clone Git récupère cette partie publique. Chaque poste qui se connecte doit disposer d’une identité privée autorisée.

Les guides décrivent des vérifications et des choix de configuration. Les mesures d’exécution restent dans le dépôt d’exécution. Avant de partager un changement, appliquer les [règles de publication](AGENTS.md). Les identifiants de sources `AAC-*` se résolvent dans le [registre de l’atlas](../evidence/sources.json).

<!-- evidence: AAC-BAREMETAL AAC-OVERVIEW AAC-SLURM -->
