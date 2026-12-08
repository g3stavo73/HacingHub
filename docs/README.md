# Documentation

Start with the root [README](../README.md) for the product overview and quick start.

| Document | Purpose |
| --- | --- |
| [Architecture](architecture.md) | Component boundaries, request flow, persistence and runtime responsibilities |
| [Security](security.md) | Threat model, tool controls, network hardening and known gaps |
| [Operations](operations.md) | Run modes, health, backup, scaling and incident checklist |
| [Packaged applications](apps.md) | Desktop, Android, standalone web and GitHub Pages builds |
| [Providers](providers.md) | Provider setup, connection methods and request/response normalization |
| [Integrations](integrations.md) | HTTP, MCP, CLI, agent and gateway integrations |
| [Agent behavior](agent-behavior.md) | Team instructions and the terminal thinking loop (settings + system prompt) |
| [Team board](team-board.md) | Shared per-run collaboration board and per-agent terminal isolation |
| [Conversation storage](conversation-storage.md) | Per-conversation SQL context stores, 1M-token limit and rollover |
| [Agent IDE](ide.md) | In-app code editor for agents, workspace scoping and approval rules |
| [Agent terminal](terminal.md) | Command execution boundaries, limits and API |
| [CLI](cli.md) | `hacinghub` command reference, configuration and scripting |
| [GitHub App](github-app.md) | Installation-token access, API routes, agent tools and setup |
| [Adapter protocol](adapter-protocol.md) | Contract for external provider adapters |
| [ADRs](adr/) | Architectural decisions and their consequences |

## Decision records

- [0001 — Modular monolith](adr/0001-modular-monolith.md)
- [0002 — SQLite persistence](adr/0002-sqlite-persistence.md)
- [0003 — Polyglot services](adr/0003-polyglot-services.md)
- [0004 — Tool security](adr/0004-tool-security.md)
- [0005 — ASP.NET Core web host with a React 19.3.1 client](adr/0005-aspnet-web-host.md)

## Conventions

- Architecture documents describe the current implementation, not an aspirational target.
- Decision records keep the context and the rejected alternatives.
- Security and operations documents must call out unverified platforms and external-provider gaps explicitly.
