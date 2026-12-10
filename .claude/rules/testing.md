---
paths:
  - "src/Tests/**"
  - "src/Samples/**/*.Tests/**"
  - "src/Modules/**/*.Tests/**"  # a product's own modules
---

# Testing conventions

Read before writing or changing tests.

## Stack

xUnit v3 (`xunit.v3.mtp-off`, runs on VSTest) · Shouldly (`result.ShouldBe(...)`) · NSubstitute (`Substitute.For<IService>()`) · AutoFixture (`_fixture.Create<T>()`) · NetArchTest (architecture rules) · Testcontainers (integration).

## xUnit v3 notes

- Test projects are executables (`<OutputType>Exe</OutputType>`). A new test project needs that plus the `xunit.v3.mtp-off`, `xunit.runner.visualstudio`, `Microsoft.NET.Test.Sdk` and `coverlet.collector` references; copy an existing csproj.
- `IAsyncLifetime` returns `ValueTask` and extends `IAsyncDisposable`: `public async ValueTask InitializeAsync()` / `public ValueTask DisposeAsync()`. A `WebApplicationFactory` fixture **overrides** `DisposeAsync()`, calls `base.DisposeAsync()` first, then disposes its containers.
- `xUnit1051` (pass `TestContext.Current.CancellationToken`) is off for `src/Tests` in `src/.editorconfig`. Its code fix also adds the token to NSubstitute setups and `Received()` checks, which changes what the mock matches. Pass the token by hand to long-running IO in a test when it should honour cancellation.

## Naming & shape

- Method name: `MethodName_Should_ExpectedBehavior_When_Condition`.
- Arrange-Act-Assert, grouped with `#region` (Happy Path / Exception / Edge Cases).
- Assert on observable behavior. When verifying a forwarded `CancellationToken`, assert the **specific** token (`Received(1).XAsync(arg, ct)`), not the implicit default — NSubstitute fills optional params with `default`, so `Received(1).XAsync(arg)` silently asserts `CancellationToken.None`.

## Test projects

| Project | Scope | Docker? |
| --- | --- | --- |
| `src/Modules/{Module}/{Module}.Tests` (a sample's under `src/Samples/`) | Unit: handlers, services, domain | no |
| `Architecture.Tests` | NetArchTest: module boundaries + tenant-isolation rules + handler↔validator pairing | no |
| `Integration.Tests` | `WebApplicationFactory` over real PostgreSQL/Redis/rustfs | **yes** |

```bash
node scripts/affected-tests.mjs          # what this branch affects: once, before the push
dotnet test src/App.slnx                 # all (integration needs Docker): CI's job after the merge, not yours
dotnet test src/Modules/{Module}/{Module}.Tests             # one project
dotnet test --collect "XPlat Code Coverage" --settings coverage.runsettings
```

## How agents run tests (token and time cost)

- Run `node scripts/affected-tests.mjs` once, before the push. Never run the whole suite locally (`--all`, `dotnet test src/App.slnx`, `scripts/test-clients.sh` for both apps): CI runs everything after the merge to `main`.
- While working, run only the project or the spec you changed (`dotnet test src/Modules/{Module}/{Module}.Tests`, `npx playwright test tests/{area}/{name}.spec.ts`).
- After a failure, fix it and re-run only what failed (`--filter`, one spec), not the affected set again.
- A passing run is final. Never run the same tests again without an edit in between (not to confirm, not in the background), and never a wider run after the affected tests passed: push, and let CI run the rest. The test-cost report of step 38a counted about 300 such re-runs, five to six hours of waiting.
- Machine budget: at most two heavy runs at once, across all agents and worktrees (.NET integration tests, Playwright suites, image builds, `docker compose up --build`). Unit tests, lint and type checks are light and run freely. Heavy runs share Docker containers and ports; if yours fail in bulk while other heavy runs are going, wait for them to end and run yours once more, not repeatedly.
- Report a summary (passed, failed, the failing names and their first error), never the whole output.

If Docker is down, integration tests fail fast with `DockerUnavailableException` — that is environmental, not a code regression. Run the unit projects to validate logic.

## Architecture tests (must stay green)

- Modules reference other modules only via `.Contracts`.
- Tenant-isolation rules on entities.
- Every command handler + paginated query handler has a `{Name}Validator` (`HandlerValidatorPairingTests`). Validator names accepted: `{Cmd}Validator`, `{Name}CommandValidator`, `{Name}Validator`.

## Integration tests

The harness and its gotchas (tenant context set inline, storage rewired after registration, long-polling for SignalR) are in `integration-testing.md`.

## What to test

- Every behaviour change gets a test that fails without it. A bug fix starts with the test that reproduces the bug.
- A handler: unit test for its logic and validator; an integration test when it touches the database, the HTTP pipeline or another module.
- Test names describe behaviour, not the implementation; one reason to fail per test.
- No sleeps, no real clock (`TimeProvider`), no order dependence between tests.

## Frontend tests

Playwright, route-mocked (no real backend) — see `frontend/shared.md`. `cd clients/{app} && npm run test:e2e`.
