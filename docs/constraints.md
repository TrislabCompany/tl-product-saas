# Constraints

What every change here has to stay within. This page only points to the rules and files that hold the detail; where it
disagrees with one of them, they are right.

## Security

- The security model, CORS, headers and rate limits: [`security.md`](../.claude/rules/security.md).
- Tenant isolation is on by default: [`database.md`](../.claude/rules/database.md).
- Settings and secrets: [`configuration.md`](../.claude/rules/configuration.md).
- No secrets, customer names, prices or internal URLs in a public repository.

## Privacy

- What is logged and what never is: [`logging.md`](../.claude/rules/logging.md).

## Cost

- In `platform.yaml` the minimum number of replicas is 0, so what nobody uses can scale to zero. Raising it costs
  money all the time: [`deployment.md`](deployment.md).

## Performance budgets

- The texts of the first screen have a byte budget, checked by `check:i18n` of each app in `clients/`.
- No response-time budget is set for this repository.

## Accessibility

- A theme keeps the contrast of WCAG 2 AA: [`theme.md`](theme.md).

## Supported versions

| What | Version | Set in |
| --- | --- | --- |
| .NET | 11 | `global.json`, the Dockerfiles |
| Node.js | 26 | `clients/*/package.json`, the Dockerfiles |
| React | 19 | `clients/*/package.json` |
| PostgreSQL | 17 | `docker-compose.yml`, `src/Host/App.AppHost` |
