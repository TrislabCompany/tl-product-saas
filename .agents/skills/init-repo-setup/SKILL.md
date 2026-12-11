---
name: init-repo-setup
description: Turn a fresh copy of the starter into a SaaS product repository with its own identity — give the product its name and one-line description, choose the modules the product keeps (SubscriptionsUsage, Files, Notifications, Webhooks, and the samples Catalog, Tickets, Chat), run scripts/init-repo-setup.ps1 to remove the rest at creation, write the product's README.md and AGENTS.md head, rename everything that carries the starter's name, build, test and smoke-test the result, and open the first pull request. Use once, when onboarding has copied the starter into a new product repository and the user asks to initialise, set up or trim the product.
metadata:
  owner: template-saas
  ownership: template-only
---

# init-repo-setup

Runs once, in the first pull request of a new product repository. The skill is `template-only`: `init-repo-setup.ps1` deletes it, with the rest of what only the template needs. Which modules there are and what each does: [docs/modules.md](../../../docs/modules.md).

## Steps

1. **Start clean.** The repository is a fresh copy of the starter at a template release (`template-saas/vX.Y.Z`), with no changes yet. Branch `init-repo-setup`.
2. **Choose the modules.** Identity, Multitenancy and Auditing are always kept: Multitenancy makes the product multi-tenant, and Identity does not start without Auditing. Ask which of the others the product needs, from the product's brief or its owner:
   - framework modules: `SubscriptionsUsage`, `Files`, `Notifications`, `Webhooks`, `Parties` (the people and organizations a tenant deals with; a module that keeps a customer, such as InvoiceDocuments, needs it), `InvoiceDocuments` (needs `Parties`; the invoices, pro formas and credit notes a tenant issues, with the Slovenian rule pack, its dashboard page and its demo data);
   - samples: `Catalog` (needs `Files` and `SubscriptionsUsage`), `Tickets`, `Chat` (needs `Files` and `Notifications`). A product keeps a sample only when it wants it as its own starting point; the rest of the samples are removed.
   - the product's **name** (such as `Construction`) and a **one-line description** in English (what it is, no client data); the **slug** (its id, such as `construction`) defaults to the name in kebab-case;
   - its **port block** (from 2; the product's owner names it), optional: without `-PortBlock` the ports stay the starter's. It sets the local ports, database and compose project ([docs/local-ports.md](../../../docs/local-ports.md)).
3. **Dry run:** `pwsh scripts/init-repo-setup.ps1 -Name <name> -Description <line> -Keep <list> -PortBlock <n> -DryRun`. Read what it would delete. `-Keep none` keeps only Identity, Multitenancy and Auditing.
4. **Run it:** `pwsh scripts/init-repo-setup.ps1 -Name <name> -Description <line> -Keep <list> -PortBlock <n> -TemplateVersion <vX.Y.Z> -TemplateCommit <full sha of the tag>`. It removes the tagged lines of a removed module and strips every tag of a kept one, deletes the removed samples' folders, tests, pages and catalogs, deletes what only the template needs (`template-manifest.yaml` and the `template-only` paths), writes the product's `README.md` and the head of `AGENTS.md` (title and Role block) from the templates in `scripts/init/`, renames the starter's name (the front ends' packages, the compose project, the docs and coding rules, the sign-in tagline and the browser titles), removes the template-only links, sections and skill rows from the docs that stay, writes the ports of the block into `ports.json` and every place that repeats one, the database `trislab_<slug>` into `.env.example`, and writes `.template-version`.
   **Always pass `-TemplateVersion` and `-TemplateCommit`.** Without them the product has no `.template-version` and cannot take template updates (`update-from-template`). Get the latest release and its commit with `git ls-remote https://github.com/TrislabCompany/tl-product-saas 'refs/tags/template-saas/v*'`: use the highest version, and the sha of its peeled `^{}` line when the tag is annotated.
5. **Delete the front-end pages of a removed framework module** by hand in `clients/admin` and `clients/dashboard` ([docs/modules.md](../../../docs/modules.md#3-delete-a-module), step 3): their pages, API calls, menu entries and permission entries. The script removes only what the samples own.
6. **Regenerate the contract:** `node scripts/api-contract.mjs`. The committed OpenAPI document and the apps' generated types (`src/api/generated/`) still describe the removed modules until it runs; `ci / ci` fails on them. A type error in a client then shows an API call of a removed module.
7. **Check:** `dotnet test src/App.slnx`; in each client `npm ci`, `npm run lint` and `npm run build`; `bash scripts/smoke-test.sh`. Fix what the removal broke.
8. **Read the product's own files** the script wrote: `README.md` and the head of `AGENTS.md`. Add to the README what the product is, from its definition. The Slovenian sign-in tagline holds the English description: translate it. The repository is public: no client names, prices or personal data.
9. **Commit and open the PR** `Initialise <product> from template-saas vX.Y.Z`. Never merge or approve it.

## Rules

- Never run it on a repository that already has product code: it deletes files.
- Never edit `template-manifest.yaml` here; it is deleted.
- A module the product needs later is not added by this skill: take it through `add-module`, or copy it from the starter at the template release in `.template-version`.
