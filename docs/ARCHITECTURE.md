# Architecture — Twiggy Genie X

## 1. Overview

Twiggy Genie X is organized as a **pnpm workspace monorepo** written in strict TypeScript (ESM). Phase 1 establishes clean module boundaries, reusable compiler and linting configurations, environment validation, and baseline health-check connectivity without implementing business domain logic.

## 2. System Topology

```mermaid
flowchart LR
  Web["apps/web (React + Vite + Tailwind)"] -->|HTTP /api/v1| Api["apps/api (Express + TS)"]
  Api --> Shared["packages/shared"]
  Web --> Shared
  Api -.->|Future Phase| Ai["packages/ai-engine"]
  Api -.->|Future Phase| Rec["packages/recommendation-engine"]
  Api -.->|Future Phase| Db["database (Prisma + PostgreSQL)"]
  Ai -.->|Future Phase| Mcp["packages/mcp-server"]
  Ai --> Shared
  Mcp --> Shared
  Rec --> Shared
```

## 3. Workspace Responsibilities

| Workspace                        | Package Name                    | Responsibility                                                                                            |
| -------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `apps/web`                       | `@twiggy/web`                   | Browser client built with React 19, Vite, and Tailwind CSS v4.                                            |
| `apps/api`                       | `@twiggy/api`                   | Express 5 HTTP API exposing `/api/v1` endpoints with centralized error handling and env validation.       |
| `packages/shared`                | `@twiggy/shared`                | Zero-dependency shared contracts: constants, `ApiResponse<T>`, `HealthCheckResponse`, and `Result<T, E>`. |
| `packages/ai-engine`             | `@twiggy/ai-engine`             | Interface contracts for LLM providers and generation requests/responses.                                  |
| `packages/mcp-server`            | `@twiggy/mcp-server`            | Interface contracts for Model Context Protocol (MCP) tools, contexts, and transports.                     |
| `packages/recommendation-engine` | `@twiggy/recommendation-engine` | Interface contracts for candidate ranking strategies and scoring outputs.                                 |
| `database`                       | `@twiggy/database`              | Prisma ORM schema targeting PostgreSQL and database seed entry point.                                     |

## 4. Module & Dependency Rules

1. **`packages/shared` is a leaf package** — it must not depend on any other workspace package or runtime framework.
2. **Unidirectional dependency flow** — `apps/*` depend on `packages/*`; domain packages depend only on `@twiggy/shared` unless explicitly composed in a later phase.
3. **Contract-first boundaries** — `ai-engine`, `mcp-server`, and `recommendation-engine` export interfaces first so implementations can be swapped or mocked cleanly during testing and evaluation.
4. **ESM everywhere** — all packages use `"type": "module"`. Node-targeted packages compile with `module`/`moduleResolution: "NodeNext"`, and `apps/web` uses Vite's `"Bundler"` resolution.

## 5. TypeScript Configuration Strategy

- `tsconfig.base.json` enforces strict compiler checks across all workspaces (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`, `isolatedModules`).
- Each package/app extends `tsconfig.base.json` and defines only target-specific settings (`lib`, `module`, `moduleResolution`, `rootDir`, `outDir`).
- Root `tsconfig.json` wires all workspaces via TypeScript project references.

## 6. Deferred to Future Phases

The following capabilities are intentionally excluded from Phase 1:

- Authentication, user accounts, and RBAC
- Restaurant catalog, menu, cart, checkout, and order workflows
- Prisma business domain models and migrations
- Live LLM integrations, MCP tool implementations, and recommendation algorithms
