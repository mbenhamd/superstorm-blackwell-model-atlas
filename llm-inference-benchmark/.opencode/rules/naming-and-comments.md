# Naming and comments

- Identifiers are English and descriptive: `measuredDeploymentGpus`,
  `successful_requests`, `ttft_p95_ms`. Do not abbreviate a domain term
  inconsistently (`TTFT` is always TTFT, never `firstToken`).
- Preserve the schema spelling at the database and API boundary. A display
  label may differ; the stored key does not.
- A boolean reads as a predicate (`is_complete`, `has_passing_level`), not as a
  noun.
- A function that writes says so (`persist`, `import`, `apply`); a read-only
  one uses `read`, `list`, `get` or `plan`. A `plan` function performs no
  write.
- Comments explain why a decision exists, the evidence behind a threshold, or a
  non-obvious constraint. Do not restate the code.
- Every public module and non-trivial function has a docstring that states its
  contract, units and failure mode. Keep it short.
- Cite a ticket, ADR or source by a stable path, not by a private URL, a
  person's name or an allocation identifier.
- Do not put a customer, operator, tenant, cluster, endpoint or credential in a
  name, comment, fixture, test title or commit message.
