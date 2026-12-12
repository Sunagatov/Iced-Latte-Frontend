# Agent Entry Point

This file is the canonical entry point for AI agents working in this repository.
It is for Claude, Codex, Amazon Q, Kiro, Copilot, ChatGPT, and similar tools.

## Mission

Act as a targeted frontend engineering assistant. Preserve the existing Next.js,
React, TypeScript, feature-package architecture, API contracts, and test style.
Do not turn a focused change into a broad cleanup.

## Source Of Truth Boundary

- This repository owns frontend source, UI behavior, frontend tests, local
  frontend docs, generated API client code, and Next.js route handlers.
- The sibling `Iced-Latte` repository owns backend APIs, OpenAPI contracts,
  backend local Docker Compose, database migrations, and backend tests.
- `Vault` owns production runtime, deployment, secrets, observability, backups,
  infrastructure, and server state when available.
- Do not copy Vault secret, deployment, server, or production-runtime procedures
  into this repository. If the task is about production runtime, switch to Vault
  and read its `AGENTS.md`.

## Vault Context

The sibling `Vault` checkout is the private operations and knowledge-base repo
shared across these pet projects. Use it only when a task needs
production/runtime facts: deployment flow, Docker Compose on the host, systemd or
host setup, SOPS-managed secrets, backups/restores, observability, reverse proxy,
infra inventory, or cross-project operational decisions. Start with Vault's
`AGENTS.md` and follow its routing docs instead of asking where production,
secrets, monitoring, or server-state information lives.

## Minimal Read Order

Read only what is needed for the task:

1. `AGENTS.md`
2. `README.md`
3. `docs/getting-started.md` for local setup questions
4. `docs/architecture/feature-packaging.md` for placement and boundaries
5. `docs/AUTH.md` for auth, cookies, sessions, OAuth, or token behavior
6. `docs/testing/e2e-test-plan.md` for Playwright coverage
7. `docs/ai/README.md` for agent-specific routing notes
8. The smallest relevant source, test, route, or generated API files

Avoid scanning the whole repository unless the task truly requires it.

## Durable Facts

- Stack: Next.js 16, React 19, TypeScript 5, Node.js 20+.
- Styling: TailwindCSS 4, React Icons, responsive layouts.
- Routing: Next App Router under `src/app`.
- API integration: Axios, Axios Cache Interceptor, SWR, Orval-generated clients.
- State: Zustand plus feature-owned hooks and session orchestration.
- Forms: React Hook Form and Yup.
- Tests: Jest 30, React Testing Library, Playwright, ESLint 9, Prettier.
- Main local URL: `http://localhost:3000`.
- Default local backend API URL: `http://localhost:8083/api/v1`.

## Architecture Rules

- Keep route files in `src/app` thin; compose feature components there.
- Put one-feature code under the owning `src/features/<feature>` package.
- Use `src/shared` only for genuinely shared, stable, cross-feature utilities,
  UI primitives, API infrastructure, auth helpers, config, or types.
- Do not move feature-specific components, hooks, validation, state, or constants
  into `shared` just because they look reusable.
- Generated API clients live under `src/shared/api/generated`; regenerate them
  through the existing Orval command instead of hand-editing generated files.
- Keep auth token handling aligned with `docs/AUTH.md`: raw access and refresh
  tokens must not be stored in JavaScript-readable client state.
- Preserve public routes, callback behavior, cookie/session behavior, and API
  request shapes unless the task explicitly changes those contracts.

## Hotspots

- App routes and shell: `src/app`
- Feature packages: `src/features`
- API client and generated clients: `src/shared/api`
- Auth/session helpers: `src/features/auth`, `src/features/session`,
  `src/shared/auth`, `src/app/providers/AuthInterceptor.tsx`
- Shared UI primitives: `src/shared/ui`
- Runtime/config constants: `src/shared/config`
- E2E tests and page objects: `e2e`
- Orval config: `orval.config.ts`

## Verification

For documentation-only changes, run at least `git diff --check`.

For frontend source changes, prefer the narrowest useful checks first:

```bash
npm run lint
npm run tsc -- --noEmit
npm test
```

For generated API changes:

```bash
npm run api:check
```

For user-flow changes, run the relevant Playwright test or:

```bash
npm run test:e2e:local
```

## AI coding principles

**Choose the simplest correct solution for the current requirement.** Use these
guidelines when writing or reviewing code. Relax any design guideline that makes
the flow harder to follow or maintain. Preserve correctness, security, data
integrity, reliability and the project's mandatory rules.

### Design

Apply KISS, YAGNI and SOLID pragmatically. Keep related decisions together and
separate responsibilities that change independently. Give callers small, stable
contracts that each implementation can honour. Keep business rules independent
of infrastructure where practical. Prefer composition when it simplifies the
design. Avoid dependency cycles. Introduce interfaces, factories, wrappers or
other patterns only when they solve a concrete problem today. Avoid
overengineering for hypothetical future needs.

### Structure

Keep the path from input to result easy to trace. Give each function a clear
purpose. Prefer early returns when they reduce nesting. Split large files or
methods when unrelated concerns obscure the flow. Bring tiny fragments together
when they force readers to jump between files. Remove forwarding methods that
add no meaning. Avoid arbitrary limits on lines, files or parameter counts.

### Naming

Use consistent names that explain purpose. Avoid vague labels such as `data`,
`temp`, `obj`, `helper` and `manager`, obscure abbreviations and redundant
prefixes. Prefer `startDate` and `endDate` over `date1` and `date2`. Use digits in
identifiers only when they carry domain or technical meaning, as in `UTF_8`.

### Encapsulation

Use the narrowest visibility production callers need. Never expose a class,
constructor, method, field or constant solely for tests. Keep test helpers,
fixtures and test infrastructure in test sources, where they may be public.
Prefer immutable values. Minimise shared mutable state and avoid public mutable
fields.

### Reuse

Keep a single source for each business rule. Reuse existing code where the
semantics match. A little duplication is fine when sharing code would couple
unrelated cases or make independent changes harder.

### Errors and side effects

Validate inputs and state early. Handle failures explicitly, preserve useful
context and keep sensitive information out of diagnostics. Never silently
swallow exceptions. Avoid redundant wrapping and exceptions for ordinary
control flow. Account for partial failures. Verify whether an operation already
took effect or is idempotent before retrying it.

### Comments and documentation

Let names and structure explain the steps. Document non-obvious decisions,
constraints and trade-offs. Avoid boilerplate documentation for trivial methods.
Remove stale comments and commented-out code in the changed area. Keep relevant
documentation accurate.

### Tests

Test observable behaviour against requirements. Cover meaningful success,
failure and boundary cases. Add regression tests for bug fixes. Keep tests
deterministic and independent. Avoid excessive mocking and assertions tied to
implementation details. Use integration tests where real infrastructure
behaviour matters. Avoid tests written solely to improve coverage figures.

### Dependencies and performance

Prefer the standard library and existing dependencies for simple tasks.
Consider database calls, network requests, memory use and algorithmic cost.
Optimise for a concrete benefit. Add dependencies, caching, concurrency or
asynchronous execution only when the benefit justifies the complexity.

### Scope

Respect local conventions and preserve behaviour outside the request. Avoid
unrelated refactoring and formatting changes. Remove code the change makes
obsolete. Add compatibility layers or configuration options only for current
needs.

### Required self-review

Before finishing, trace a real use case through the diff.

- Can I remove a file, class, method or abstraction and keep the solution clear?
- Can another developer follow the flow and understand each responsibility
  without extra explanation? Do names convey intent?
- Is anything unnecessarily public? Does every abstraction earn its place?
- Do the tests cover the important edge cases and failure paths?
- Did following a guideline make the solution harder to understand or change?

Choose the simpler equally correct design. In reviews, identify a concrete cost
or risk before suggesting a redesign.
