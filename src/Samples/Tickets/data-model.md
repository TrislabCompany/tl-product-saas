# Tickets data model

The sample module: a support ticket desk. Field names are the shared ones in `docs/field-names.md` of tl-framework. The code keeps `CreatedAtUtc` and `UpdatedAtUtc` for the shared `CreatedOnUtc` and `LastModifiedOnUtc`. Every record belongs to one tenant.

## Entities

### Ticket

A request for help, reported by a user and worked on until it is resolved and closed.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `Number` | text | The ticket's running number within the tenant | yes |
| `Title` | text | A one-line summary | yes |
| `Description` | text | What happened and what is needed | no |
| `Status` | choice | Open, In progress, Resolved or Closed | yes |
| `Priority` | choice | Low, Medium, High or Critical | yes |
| `ReporterUserId` | link | The user who reported it | yes |
| `AssignedToUserId` | link | The user working on it | no |
| `ResolutionNote` | text | How it was resolved | no |
| `CreatedOnUtc`, `LastModifiedOnUtc` | date and time | When the ticket was created and last changed | yes, no |
| `ResolvedAtUtc`, `ClosedAtUtc` | date and time | When it was resolved and when it was closed | no, no |
| `IsDeleted`, `DeletedOnUtc`, `DeletedBy` | yes/no, date and time, link | Soft delete | yes, no, no |

### TicketComment

A note on a ticket.

| Field | Kind | Meaning | Required |
| --- | --- | --- | --- |
| `TicketId` | link | The ticket it is on | yes |
| `AuthorUserId` | link | The user who wrote it | yes |
| `Body` | text | The note | yes |
| `CreatedOnUtc` | date and time | When it was written | yes |
| `IsDeleted`, `DeletedOnUtc`, `DeletedBy` | yes/no, date and time, link | Soft delete | yes, no, no |

## Demo data

The demo seed of the migrator (`DemoSeeder`) gives the two demo tenants a set of tickets numbered `TK-1` and up, each reported by a demo user, some assigned to another, with comments from demo users. A tenant that already has tickets is left as it is.
