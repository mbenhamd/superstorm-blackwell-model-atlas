# Accès SSH, travail distant et restitution des données

## Première connexion

Prendre le compte, la destination, le port éventuel et la période d’accès dans les instructions personnelles d’allocation. Pour ajouter un collègue, utiliser la procédure d’invitation AMD afin que chacun accepte les conditions et enregistre sa propre clé. Pour cette inscription, le type de clé accepté et retenu est ECDSA P‑384. L’échange de clés qui protège le trafic est négocié séparément. [Accès Bare Metal AMD](https://aac.amd.com/help/bare-metal/overview/) · [Échange de clés OpenSSH](https://www.openssh.org/pq.html)

Lire le parcours de connexion fourni pour l’allocation. Lorsqu’il indique une **passerelle SSH**, ouvrir la première session sur celle-ci, puis exécuter `ssh ALIAS_DU_NOEUD` depuis la passerelle avec le nom de calcul communiqué pour l’allocation. Si le nom court ne se résout pas, vérifier le nom complet configuré pour ce même nœud sur la passerelle. Exécuter `amd-smi list` sur le nœud de calcul.

Sur le **poste local**, définir un alias dans `~/.ssh/config`. L’exemple ci-dessous suppose une connexion directe au nœud. Remplacer les valeurs d’exemple et comparer l’empreinte de l’hôte à celle communiquée par AMD avant la première acceptation. Une empreinte qui change mérite confirmation auprès d’AMD, y compris après reprovisionnement.

```sshconfig
Host aac-travail
    HostName hote-attribue.example.invalid
    User compte-attribue
    IdentityFile ~/.ssh/id_aac_ecdsa_p384
    IdentitiesOnly yes
    ForwardAgent no
```

```bash
ssh-keygen -lf amd/aac-benchmark.pub
ssh aac-travail 'printf "SSH OK\n"'
```

Le premier contrôle identifie la clé **utilisateur**. À la première connexion, comparer l’empreinte **hôte** affichée par SSH avec celle obtenue par un canal AMD indépendant. Pour un hôte déjà enregistré dans le fichier standard, `ssh-keygen -F hote-attribue.example.invalid -l` affiche les empreintes locales. La commande distante valide ensuite l’authentification du compte. Sur le **nœud**, continuer par `amd-smi list`, `ls -l /dev/kfd` et `command -v docker`. Si ces contrôles échouent, demander au support de confirmer la cible de calcul avant d’y transférer des poids volumineux.

## Travailler après une déconnexion

Sur le nœud, ouvrir `tmux new -s travail`. Détacher la session avec `Ctrl-b`, puis `d`. Après reconnexion, `tmux attach -t travail` la reprend. La persistance de la session dépend de la durée de vie du nœud et de l’allocation.

Pour une API qui écoute sur le **port distant 8000**, ouvrir le tunnel sur le **poste local**. La session SSH du tunnel doit se terminer sur le nœud qui héberge l’API. Un tunnel terminé sur la passerelle associe `127.0.0.1` à la passerelle. Le port local 18000 peut être modifié indépendamment.

```bash
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18000:127.0.0.1:8000 aac-travail
```

Dans un autre terminal local, `curl --fail --show-error http://127.0.0.1:18000/v1/models` vérifie la route et les identifiants exposés par le serveur. Une API protégée exige aussi le mécanisme d’authentification prévu. Noter la traversée du tunnel si l’on mesure une latence depuis le poste.

## Transférer et sortir les résultats

Vérifier sur le nœud que `/scratch` est le volume prévu (`findmnt -M /scratch`), qu’il est inscriptible et qu’il reste assez de place (`df -h /scratch`). Créer un sous-répertoire personnel. Exemple pour un nœud dédié, depuis le poste local, une fois le montage vérifié :

```bash
ssh aac-travail 'mkdir -p -m 700 "/scratch/$USER/travail"'
rsync -avP ./jeu-public/ 'aac-travail:/scratch/compte-attribue/travail/entrees/'
rsync -avP 'aac-travail:/scratch/compte-attribue/travail/sorties/' ./sorties-locales/
```

Remplacer `compte-attribue` par le résultat de `id -un` sur le nœud. La barre finale de la source copie son contenu. Rapatrier au fil du travail les résultats utiles, les réglages et les checkpoints autorisés, puis comparer taille et empreinte SHA‑256 d’un même fichier aux deux extrémités. Le scratch est un espace temporaire. Prévoir la restitution avant la fin d’accès, en tenant compte du volume à transférer.

<!-- evidence: AAC-BAREMETAL AAC-SSH-KEX -->
