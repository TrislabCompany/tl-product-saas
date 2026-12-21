---
name: mediator-reference
description: CQRS interface reference for Trislab. This project uses the Mediator source generator, NOT MediatR. Reference when implementing commands, queries, and handlers.
user-invocable: false
metadata:
  owner: template-saas
  ownership: shared
---

# Mediator Reference

⚠️ **Trislab uses the `Mediator` source-generator package (`using Mediator;`), NOT `MediatR`.** Different
interfaces — MediatR types won't compile. The CQRS interfaces below are the library's own (no Trislab wrapper).

## Interfaces

| Purpose | ✅ Mediator (use) | ❌ MediatR (don't) |
|---|---|---|
| Command | `ICommand<TResponse>` | `IRequest<TResponse>` |
| Query | `IQuery<TResponse>` | `IRequest<TResponse>` |
| Command handler | `ICommandHandler<TCommand, TResponse>` | `IRequestHandler<…>` |
| Query handler | `IQueryHandler<TQuery, TResponse>` | `IRequestHandler<…>` |
| Notification / domain event | `INotification` (`IDomainEvent : INotification`) | `INotification` |

## Pattern

```csharp
// Command/Query → the Contracts project (Modules.{X}.Contracts/v1/{Area}/)
public sealed record Create{Entity}Command(string Name) : ICommand<Guid>;

// Handler → the runtime project (Modules.{X}/Features/v1/{Area}/{Feature}/), public sealed
public sealed class Create{Entity}CommandHandler({X}DbContext db)
    : ICommandHandler<Create{Entity}Command, Guid>
{
    public async ValueTask<Guid> Handle(Create{Entity}Command command, CancellationToken cancellationToken)
    {
        // …
    }
}
```

Rules: handlers return **`ValueTask<T>`** (not `Task<T>`); parameter named `command`/`query` (not `request`);
`public sealed`; `.ConfigureAwait(false)` on awaits. Send via `mediator.Send(command, ct)` (the `IMediator`
interface name matches MediatR's — that part is fine).

## Registration — generated from the module's `module.json`

The source generator only scans assemblies listed in `o.Assemblies`. That list is **generated**
(`src/Host/App.Api/Modules.g.cs`, compiled into the API and the migrator) by `python3 scripts/generate-modules.py`
from each module's `module.json`: a module needs **two markers** in its `mediator` list (a Contracts type **and**
the module type); never edit the host files for it:

```json
{
  "moduleType": "Trislab.Modules.{X}.{X}Module",
  "mediator": ["Trislab.Modules.{X}.Contracts.{X}ContractsMarker", "Trislab.Modules.{X}.{X}Module"]
}
```

The generated call is `o.Assemblies = [typeof(…ContractsMarker), typeof(…Module), …]`. See `add-module` for the full procedure.

## Common errors

| Symptom | Cause → fix |
|---|---|
| `IRequest<T>` / `IRequestHandler<,>` not found | MediatR interface → use `ICommand`/`IQuery` + `ICommandHandler`/`IQueryHandler` |
| `Task<T>` vs `ValueTask<T>` mismatch | Handler must return `ValueTask<T>` |
| Handler not invoked at runtime | Assembly missing from `o.Assemblies` (in one or both Program.cs files) |
