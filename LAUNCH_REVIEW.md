# Launch Review: Level'd (life-rpg)
Date: 2026-10-22 | Stack: React 18 + Vite 5 SPA/PWA, Firebase Auth + Firestore, Vercel serverless functions (`api/`), MCP server + OAuth 2.1/PKCE, Electron desktop widget, Upstash rate limiting, Sentry | Ran the app: Partially (production build and the 154-test unit suite ran; no interactive browser walkthrough against live Firebase)

## Verdict
**DO NOT SHIP** yet. The core is solid: transactional challenge logic, owner-scoped Firestore rules, PKCE-only OAuth, and 154 tests that pass. But one public endpoint lets anyone on the internet spend your Anthropic credits, and the OAuth consent screen labels every client "Claude". Both can be fixed in a day. Until then the product's promise of a trustworthy place for your personal life data doesn't hold.

## Emotional intent
- Audience: self-improvement-minded individuals (and pairs, via challenges) who like game mechanics. They also use Claude through MCP to manage their goals.
- Intended emotion: **momentum and pride**, with "levelling up" as a visible identity shift. Secondary emotions are accountability (strict check-ins, two-person challenges) and trust, because users hand over their identity statements and photo proofs. Evidence: the name "Level'd", XP/rank/chapter/quest vocabulary (`src/gamification.config.js`), "identity statements" in the AI prompt (`api/agent/generate.js:47-55`), and photo-proof challenges.
- Does it deliver? Mostly in the core loop. The strongest moment is side-quest completion: it awards XP once, updates rank, and survives reconciliation (tested). That makes progress feel *earned and real*, which is exactly the promise. The feeling breaks hardest wherever developer plumbing leaks to users. The AI suggestion modal tells end users to "set `ANTHROPIC_API_KEY` in your Vercel project env vars" (`src/components/AgentSuggestModal.jsx:305`), and API errors surface raw Firebase codes ("Token verification failed: auth/…", `api/keys.js:53`). A product selling momentum shouldn't hand users an ops ticket. Signals also conflict: the package is `life-rpg`, the Electron app ID is `com.liferpg.app`, and the brand is "Level'd" / "Level-d" (both spellings appear in copy).

## Scorecard
| Category | Score /10 | One-line justification |
|---|---|---|
| Security | 3 | Firestore rules and PKCE are good. The unauthenticated paid-AI endpoint and misleading consent screen are blockers. |
| Reliability | 6 | Transactions, idempotency and a checkpointed cron are strong. There's no React error boundary, and several mutations swallow errors silently. |
| Performance | 6 | Firebase (556 kB) and heic-to (3.15 MB) are split out. The main app is 253 kB min and the firebase chunk loads eagerly. |
| Tests & CI | 5 | 154/154 pass, and critical paths (concurrency, idempotency, migrations) are covered. There's no CI at all, so nothing enforces them. |
| Accessibility | 5 | Only 18 `aria-label`s across the app, inline-styled UI, and no evidence of keyboard or focus testing (Inferred). |
| Deployment & Ops | 6 | Sentry on client and server, `.vercelignore` excludes secrets, cron is authenticated. 17 prod dependency vulnerabilities, no health check or rollback notes. |
| Code Quality | 6 | Domain and service layers are well tested. `App.jsx` is 1,074 lines, `api/mcp.js` is about 1,200, and debug logs and a stray `life-rpg.jsx` sit in the root. |
| Emotional Delivery | 6 | The core XP loop delivers pride. Dev-facing error copy and inconsistent naming undercut trust. |
| **Overall** | **4** | Capped by two security blockers. Otherwise close to a 6–7. |

## Fix list
### Blockers
1. **AI suggestion endpoint is unauthenticated and unrate-limited** (Verified, by reading code)
   - Where: `api/agent/generate.js:10-11` (its own comment: "No auth or rate-limit yet… add both before exposing this to untrusted users"), handler at `:22`
   - Problem: anyone can `POST /api/agent/generate` in a loop. Each call is a Claude request billed to your `ANTHROPIC_API_KEY`. `categoryGoals` and `existingGoalNames` have no length caps either, so one request can carry a huge prompt.
   - Why it matters: a direct financial-abuse vector on day one of a public launch, and a free LLM proxy for anyone who finds it.
   - Fix: reuse the existing `verifyIdToken` pattern from `api/keys.js:45-56` and the Upstash limiter from `src/server/ratelimit.js`. Clamp inputs:
     ```js
     const { uid, error } = await authenticateUser(req); if (error) return res.status(401).json({ error: "Sign in required" });
     const { allowed, retryAfter } = await checkRateLimit(`agent:${uid}`); if (!allowed) return res.status(429).setHeader("Retry-After", retryAfter).end();
     // cap: each identity ≤ 300 chars, existingGoalNames ≤ 100 items × 80 chars
     ```
     Note that the limiter currently **fails open** when Upstash is unconfigured (tested behavior). Confirm Upstash env vars are set in production.

2. **OAuth consent screen says "Claude" for every client** (Verified, by reading code)
   - Where: `src/components/OAuthAuthorize.jsx:45`, `:97`, `:100`; `api/oauth/register.js:36-53`
   - Problem: dynamic client registration is open to anyone and accepts any `redirect_uris` and any `client_name`. The consent page always shows "Allow **Claude** to read & write your Level-d data" and never shows the client's registered name or its redirect host. An attacker can register `https://evil.example/cb`, send a user the authorize link, and the user grants full read/write while believing it's Claude.
   - Why it matters: consent phishing for full account access. This is the trust moment of the product.
   - Fix: fetch the client record and display `clientName` plus `new URL(redirectUri).host` prominently. Either allowlist Claude's known redirect hosts in `register.js`, or label unknown hosts "Unverified app". Also validate `redirect_uris` server-side (https only, or http://localhost).

3. **XSS via `javascript:` redirect_uri on the Deny button** (Verified, by reading code). **Fixed in this review.**
   - Where: `src/components/OAuthAuthorize.jsx:52-57` (`deny()` assigns the raw query `redirect_uri` to `window.location.href`)
   - Problem: `/oauth/authorize?...&redirect_uri=javascript:...` passed `new URL()` validation. Clicking Deny then ran attacker JS on your origin, which holds the Firebase session.
   - Fix applied: `validateParams` now rejects non-http(s) schemes. Remaining issue: Deny still redirects to an *unregistered* URL, which is an open redirect. Validate it against the client's registered URIs before redirecting.

### Major
1. **17 production dependency vulnerabilities (1 critical, 4 high)** (Verified, `npm audit --omit=dev`)
   - Where: `websocket-driver` (critical), `protobufjs`, `@grpc/grpc-js`, `form-data`, `@fastify/busboy` (high), all pulled in by `firebase-admin`
   - Fix: `npm audit fix`, then rerun `npm test`. All 17 report a fix as available.

2. **No CI** (Verified: no `.github/` directory)
   - Problem: 154 good tests that nothing runs on push. The challenge transaction and idempotency guarantees will regress silently.
   - Fix: add a GitHub Action that runs `npm ci && npm test && npm run build` on PRs. Add the emulator e2e job (`test:challenges:e2e`) later.

3. **No React error boundary** (Verified: grep finds none in `src/`)
   - Problem: any render exception blanks the whole app to a white screen. Sentry is initialized (`src/observability/sentry.js`) but nothing shows a recoverable UI.
   - Fix: wrap `<App>` in `Sentry.ErrorBoundary` with an on-brand fallback ("Your progress is saved. Reload to continue.").

4. **Challenge actions fail silently** (Verified, by reading code)
   - Where: `src/challenges/ChallengeDetail.jsx:30`, `:31`, `:51` (`catch {}`); also `src/components/ApiKeysModal.jsx:70`, `src/App.jsx:111`
   - Problem: if accepting, proposing rules or viewing a proof fails, the user sees nothing happen. In a two-person accountability product, "did my action count?" is the core anxiety. (Confirm whether `mutate` already sets an error state before treating this as a full Major.)
   - Fix: surface a toast or inline error in each catch.

5. **Developer-facing copy shown to end users** (Verified)
   - Where: `src/components/AgentSuggestModal.jsx:305`; raw Firebase error strings returned to clients at `api/keys.js:53`, `api/oauth/code.js:45`, `api/oauth/code.js:59`
   - Fix: show "Suggestions are unavailable right now". Log the detail to Sentry server-side and return generic messages.

6. **Eager 556 kB Firebase chunk; 3.15 MB HEIC decoder** (Verified, build output)
   - Problem: `heic-to` is correctly split out. Make sure it is only `import()`ed when a HEIC file is actually picked, and keep it out of the PWA precache (precache is currently 1,029 KiB, which suggests it is excluded). Firebase dominates first load.
   - Fix: import Firestore and Auth modules granularly. Lazy-load the challenges and widget routes.

### Minor
1. **Inconsistent product identity**: `package.json` `name: life-rpg`, `appId: com.liferpg.app`, README title "Level-d", copy mixes "Level'd" and "Level-d". Pick one before users see it in Windows' app list.
2. **Root clutter**: `firebase-debug.log`, `firestore-debug.log`, `life-rpg.jsx`, `graphify-out/`, and the admin SDK key file `progress-analysis-firebase-adminsdk-*.json` are on disk. They're gitignored and vercelignored (Verified, *not committed*), but keep the key out of the repo folder entirely.
3. **Monolith files**: `src/App.jsx` (1,074 lines) and `api/mcp.js` (about 1,200 lines) are risky to change for a new engineer.
4. **Unsigned Windows build** (`CSC_LINK=`, `signAndEditExecutable: false`): SmartScreen will warn "unknown publisher" on the portable exe. That's a bad first impression for the widget.
5. **`api/keys.js` header says to replace it with OAuth "before scaling"**: OAuth now exists. Decide whether the API-key flow stays, and document it.

## Fixes I applied
| File | Change | Why |
|---|---|---|
| `src/components/OAuthAuthorize.jsx` (`validateParams`) | Reject `redirect_uri` values whose scheme isn't `http:`/`https:` | Prevents `javascript:` URI XSS through the Deny button |

Build re-verified (`vite build` passes). Not committed. Review with `git diff src/components/OAuthAuthorize.jsx`.

## Suggestions to elevate it
1. **Make levelling up a moment.** The XP math is rigorous. Spend the polish budget on rank-up and chapter-complete screens (motion, sound, a shareable card). That's where pride gets felt, remembered and shared.
2. **Visible "your data is safe" cues** on the consent screen and in challenge photo proofs: who can see this, and when it's deleted. Trust is the secondary emotion, and it's currently implicit.
3. **Optimistic UI with honest rollback** for quest completion and challenge actions. Instant feedback sustains momentum, and an error toast keeps it honest (pairs with Major #4).
4. **CI plus a staging Firebase project.** Run the existing emulator e2e on every PR so launch-week hotfixes can't break the transactional guarantees.
5. **Rate-limit and auth every function by default.** Add a tiny `withAuth(handler, {limit})` wrapper in `src/server/` so the next endpoint can't ship open the way `generate.js` did.
6. **Sign the Windows build**, so the widget's first launch doesn't open with a security warning.

## What I couldn't check
- Live behavior against real Firebase, Upstash, Anthropic or Sentry. I didn't use the `.env` credentials or hit production.
- An interactive first-run walkthrough (onboarding, empty states, keyboard navigation, contrast). Accessibility and visual findings are Inferred from code.
- The `test:challenges:e2e` emulator suite (needs the Firebase CLI and emulators).
- The Electron widget at runtime and the installer and signing flow.
- Whether production Vercel env actually sets `CRON_SECRET` and the Upstash vars (the limiter fails open without them).
- Firestore indexes and query cost at scale.
