---
name: grill-me
description: "Interrogate a proposed change before implementation: assumptions, identities, evidence, failure modes and rollback."
---

# Grill me

Use this before a design or a multi-file change. Ask the questions that would
change the plan, not a checklist of pleasantries.

## Product and evidence

- What decision does this change support, and who reads the result?
- Which evidence class is involved: measured, catalog reference or external
  publication? Could a reader mistake one for another?
- What is the exact seven-axis identity? Which axis is unknown, and what
  evidence would resolve it?
- What happens to the conclusion if the missing value stays null?

## Interface and schema

- Is this a new field, a renamed field or a new state? Who owns it?
- Does it change the OpenAPI schema, the snapshot schema, the database schema
  or only the display?
- Can an old client or an old database row be read without a migration? If a
  migration is needed, is it additive, idempotent and dry-run first?
- What is the unit, the percentile and the denominator? Where are they stored?

## Failure and operations

- What is the smallest failing test that would prove the change is wrong?
- What happens on a timeout, a 503, a malformed row, a duplicate identity or a
  stale card version?
- Can the change write to a database or a remote endpoint? If yes, what is the
  dry-run path and the explicit confirmation?
- What is the rollback? Is a backup or a replay needed?

## Scope

- Which files does the ticket own? Is an extra file genuinely required?
- Which checks must run, and which will remain skipped or unexecuted?
- What will be reported as a limitation rather than fixed?

Stop and ask the operator when an answer changes a public interface, a schema,
a measurement definition or a deployment target. Do not invent an answer to
keep moving.
