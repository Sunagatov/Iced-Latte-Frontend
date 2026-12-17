# Contributing to Iced Latte Frontend

## Request permission first

Only **Zufar Sunagatov ([@Sunagatov](https://github.com/Sunagatov))** can authorize a
contribution and decide whether to merge it. This applies to every change, including
small fixes, tests, documentation, designs and patches posted in issues.

1. Read the [Iced Latte Personal Evaluation License 2026](../LICENSE), especially
   sections 2, 3, 6 and 7. Check [open issues](https://github.com/Sunagatov/Iced-Latte-Frontend/issues)
   and [pull requests](https://github.com/Sunagatov/Iced-Latte-Frontend/pulls) for work already in progress.
2. Email [zufar.sunagatov@gmail.com](mailto:zufar.sunagatov@gmail.com) with your GitHub
   username, the repository, the issue or proposed change, and how you plan to submit it.
   Describe the idea without attaching code.
3. **Wait for the owner's signed written approval** of the task, scope and workflow
   before starting work for submission. Meet any legal verification he requires.
   Silence, an issue label or assignment, another maintainer’s comment and passing
   checks do not count as permission.
4. Once approved, follow the agreed workflow. For a pull request, branch from
   `development`, run the checks below and target `development`. Keep the change
   within the approved scope. Ask again before expanding it. Keep approval emails
   and signatures private.

Approval to work on a task does not guarantee acceptance. Only the owner can
approve a merge. A review or merge grants no additional reuse rights.

## Forks and license terms

This repository is public under a personal evaluation license. It is not licensed
as open source. Section 2 permits private local inspection, evaluation, learning
and modifications for those purposes.

[GitHub’s Terms of Service, section D.5](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#5-license-grant-to-other-users)
allow viewing and forking within GitHub. Section 6 preserves those platform rights
and applicable law. A GitHub fork does not authorize a contribution. Uses reserved by
section 3, including external redistribution, remote hosting, commercial use and
publishing independent derivatives, require prior written permission signed by
Zufar Sunagatov and legally verified as he requires.

Under section 7, submitting a contribution irrevocably assigns all rights in it,
including copyright and other intellectual property rights, to Zufar Sunagatov.
You must have the right to submit the work. You acquire no ownership of the project
or rights to its branding. Read the full terms before submitting anything.
If you disagree, do not submit a contribution.

## Reporting problems

You can [report a bug](https://github.com/Sunagatov/Iced-Latte-Frontend/issues/new) or
[discuss an idea](https://github.com/Sunagatov/Iced-Latte-Frontend/discussions) without submitting a patch.
For vulnerabilities, follow the [security policy](../SECURITY.md) privately.

## Ground Rules

- Keep changes focused on one concern.
- Preserve the existing Next.js, React, TypeScript, and feature-package
  architecture.
- Keep route files in `src/app` thin and compose feature-owned components there.
- Put feature-specific code under the owning `src/features/<feature>` package.
- Use `src/shared` only for genuinely shared UI, API, auth, config, types, or
  utilities.
- Do not hand-edit generated API clients under `src/shared/api/generated`.
- Do not include unrelated refactors, formatting churn, or generated noise.

## Local Setup

Use the full [Getting Started Guide](../docs/getting-started.md) for local
frontend setup, backend connection, Docker modes, environment variables, tests,
and troubleshooting.

Typical local setup:

```bash
git clone https://github.com/Sunagatov/Iced-Latte.git
git clone https://github.com/Sunagatov/Iced-Latte-Frontend.git

cd Iced-Latte
docker compose --env-file .env.example --profile backend up -d --build

cd ../Iced-Latte-Frontend
cp .env.example .env.local
npm ci
npm run dev
```

## Before Opening a PR

Run the frontend checks:

```bash
npm run lint
npm run tsc -- --noEmit
npm test
```

If your change touches user flows, routing, authentication, cart, favorites,
session behavior, checkout, orders, or shared API handling, consider E2E
coverage:

```bash
npm run test:e2e
```

Before opening the pull request:

- Link any related issue in the PR description.
- Explain what changed and how you tested it.
- Add screenshots or short screen recordings for UI changes.
- Keep backend, frontend, and operational changes in separate pull requests
  unless the owner approves a different scope.

## Branches and PR Titles

Use short, descriptive branch names:

- `fix/cart-badge-count`
- `feature/order-history-page`
- `docs/getting-started-windows`
- `test/checkout-flow`

Good PR titles explain the change directly:

- `Fix cart badge count after logout`
- `Add order history empty state`
- `Clarify Windows setup in Getting Started`
- `Add Playwright coverage for checkout flow`

## Issues

For bugs, include:

- What you expected.
- What actually happened.
- Browser, device, and viewport if UI-related.
- Logs, screenshots, request and response examples, or console errors if
  available.
- Your setup mode from the
  [Getting Started Guide](../docs/getting-started.md).

Before opening a bug, search existing issues first and try the latest
`development` branch if practical. Describe the problem without attaching a patch.
Request owner approval separately for any fix.

For larger feature requests, start with a discussion, especially if the change
affects routing, authentication, session behavior, cart, favorites, checkout,
orders, frontend/backend API assumptions, visual design patterns, or shared
state management.

## Review

Reviewers will check correctness, UI behavior, accessibility basics, test
coverage, API compatibility, state management impact, and whether the pull
request stays focused.

Expect review comments. They are normal project work, not a rejection.
