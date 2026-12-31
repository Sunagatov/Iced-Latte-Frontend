# 🔐 Auth Architecture

This document explains how authentication works in Iced Latte Frontend: where session state lives, how cookies flow through the Next.js proxy, how refresh works, and which files to check before changing auth behavior.

---

## 🧭 Model

The app uses **token-backed cookie-session auth**.

The backend issues access/refresh tokens. The frontend stores them in `HttpOnly` cookies through Next.js route handlers. Server guards read these cookies locally. Never expose token readers as Server Actions. The frontend does not store raw access or refresh tokens in JavaScript-accessible storage.

```text
Browser
  ↓
Next.js proxy / route handlers
  ↓ translates HttpOnly cookies into bearer headers
Backend API
```

Why this matters:

- JavaScript cannot directly read `HttpOnly` cookies.
- Browser requests can still carry cookies automatically.
- The Next.js proxy reads HttpOnly cookies and sends the corresponding bearer credentials to the configured backend.
- Auth state in React is only a UI view of the backend-confirmed session.

---

## 🧠 Auth State

Client auth state lives in:

```text
src/features/auth/store.ts
```

State shape:

```ts
status: 'loading' | 'anonymous' | 'authenticated'
userData: UserData | null
```

| Status | Meaning |
|---|---|
| `loading` | session bootstrap is in progress |
| `anonymous` | no active session |
| `authenticated` | backend confirmed a valid session |

There are **no raw tokens in client state**.

`isLoggedIn` is a computed compatibility helper:

```ts
status === 'authenticated'
```

---

## 🚀 Session Bootstrap

On app startup, the frontend checks whether the current cookie-backed session is valid:

```text
App mounts
  ↓
bootstrapClientSession()
  ↓
GET /users
  ↓
success: setAuthenticated(user)
401 no-session from the proxy → setAnonymous()
other failures → POST /auth/refresh, then retry user lookup or handle the error
```

The proxy answers the profile check locally with an uncached 401 when
neither cookie can be used. Only POST can rotate a refresh cookie. Without a
usable refresh cookie the proxy returns 401 before contacting the backend.
A usable cookie still requires backend validation. If the session changes
during the check, the client discards the old result.

This is the single source of truth for client auth status.

Account-owned requests and guest-to-account merging follow the shared
[session synchronization rules](architecture/session-sync.md).

Main files:

| File | Responsibility |
|---|---|
| `src/app/providers/AppProviders.tsx` | app bootstrap and provider wiring |
| `src/features/session/useSessionBootstrap.ts` | starts session bootstrap on app mount |
| `src/features/session/session.ts` | bootstrap, refresh, clear, and store sync logic |
| `src/features/user/api.ts` | `getUserData()` user lookup |
| `src/features/auth/store.ts` | auth status state machine |

---

## 🔑 Login Flow

```text
User submits credentials
  ↓
POST /auth/authenticate
  ↓
Backend returns access/refresh tokens
  ↓
Next.js route handler stores tokens in HttpOnly cookies
  ↓
Frontend fetches current user data
  ↓
Redirect to ?next=... or /profile
```

Main files:

| File | Responsibility |
|---|---|
| `src/features/auth/components/LoginForm.tsx` | sign-in form |
| `src/features/auth/api.ts` | login and session API calls |

---

## 📧 Email Verification Flow

```text
User submits the 43-character URL-safe confirmation code
  ↓
POST /auth/confirm
  ↓
Backend returns access/refresh tokens
  ↓
Next.js route handler stores tokens in HttpOnly cookies
  ↓
Frontend fetches current user data
  ↓
Redirect to ?next=... or /profile
```

Main files:

| File | Responsibility |
|---|---|
| `src/features/auth/components/VerifyEmailCodeForm.tsx` | confirmation form |
| `src/features/auth/api.ts` | `verifyEmailCode(code)` |

---

## 🔄 Token Refresh Flow

Refresh is handled automatically by the auth interceptor.

```text
Authenticated API call returns 401
  ↓
POST /auth/refresh
  ↓
Proxy/backend use the refresh token from the HttpOnly cookie
  ↓
Success: fetch current user + retry original request
401/403 from refresh: clear the session only if it is still current
Temporary failure: keep the session and report the error
```

Concurrent 401s share one refresh per account. The interceptor records the
account version on the local Axios configuration. If the account changes while
a request is pending, its retry is cancelled. This also applies to requests
waiting for a 429 Retry-After delay. The version never goes into HTTP headers.

During initial bootstrap, the same retry path is also allowed for `/users` requests
while auth state is still `loading`, so a valid refresh cookie can recover the
session before the app settles to `authenticated` or `anonymous`.

Main file:

```text
src/app/providers/AuthInterceptor.tsx
```

Important rule: frontend code should not manually read refresh tokens.

---

## 🌐 OAuth Flow

```text
User clicks "Sign in with Google" or "Sign in with GitHub"
  ↓
Backend OAuth endpoint
  ↓
OAuth provider
  ↓
Backend callback
  ↓
/auth/{provider}/callback#oauthCode=...
  ↓
Frontend exchanges the one-time code through /api/proxy/auth/oauth/token
  ↓
Next.js proxy stores returned tokens in HttpOnly cookies
  ↓
Frontend fetches current user and redirects
```

Main files:

| File | Responsibility |
|---|---|
| `src/app/api/auth/google/route.ts` and `src/app/api/auth/github/route.ts` | start OAuth and constrain provider redirects |
| `src/app/auth/google/callback/page.tsx` and `src/app/auth/github/callback/page.tsx` | read the one-time `oauthCode` from the URL hash and exchange it |
| `src/app/api/proxy/[...path]/route.ts` | persists token responses from `auth/oauth/token` as HttpOnly cookies |

Important rule: the browser callback handles a one-time OAuth handoff code, not raw access or refresh tokens. Raw OAuth tokens must not be accepted from the legacy `/api/auth/google/callback` route, from any future provider callback route, or from `window.location.search` or `window.location.hash`.

The handoff code is read from:

```text
window.location.hash
```

and the raw value is:

```text
oauthCode
```

---

## Account changes and guest drafts

Use the stable user ID for ownership. An email change must keep the same
account, while a replacement account with a reused email gets a fresh scope.
Profile edits, saved address reads and private review caches follow that scope.
An ordinary token refresh preserves it.

New pending guest cart and favourites merges and rejected drafts store the
account ID when available. Check ownership before retrying. Legacy drafts that
only contain an email still use that email and retain their original pending
request key. Those records cannot distinguish a reused address from its former
owner. Never use browser storage as server-side authorization.

## 🚪 Logout Flow

```text
POST /auth/logout
  ↓
Backend invalidates the session when possible
  ↓
Frontend clears HttpOnly cookies and local stores
  ↓
Redirect to /signin
```

Local stores reset on logout include auth, cart, and favorites.

Main file:

```text
src/features/auth/hooks/useLogout.ts
```

---

## 🛡️ Route Protection

| Route type | Protection |
|---|---|
| Protected pages like `/profile` | server-side cookie check; redirect to `/signin?next=/profile` if missing or expired |
| Guest-only pages like `/signin` and `/signup` | `RestrictRoute` redirects authenticated users away |

The `?next=<path>` parameter preserves where the user wanted to go before login.

---

## 🔁 Proxy Behavior

The proxy lives at:

```text
src/app/api/proxy/[...path]/route.ts
```

Responsibilities:

- forward browser requests to the backend
- translate HttpOnly auth cookies into backend `Authorization` headers
- avoid exposing JavaScript-readable `Authorization` tokens
- persist only known token-pair responses as frontend auth cookies
- avoid forwarding browser-supplied proxy identity headers such as `X-Forwarded-For`

---

## ✅ Contributor Rules

When changing auth code:

- Do not store access or refresh tokens in `localStorage`, `sessionStorage`, Zustand, or React state.
- Keep `HttpOnly` cookies as the session transport.
- Keep `bootstrapClientSession()` + `getUserData()` as the source of truth for auth status.
- Keep route redirects using `?next=` when login is required.
- Update tests when login, logout, refresh, or route protection behavior changes.
- Treat OAuth callback behavior as security-sensitive.

---

## 🧪 Suggested Test Coverage

Auth changes should usually cover:

- anonymous user redirects from protected pages
- authenticated user redirects away from guest-only pages
- login success
- login failure
- logout clears local state
- refresh after `401`
- Google callback success/failure if touched
- password reset / email confirmation if touched

---

## 🗂️ Key Files

| File | Responsibility |
|---|---|
| `src/features/auth/store.ts` | auth status state machine |
| `src/features/auth/api.ts` | login, registration, confirmation, and logout API calls |
| `src/features/session/session.ts` | session bootstrap, refresh, clear, and store sync logic |
| `src/features/session/useSessionBootstrap.ts` | starts session bootstrap on app startup |
| `src/app/providers/AppProviders.tsx` | app provider wiring |
| `src/app/providers/AuthInterceptor.tsx` | auto-refresh on `401` |
| `src/features/auth/RestrictRoute.tsx` | guest-only route guard |
| `src/shared/auth/cookies.ts` | clear session cookies on logout |
| `src/shared/auth/guards.ts` | check cookie expiry on the server and redirect |
| `src/app/api/proxy/[...path]/route.ts` | API proxy that forwards cookies |
| `src/app/profile/page.tsx` | example protected page |
| `src/app/auth/google/callback/page.tsx` | Google OAuth callback page |

## Verified registration and password policy

Public password registration always requires email confirmation. Registration returns the same empty accepted response for new and existing addresses; it creates no session. With email delivery disabled, password registration is unavailable. Login and current-password proof continue accepting existing passwords. New passwords require 15–128 characters, allow spaces/passphrases, and are checked against the backend's offline common-password blocklist.

## Browser-bound OAuth completion

The Google/GitHub start route stores a random, short-lived HttpOnly verifier cookie and sends its SHA-256 challenge to the backend. Provider state and the one-time handoff preserve that challenge. Only the same-origin proxy can supply the verifier from its cookie during redemption. Missing or mismatched browser binding is rejected. Existing accounts are never silently linked by email; established provider identities continue working.

## Private password recovery links

The Next.js request proxy intercepts legacy/new reset URLs containing a token before rendering. It saves the credential in a five-minute HttpOnly cookie and redirects to a clean URL containing only a non-secret recovery marker. The browser submits that marker; the server proxy substitutes the stored token. Manual 43-character code entry remains supported. Successful reset clears the recovery cookie; the backend invalidates sessions and sends a password-change notification.
