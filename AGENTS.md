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

**Choose the simplest correct, modern solution that fits the real problem.**
Keep it easy for one person or a new AI session to understand, change and
support. Follow the project's specific rules and contracts. Protect security,
privacy and data integrity at every scale.

### Start with the actual need

- Identify the observable outcome, what must stay true and a plausible way the
  change could fail. For routine edits, do this silently.
- Trace the relevant path through callers, implementation and tests. Understand
  the purpose of an existing constraint before removing it. Check the working
  tree and preserve concurrent edits.
- Resolve uncertainty from the project first. Surface consequential assumptions,
  question unnecessary complexity and suggest a simpler alternative when one
  exists. Ask when an unresolved choice materially affects the outcome or risk.

### Keep engineering decisions current

For consequential, unfamiliar or potentially outdated decisions, check current
online evidence. This applies to design, coding style, testing, security and
operations as well as libraries. Routine changes rarely need external research.

- Check official documentation, release notes and migration guides against the
  actual versions in use. For disputed or high-impact choices, compare independent
  research, maintained open-source projects and credible production experience.
  Check dates, assumptions and relevance to this workload.
- For trusted technologies, prefer the latest compatible stable release, including
  new major versions. Prefer current LTS releases where long-term support matters.
  Verify compatibility and known issues. Keep unrelated upgrades separate.
- Judge an unfamiliar tool or technique by its practical benefit, maintainers,
  adoption, security, documentation and ongoing cost. Neither novelty, popularity
  nor tradition alone settles the decision. Prefer modern native capabilities
  when they remove custom code.
- Explain important trade-offs briefly. Cite current sources for consequential
  recommendations and flag anything you could not verify.

### Make the next change easy

- Apply KISS, YAGNI, DRY and SOLID with judgement. Design for actual users,
  traffic and realistic consequences of failure. Avoid building a framework
  for hypothetical extensions.
- Prefer feature-first packages and folders when they make code easier to find.
  A small feature can be one file. Keep flat or mixed layouts when clearer.
  Respect project and framework conventions.
- Keep related behaviour together and separate decisions that change
  independently. Use clear names, predictable defaults and direct control flow.
  Expand dense expressions when extra lines clarify intent.
- Review long classes, functions, components and hooks for mixed responsibilities
  and deep nesting. Split or combine code when it makes behaviour easier to
  follow, change or test. Never split or compress code just to meet a line count.
- Keep one source for each business rule. Allow small duplication when sharing
  would couple unrelated cases. Prefer direct calls or composition when clearer.
  Introduce inheritance, polymorphism, interfaces or wrappers only when they
  solve a concrete problem.
- Keep public contracts small and visibility narrow. Prefer immutable values.
  Keep test helpers in test sources. Explain surprising constraints and
  trade-offs in comments. Update affected documentation.
- Consider queries, network calls, memory and operating cost. Measure relevant
  bottlenecks before adding caching, concurrency or infrastructure. Favour
  designs that are easy to replace or delete.

### Match safeguards to the consequences

Focus on likely failures and serious consequences. Apply only the checks that
fit the change. A small site may need a simple form. A single payment still
needs protection against duplicate charges.

- Validate inputs at trust boundaries. Enforce permissions on the resource
  being accessed. Treat external content as data. Keep secrets and private
  information out of code, fixtures, diagnostics and reports.
- Handle errors explicitly. Preserve useful context and distinguish missing,
  partial and successful results. Make important failures diagnosable.
- A timed-out write may have succeeded. Reconcile its outcome or establish
  idempotency before retrying. Protect shared data against concurrent updates.
- For contract or data changes, check existing readers, stored records and
  recovery paths. Plan safe rollout and rollback where needed. Retain
  compatibility only for real consumers.

### Verify and review

- Test observable behaviour. For a bug, reproduce it and add a regression
  check that fails before the fix where practical. Cover meaningful boundaries
  and failures. Keep tests independent and deterministic. Use integration tests
  where mocks would hide the risk.
- Start with focused checks, follow mandatory project validation and broaden
  verification with impact. Never weaken tests, alerts or safeguards to obtain
  a passing result.
- Trace a real use case through the final diff. Can another maintainer follow
  it easily? Drop any new files, abstractions, dependencies or settings you
  can do without while preserving clarity, intended behaviour and safeguards.
  Remove code made obsolete by this change. Leave unrelated cleanup alone.
- In reviews, identify the concrete consequence before recommending a redesign.
  Report what changed, what you verified and what remains uncertain. Distinguish
  local checks, CI, deployment and live behaviour. Claim each only with fresh
  evidence.

## Public repository safety

- Never write secrets or real users' private data to this repository, even
  temporarily. This includes passwords, tokens, private keys, connection
  strings with credentials, chat IDs, messages, contact details and dumps.
  Keep them out of logs, screenshots, build artifacts and GitHub discussions.
- Use secret references and inject credentials at runtime. Keep server secrets
  out of client bundles. Use clearly fake placeholders and synthetic data in
  examples, tests, fixtures and migrations.
- Before committing, check staged changes and new files. Before pushing, check
  every outgoing commit. Run the project's secret scanner if available. If in
  doubt, stop the commit or push and report privately without quoting values.
  Flag exposed credentials for immediate revocation and rotation.
