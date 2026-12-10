# Vérifier le nœud MI355X et le conteneur ROCm

## Inventaire avant utilisation

La MI355X emploie l’architecture CDNA 4 (`gfx950`) et fournit 288 GB de HBM3E par carte. Un exemple à huit cartes représente **2 304 GB nominaux répartis sur huit GPU**. Pour charger un modèle, compter sur chaque GPU les poids qui y résident, le cache KV, les activations, les espaces de travail et la marge du moteur. [Fiche MI355X](https://www.amd.com/en/products/accelerators/instinct/mi350/mi355x.html) · [Architecture MI350](https://rocm.docs.amd.com/en/docs-10.0.0/reference/gpu-arch/mi350.html) · [Calcul mémoire](../../reports/memory-math.md)

| Depuis le shell de calcul | Ce qu’on vérifie |
| --- | --- |
| `amd-smi list`, `amd-smi partition --current` | Nombre et identité des périphériques logiques, mode de partition. Vérifier la syntaxe dans l’aide de la version installée. |
| `amd-smi monitor --watch 1` | Échantillonnage chaque seconde de l’activité, de la puissance et de la température selon les capteurs disponibles. Arrêter avec Ctrl‑C. |
| `rocminfo` | Agents GPU et architecture. Le premier agent peut être un CPU. |
| `ls -l /dev/kfd /dev/dri/renderD*` | Interface de calcul et périphériques de rendu présents, avec leurs droits. |
| `findmnt -M /scratch`, `df -h /opt`, `docker image ls --digests` | Montage de travail, espace pour le cache, références des images locales. |
| `rvs -g` si installé | GPU que ROCm Validation Suite peut tester. L’énumération seule ne teste ni la stabilité ni le débit. |

Si un binaire manque, vérifier le chemin fourni pour ROCm avant de conclure à son absence. Si `/dev/kfd`, le montage et les outils manquent ensemble, confirmer que la session aboutit bien au nœud GPU prévu. [AMD SMI](https://rocm.docs.amd.com/projects/amdsmi/en/latest/how-to/amdsmi-cli-tool.html) · [Guide RVS](https://rocm.docs.amd.com/projects/ROCmValidationSuite/en/latest/ug1main.html)

## Le conteneur voit-il les mêmes GPU ?

Choisir une image **PyTorch ROCm** déjà inventoriée et renseigner `TORCH_IMAGE` avec sa référence exacte. Sur un nœud dédié où toutes les cartes sont attribuées, le test suivant énumère les GPU dans un conteneur éphémère. Le pilote reste celui de l’hôte. PyTorch sur ROCm expose les GPU derrière l’API `torch.cuda` et la version HIP dans `torch.version.hip`. [ROCm dans Docker](https://rocm.docs.amd.com/projects/install-on-linux/en/latest/how-to/docker.html) · [PyTorch sur HIP](https://docs.pytorch.org/docs/stable/notes/hip.html)

```bash
docker run --rm --pull=never --device=/dev/kfd --device=/dev/dri --group-add video \
  "${TORCH_IMAGE:?définir une image PyTorch ROCm locale}" \
  python -c 'import torch; print(torch.__version__, torch.version.hip, torch.cuda.device_count())'
```

Sur un hôte partagé, passer seulement les périphériques de rendu attribués, ou utiliser la sélection de périphériques du toolkit AMD. Passer tout `/dev/dri` donne accès à toutes les cartes. Contrôler aussi les groupes propriétaires des périphériques. Si l’image exécute PyTorch sans privilèges, transmettre au besoin les GID requis (`video` ou `render` selon le système). Une variable de visibilité sert au placement du processus. Vérifier ensuite le nombre effectivement vu dans chaque conteneur. [Restriction des périphériques Docker](https://rocm.docs.amd.com/projects/install-on-linux/en/latest/how-to/docker.html#restricting-gpu-access)

## Cartes, partitions et communications

**SPX/NPS1** expose une carte entière. **DPX/NPS2** sur MI355X divise une carte en deux partitions de calcul de 144 GB nominaux chacune. Huit cartes ainsi configurées peuvent exposer seize GPU logiques. La bande passante et la capacité physique du nœud restent à partager. Les combinaisons admises dépendent du pilote et du mode de déploiement. Un changement de partition touche les autres processus du nœud et peut imposer le rechargement du pilote. Le réserver à une fenêtre autorisée sur un nœud libre. Relever les modes avant et après toute intervention. [Architecture et partitions MI350](https://rocm.docs.amd.com/en/docs-10.0.0/reference/gpu-arch/mi350.html)

**MPI** lance les processus et **RCCL** exécute les collectives entre GPU. Pour comprendre un coût de parallélisme tensoriel, comparer `all_reduce_perf` à taille de message, type et nombre de rangs identiques. Pour les échanges entre experts d’un MoE, `alltoall_perf` explore un autre motif. Utiliser la pile MPI construite pour ROCm et un rang par GPU dans la topologie étudiée. Distinguer latence, `algbw` (débit de l’opération) et `busbw` (valeur normalisée pour la collective). Vérifier aussi les erreurs de validation. Ces débits éclairent les communications et ne mesurent pas les tokens/s d’un modèle. [RCCL tests](https://github.com/ROCm/rccl-tests) · [Validation RCCL AMD](https://instinct.docs.amd.com/projects/system-acceptance/en/latest/common/rccl-benchmarking.html)

<!-- evidence: AAC-DOCKER AAC-MI350-ARCH AAC-MI355X AAC-PYTORCH-HIP AAC-RCCL AAC-RCCL-ACCEPT AAC-RVS AAC-SMI -->
