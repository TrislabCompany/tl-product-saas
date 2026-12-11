# Tests

The tests of the host and of the solution as a whole. A module's own unit tests are next to the module: `src/Samples/<Name>/<Name>.Tests`, or `src/Modules/<Name>/` for a product's module.

| Project | What | Needs |
| --- | --- | --- |
| `Architecture.Tests` | The rules the code must keep: module boundaries, layering, host boundaries, tenant isolation, validators, localization catalogs, endpoint conventions, migrations, the agent files. | Nothing: it reads project files, source files and assemblies. |
| `Integration.Tests` | The running host against real services, one folder per module in `Integration.Tests/Tests`. | Docker (Testcontainers). |

How to run them, and when, is in [.claude/rules/testing.md](../../.claude/rules/testing.md); how to write an integration test is in [.claude/rules/integration-testing.md](../../.claude/rules/integration-testing.md).
