# Mesurer l’inférence et isoler les problèmes

## Construire une comparaison exploitable

| À fixer ou à relever | Pourquoi |
| --- | --- |
| Révisions du modèle et du tokenizer, quantification des poids et du cache KV, gabarit, paramètres d’échantillonnage | Un changement de sortie, de qualité ou de nombre de tokens peut modifier le débit apparent. |
| Modèle de GPU, cartes physiques et partitions logiques, HBM par rang, placement TP/répliques, versions pilote et ROCm, image par digest | Une version amont, un tag mutable ou une simple somme de HBM ne décrivent pas la configuration exécutée. |
| Requêtes identiques, distribution des longueurs d’entrée et de sortie, taux d’arrivée, concurrence, réutilisation des préfixes | Ces facteurs changent le coût de préremplissage, de décodage et la pression sur le cache. |
| Point de mesure, streaming, réseau/tunnel, échauffement, durée, répétitions et erreurs | Un appel local au moteur, un passage par SSH et la route KServe ont des coûts différents. |

Commencer avec une configuration qui renvoie des réponses correctes. Choisir ensuite **une** question, par exemple si deux répliques TP1 soutiennent plus de demandes qu’une instance TP2 sur les mêmes deux cartes. Garder les prompts, les conditions d’admission et la configuration de cache identiques. Changer la précision demande en plus un contrôle de qualité sur la même évaluation. [Méthode de mesure de l’atlas](../../reports/benchmark-insights.md) · [Guide vLLM sur ROCm](https://rocm.docs.amd.com/projects/ai-ecosystem/en/latest/optimization/vllm-v1-optimization.html)

**Lire les résultats ensemble.** Le TTFT est le délai avant le premier token vu par le client. L’ITL décrit les intervalles entre tokens successifs en streaming. Relever leurs distributions (p50/p95), la latence de bout en bout, le débit en tokens de sortie par seconde sur la fenêtre commune, le nombre de requêtes terminées et les erreurs. Pour du *goodput*, compter uniquement les requêtes satisfaisant tous les seuils annoncés pour la même requête. Publier le nombre de GPU physiques et de répliques effectivement actifs avant toute normalisation. [Définitions et limites](../../reports/benchmark-insights.md)

**Interpréter le matériel.** Une file qui s’allonge peut détériorer le TTFT alors que le débit global monte. Un gain de TP dépend du temps de calcul économisé face aux échanges RCCL. Relier une observation à la charge, à l’activité GPU, à la mémoire et aux journaux du moteur. La capacité d’un serveur à charger les poids ne détermine pas sa concurrence soutenable.

## Du symptôme à la vérification

| Symptôme | Vérification discriminante | Suite |
| --- | --- | --- |
| SSH répond, aucun GPU visible | Comparer le contexte de connexion et de calcul, la présence de `/dev/kfd`, de ROCm et de l’allocation GPU. | Confirmer la cible dédiée ou l’allocation auprès du fournisseur. |
| L’hôte voit les GPU, PyTorch en voit zéro | Comparer `amd-smi list`, les périphériques transmis, les groupes et `torch.version.hip`. | Corriger l’image ou la visibilité et reprendre le test dans le conteneur. |
| Échec au chargement | Consulter `docker ps -a`, puis `docker logs NOM`. Vérifier révision, shards, montage, liens et mémoire disponible **par rang**. | Distinguer modèle incompatible, poids absents et manque de HBM avant de modifier TP ou précision. |
| Mémoire épuisée sous charge | Comparer contexte maximal, requêtes simultanées, cache KV, autres processus GPU et mémoire réservée. | Réduire contexte ou concurrence pour isoler la cause. Abaisser aveuglément `--gpu-memory-utilization` peut encore réduire la place réservée au KV. |
| Tunnel ouvert, API inaccessible | Tester `/v1/models` depuis le nœud, puis depuis le poste. Vérifier port publié, adresse d’écoute et fin du chargement. | Réserver un port par instance et vérifier l’ID du modèle. |
| Mauvaises performances en multi-GPU | Vérifier le placement réel, puis la collective correspondant au trafic, avec le même nombre de rangs. | Comparer réplication et TP à qualité, nombre de cartes et charge constants. |
| Accès Docker refusé ou disque proche de la saturation | Examiner `id`, le montage et l’espace disponible sur le **volume concerné**. | Reconnecter la session si le groupe vient d’être accordé. Faire valider les droits ou déplacer les données vers le volume autorisé. |

En fin d’accès, vérifier la copie hors nœud avant sa restitution. Conserver les résultats, journaux opérationnels et réglages exacts dans l’espace d’exécution autorisé. Les comparaisons entre AMD et B300 exigent le même contrat de service, la même qualité et le même périmètre de mesure.

<!-- evidence: AAC-VLLM-ROCM -->
