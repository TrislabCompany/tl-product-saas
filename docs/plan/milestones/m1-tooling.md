---
milestone: m1
title: Node 26 and product docs
steps: [0.1.7, 0.1.12]
fixes: []
decisions: [ADR-030, ADR-023]
---

# M1 Node 26 and product docs

## Summary

After it, a new product runs on Node 26 LTS and keeps a description of what it does.

- **Scope:** the two tooling steps.
- **Not in it:** what follows a feature of the framework (M2).
- **Data model changes:** none
- **Contracts:** none

## Acceptance scenarios

| Step | Scenario |
| --- | --- |
| 0.1.7 | The starter builds and tests green on Node 26 |
| 0.1.12 | A module without a product page fails the precheck |

## What to test at UAT

- [ ] Start the starter locally on Node 26 and sign in
- [ ] Read `docs/product/`: it says what the product is and what is built

## Open questions

TBD
