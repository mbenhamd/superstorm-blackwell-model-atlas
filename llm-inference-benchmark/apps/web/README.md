# Bench Console

Console de consultation et de planification du banc d'inférence LLM. Le domaine
`src/domain/` est pur : aucun accès réseau, base ou DOM. Les données de référence
sont figées dans `src/data/atlas.json` (12 modèles, un type de GPU B300, neuf
charges de travail et la charge héritée `balanced-8k-legacy`).

Les annotations d’évaluation proviennent de `data/hf-card-benchmarks.json`.
Le catalogue reprend l’unité, la colonne comparée et l’artefact évalué lorsque
l’identifiant du dépôt, la révision et les tableaux de scores correspondent.
Un score recopié reste attribué à l’artefact évalué.

## Démarrage local

```bash
bun install --frozen-lockfile
bun run typecheck
bun run dev
```

`bun run dev` sert le SPA sur `127.0.0.1:3000` et proxifie les routes du kanban
vers `BENCH_API_ORIGIN` (par défaut `http://127.0.0.1:8888`). Sans
`DATABASE_URL`, le serveur de démonstration conserve ses cartes en mémoire.

## Base de démonstration

```bash
bun run db:up
bun run db:migrate
bun run db:seed
```

La base compose est isolée de PostgreSQL du banc. Les scripts `db:*` ne doivent
jamais pointer vers le schéma autoritatif.

## Vérifications

```bash
bun run typecheck
bun run test:unit
bun run build
```

Le build est autonome : aucun CDN, aucune ressource distante.
