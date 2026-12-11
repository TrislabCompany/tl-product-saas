---
name: init-repo-setup
description: Turn a fresh copy of the starter into a SaaS product repository with its own identity — give the product its name and one-line description, choose the modules the product keeps (SubscriptionsUsage, Files, Notifications, Webhooks, and the samples Catalog, Tickets, Chat), run scripts/init-repo-setup.ps1 to remove the rest at creation, write the product's README.md and AGENTS.md head, rename everything that carries the starter's name, build, test and smoke-test the result, and open the first pull request. Use once, when onboarding has copied the starter into a new product repository and the user asks to initialise, set up or trim the product.
metadata:
  owner: template-saas
  ownership: template-only
---

# init-repo-setup

A pointer, so that Claude Code lists this skill: it finds skills only in `.claude/skills/`. Read [.agents/skills/init-repo-setup/SKILL.md](../../../.agents/skills/init-repo-setup/SKILL.md) and follow it exactly. That file is the skill; edit it, not this one, and keep the front matter of both the same (`AgentFilesTests` in `src/Tests/Architecture.Tests` checks it).
