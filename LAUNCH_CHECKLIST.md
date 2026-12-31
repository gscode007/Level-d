# Launch Checklist

Working list from [LAUNCH_REVIEW.md](LAUNCH_REVIEW.md). Updated after each fix. Last updated: 2026-10-22.

## Blockers
- [x] **Lock down `/api/agent/generate`**
  - [x] Require a Firebase ID token (401 without one)
  - [x] Per-user rate limit: 10/hour via `checkAgentRateLimit` (429 + `Retry-After`)
  - [x] Clamp inputs (title 100, identities 300 each, ≤100 goal names × 80)
  - [x] `AgentSuggestModal` sends the token
  - [ ] **You:** set `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` in Vercel production (the limiter lets all requests through without them)
  - [ ] **You:** test "suggest goals" once on a preview deploy
- [x] **Make the consent screen honest**
  - [x] New `GET /api/oauth/client` returns client name, redirect host, registered and verified flags
  - [x] Consent page shows the real app name and destination host. "Claude" is shown only for `claude.ai` / `claude.com` redirects
  - [x] "Unverified app" warning for any other host (including localhost clients)
  - [x] `register.js` rejects redirect URIs that aren't https or http-on-localhost; caps at 10 URIs and an 80-char name
  - [ ] **You:** reconnect the Level'd connector in claude.ai on a preview deploy and confirm the page says "Claude" with no warning
- [x] **Redirect safety on the consent page**
  - [x] Reject `javascript:` / `data:` redirect URIs
  - [x] Page won't render Allow/Deny unless `redirect_uri` is registered for that client (closes the open redirect)

## Major
- [x] `npm audit fix` (non-breaking): critical `websocket-driver` fixed; prod vulns 17 → 12 (0 critical, 4 high, 8 moderate). Tests and build pass
  - [x] Remaining 4 highs: `@grpc/grpc-js` 1.9.x pinned inside the Firebase **web** SDK (even Firebase 13 pins `~1.9`). The advisories are gRPC-server/TLS issues and grpc isn't in the browser bundle (verified `dist/`), so it's accepted; recheck when Firebase bumps it
  - [ ] Later: `firebase-admin` 13 → 14 (clears 8 moderates; major bump, needs Node ≥22, which Vercel's default 24 satisfies). Test the MCP and challenge APIs after
- [x] Add CI: `.github/workflows/ci.yml` runs `npm ci`, `npm test`, `npm run build`, and fails on critical prod vulns
  - [ ] **You:** commit the untracked files the build needs (`src/brand/`, `src/components/BrandLogo.jsx`, `src/challenges/*.js` and the new tests, `public/brand/`, etc.), or CI fails on first push
- [x] Error boundary: new `src/components/ErrorBoundary.jsx` wraps `<App>` in `main.jsx`, reports to Sentry, and shows "Your progress is saved. Reload" instead of a white screen
  - [ ] **You:** check the fallback once in the browser (e.g. temporarily `throw` in a component)
- [x] Silent `catch {}` blocks
  - [x] `ChallengeDetail.jsx:30, 31, 51`: no change needed. `mutate()` already sets the error, and the page shows it in a `role="alert"` box
  - [x] `ApiKeysModal.jsx`: failed copy now tells the user to copy manually
  - [x] `App.jsx` `getRedirectResult`: a failed Google redirect sign-in now shows "Sign-in didn't finish" and reports to Sentry (previously silent)
- [x] Clean up error copy
  - [x] `AgentSuggestModal.jsx`: removed the "set ANTHROPIC_API_KEY" hint
  - [x] `api/agent/generate.js`: missing key → 503 "Suggestions are unavailable right now"; Claude API errors and bad JSON no longer return `detail`/`raw` to the client; real cause goes to Sentry
  - [x] `api/keys.js`: init and token failures → generic messages, logged to Sentry; "Key not found" / "keyId is required" kept as 404/400
  - [x] `api/oauth/code.js`: init and token failures → generic messages, logged to Sentry. Malformed-request 400s kept for integrators
  - [x] Fixed: `initSentry()` is now called in `generate.js`, `keys.js` and `oauth/code.js`. Before, only `mcp.js` called it, so `captureError` in other functions silently did nothing
  - [ ] **You:** set `SENTRY_DSN` in Vercel production so these reports actually arrive
- [ ] Shrink bundles: load `heic-to` only via `import()` on HEIC pick; `React.lazy` the challenges view

## Minor
- [ ] One product name everywhere (`package.json` name, `build.appId`, README, UI copy)
- [ ] Move the `*-firebase-adminsdk-*.json` key out of the repo folder; delete `*-debug.log` and the stray `life-rpg.jsx` if unused
- [ ] Code-sign the Windows build
- [ ] Decide whether API keys stay alongside OAuth; update the note in `api/keys.js`, and TODO.md:17 (AI agent auth now done)
- [ ] Later: split `src/App.jsx` and `api/mcp.js`

## Before launch
- [ ] `npm test`, `npm run build`, `npm audit --omit=dev` (CI now runs these on every push)
- [ ] First CI run on GitHub is green
- [x] `/api/agent/generate` without a token returns 401 (verified locally)
- [ ] Authorize page with an unregistered `redirect_uri` shows "Can't authorize this app" (needs preview deploy)
- [ ] `CRON_SECRET`, Upstash and Sentry env vars set in Vercel production
