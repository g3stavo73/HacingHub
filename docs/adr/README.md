# Architecture decision records

These records capture decisions with long-lived consequences. A record describes the context, the decision and the trade-offs; it is not a release note.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-modular-monolith.md) | Modular monolith for the domain API | accepted |
| [0002](0002-sqlite-persistence.md) | SQLite with WAL for persistence | accepted |
| [0003](0003-polyglot-services.md) | Separate Python, PHP and .NET services | accepted |
| [0004](0004-tool-security.md) | Policy, approval and sandbox controls for tools | accepted |
| [0005](0005-aspnet-web-host.md) | ASP.NET Core web host with a React 19.3.1 client | accepted |

## Adding a record

Use the next number, keep the record short, and include the context, decision, consequences, alternatives considered and verification. Do not rewrite an accepted record to hide a later reversal; add a new record that supersedes it.
