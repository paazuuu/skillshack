# Domain Docs

How skills should consume this repo's domain documentation. Layout: **multi-context** — the system itself is one context, and each project (案件) is its own context.

## Before exploring, read these

- **`GLOSSARY-MAP.md`** at the repo root: points at the system glossary and explains per-project glossaries.
- **System**: `GLOSSARY.md` and `docs/adr/` at the repo root (terms and decisions about skillshack itself).
- **Project**: `projects/<id>/GLOSSARY.md` and `projects/<id>/docs/adr/` (terms and decisions of that 案件's theme).

If any of these files don't exist, **proceed silently**. `/domain-modeling` (reached via `/grill-with-docs`) creates them lazily when terms or decisions actually get resolved. When working inside a project, create them inside that project's folder.

## Use the glossary's vocabulary

When your output names a domain concept, use the term as defined in the relevant `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids. If a concept you need isn't there yet, note it for `/domain-modeling`.

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0003 (…), but worth reopening because…_
