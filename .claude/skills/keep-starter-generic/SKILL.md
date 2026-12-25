---
# Generated from `tl-product-ideas` (kits/starter-guard/skills/keep-starter-generic/SKILL.md), do not edit here.
name: keep-starter-generic
description: Decide whether code, a screen, a text or a rule belongs in this starter, in the framework or in one product's repository, and how to write it so that it stays general. Use before adding a module, page, setting, sample, translation or demo data to a starter, and when `starter-guard` reports a finding.
---

# keep-starter-generic

Every new product is a copy of this starter. So a starter holds only what **every** product of its kind starts with.

## Where it belongs

Take the first row that fits.

| It is | It goes to |
| --- | --- |
| Needed by one product, or by one client of it | That product's repository |
| A reusable module or building block, or a fix in one | `tl-framework`. It comes here as a version |
| Needed by one or two products today, and general by nature | Each product's repository. The third product that needs it moves it to `tl-framework` |
| A legal or tax rule of one country | A country rule pack in `tl-framework` |
| A repository, environment, address or reusable workflow | `tl-cloud-infrastructure` or `tl-platform` |
| The host, the wiring of a framework module, the app shell, a sample that shows a pattern, a script for the copy | **Here** |

Your `TASK.md` says otherwise? Then the step is in the wrong repository: tell the lead, and do not build it here.

## How to keep it general

- **Names** say what a thing does, never for whom: no product id, no client, no trade, also not in a comment, a test or a commit.
- **An example** uses the samples of this repository and its invented demo tenants. Need a new one? Take something that any reader knows, such as a ticket or a catalogue item.
- **No switch for one product.** A setting is here only when a product of another kind would set it too.
- **It can be taken out.** Whatever a product may leave out, `init-repo-setup` removes completely: code, page, menu entry, translations, tests and docs. Add it there in the same pull request, and try it with a dry run.

## When `starter-guard` reports a finding

1. Does it belong to one product? Take it out of this pull request, and tell the lead where it goes.
2. Is it general but named after a product? Rename it everywhere, also in tests and texts.
3. Do you think the finding is wrong? Say why in the pull request, in one sentence that names two other kinds of product that would use it. If you cannot name two, the finding is right.
