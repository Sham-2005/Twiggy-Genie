# Twiggy Genie X

Modular TypeScript monorepo foundation for **Twiggy Genie X**, an AI-powered food ordering platform.

> **Status:** Phase 1 — Foundational Architecture Only. No business functionality is implemented yet.

## Tech Stack

- **Monorepo:** `pnpm` workspaces
- **Frontend (`apps/web`):** React 19, Vite, TypeScript, Tailwind CSS v4
- **Backend (`apps/api`):** Node.js, Express 5, TypeScript, Zod, Helmet, CORS
- **Database (`database`):** PostgreSQL, Prisma ORM
- **Quality:** Strict TypeScript, ESLint (flat config), Prettier, Vitest

## Project Structure

```text
twiggy-genie-x/
├── apps/
│   ├── web/                     # React + Vite frontend
│   └── api/                     # Express REST API backend
├── packages/
│   ├── shared/                  # Shared constants, API types, and Result utility
│   ├── ai-engine/               # AI provider contracts (Phase 2+ implementation)
│   ├── mcp-server/              # MCP tool/transport contracts (Phase 2+ implementation)
│   └── recommendation-engine/   # Recommendation strategy contracts (Phase 2+ implementation)
├── database/
│   ├── prisma/                  # Prisma schema (PostgreSQL)
│   └── seed/                    # Seed entry point (placeholder)
├── tests/
│   ├── unit/                    # Unit tests
│   ├── integration/             # API / service integration tests
│   ├── security/                # Security tests (Phase 2+)
│   └── evaluations/             # AI & recommendation evaluations (Phase 2+)
├── docs/                        # Architecture, development, DB, API, security docs
├── .env.example                 # Environment variable template
├── package.json                 # Root workspace scripts & dev dependencies
├── pnpm-workspace.yaml          # pnpm workspace definition
└── tsconfig.base.json           # Shared strict TypeScript configuration
```

## Quick Start

1. Copy `.env.example` to `.env` and set your local values (never commit `.env`).
2. Install dependencies:
   ```bash
   pnpm install
   ```
3. Build shared packages (required before running `api` or type-checking downstream packages):
   ```bash
   pnpm build:packages
   ```
4. Start both frontend and backend in development mode:
   ```bash
   pnpm dev
   ```
   - Web: `http://localhost:5173`
   - API: `http://localhost:4000/api/v1/health`

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Development Guide](docs/DEVELOPMENT.md)
- [Database](docs/DATABASE.md)
- [API Reference](docs/API.md)
- [Remote MCP Server](docs/MCP.md)
- [AI Architecture](docs/AI_ARCHITECTURE.md)
- [AI Evaluation](docs/AI_EVALUATION.md)
- [Recommendation Engine](docs/RECOMMENDATION_ENGINE.md)
- [Recommendation Evaluation](docs/RECOMMENDATION_EVALUATION.md)
- [Security](docs/SECURITY.md)
