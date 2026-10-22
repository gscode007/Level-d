# Challenges

The feature is implemented locally in `src/challenges`, `api/challenges`, and the
existing app navigation. It reuses Firebase Auth, Firestore and the Firebase
Admin API pattern. Personal quests and XP do not participate in Challenges.
Invitations appear in the app; no invitation email is sent automatically.

## Agreements and defaults

- Exactly two participants. Creator invites a **verified sign-in email**. Invitations
  last seven days, are single-use, and send no email. Share the generated fragment
  link manually; the invited account also has an inbox. Invite responses contain
  only inviter/expiry, never rules or challenge contents. Acceptance reserves the
  partner slot atomically; accepting a quest agreement is a separate action.
- Creator and partner can propose a complete replacement agreement. Submission
  counts as proposer approval. Only the other participant can accept or reject.
  One pending/scheduled agreement at a time avoids ambiguous overlapping changes.
- Initial rules activate immediately on acceptance. Later changes activate the
  following Monday, including acceptance on Monday. Historical versions remain
  immutable. New challenges start flexible weekly quotas on the next Monday,
  including activation partway through a Monday, to allow a full seven-day week.
- The agreed IANA timezone is immutable for that challenge. Personal timezone or
  device changes do not move its boundaries. A different agreed timezone requires
  a new challenge; existing history remains intact.
- Daily/selected-weekday obligations close at local midnight. Weekly quotas close
  at Sunday midnight. Server time, never a submitted client timestamp, chooses the
  completion date. Records are append-only even while their period is open.
- At most one completion per quest/person/date, including surge. Extra effort is
  a self-reported flag against the agreed written threshold. Timer/check-in proof
  is self-reported; no partner verification is added. Photos are PNG/JPEG/WebP,
  up to 160 KB, and stored in separate private Firestore documents. No Firebase
  Storage bucket or public download URLs are used.
- Daily misses remain visible individually but aggregate to one missed day per
  participant/date. Weekly shortfalls remain separate and are summed by quest.
  Surge days require every due daily/weekday quest complete and at least one
  extra-effort completion. Weekly quest surges count distinct dates independently.
- One commitment per missed day/weekly shortfall; at most one reward per person/week.
  Each person can report their own fulfillment/claim. History retains settled items,
  completion proof, rule versions, rejected proposals and closed accounting periods.

## Required setup before live use

### Database usage limits

Firestore `RESOURCE_EXHAUSTED` (gRPC code 8) means the database quota is exhausted,
not that Firebase Admin credentials are missing. The API reports `QUOTA_EXCEEDED`
with a five-minute `Retry-After`; clients share that cooldown across requests.
Automatic refreshes run less frequently, pause in hidden browser tabs, and back
off after failures. The desktop reminder feed can still refresh in the background.
These changes reduce repeat reads, but cannot restore an already exhausted quota.
Check the Firebase Firestore Usage tab and wait for the quota reset or explicitly
enable additional capacity. Daily free quotas reset around midnight Pacific time.
See [Firestore quotas](https://firebase.google.com/docs/firestore/quotas).

1. Configure **the existing Firebase project** on the trusted API server:
   `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (or
   `GOOGLE_APPLICATION_CREDENTIALS` for local development). Match the project used
   by the existing `VITE_FIREBASE_*` client configuration. The service account needs
   Firestore access and Firebase Auth token verification/revocation access.
   These secrets must never have a `VITE_` prefix. The local `.env` contains client
   settings only; the linked Vercel project has the server credentials configured.
2. Review and apply `firestore.rules` to that same project **before enabling this
   API**. These rules preserve the inspected client paths (`users`, `levels`, `arcs`,
   `completions`, `xpAudit`) and make all challenge/invite/job paths server-only.
   The repository previously contained no deployed rules snapshot; compare with
   the live rules and retain any additional existing personal-data restrictions.
   A broad permissive wildcard elsewhere can override these denies: Firestore
   combines matching allows with OR. Rules must be tested as a whole.
3. Set a strong random `CRON_SECRET` in the API environment. `vercel.json` includes
   a daily UTC job for `/api/challenges/reconcile`. Deployment must enable that job;
   another trusted scheduler can call the same GET endpoint with
   `Authorization: Bearer <CRON_SECRET>`. The production Vercel project has this
   secret configured; the scheduled route is included in the deployment.
   Closed writes are rejected immediately by date boundaries. The daily job
   materializes closed ledgers even if neither user opens the app, typically
   within 24 hours. Reads also reconcile immediately. Scheduler delivery may lag;
   deterministic IDs and durable per-challenge/scan cursors make retries safe.
   Monitor job failures. Very large backlogs process 35 dates per challenge per
   invocation; dashboard refresh or subsequent scheduled scans continue them.
4. Deploy the existing app and API together when authorized. The Vercel CLI was
   absent at task start; `npm i -g vercel` enables `vercel env pull`, deployment
   inspection and logs. Deployment was explicitly outside this task's authorization.

Firebase Admin bypasses client rules, so every API action independently checks
membership, verified invitation identity, assignment and own-record authority.
References: [Firebase server/client security](https://firebase.google.com/docs/firestore/security/overview),
[Firestore transactions](https://firebase.google.com/docs/firestore/manage-data/transactions),
[Vercel cron management](https://vercel.com/docs/cron-jobs/manage-cron-jobs).

## Local development and verification

- `npm run dev:challenges` serves Vite and the real authenticated Challenges API
  on `http://localhost:5173`. It loads the server settings above from `.env` without
  exposing them to client code. Missing credentials produce an actionable error.
  Normal `npm run dev`/`npm run preview` are frontend-only, as before.
- `npm test` runs existing checks plus pure domain, trusted-service and API tests.
  The deterministic test adapter serializes transactions and enforces reads before
  writes. It is test-only, never a production fallback.
- `npm run build` builds the app, PWA and widget.
- Install Firebase CLI and Playwright as local test tools, with Java 21+ and Chrome,
  then run `npm run test:challenges:e2e`. `PLAYWRIGHT_MODULE` may point to an existing
  Playwright installation; `CHALLENGE_BROWSER_CHANNEL` defaults to `chrome`.
  `firebase.challenges.json` isolates this verification to
  **demo-leveld-challenges**, the Auth emulator (29099) and Firestore emulator (28080).
  The browser fixture uses real emulator sign-in and the production API handler.
  It tests the two-account flows, proof types, closure, settlement, reload,
  rejection, history, mobile overflow, direct client security rules, and the full
  desktop/mobile app navigation. It checks that existing personal quests and XP
  remain unchanged. Screenshots
  go to ignored `test-results/challenges`. The fixtures are not production entries.

No live two-account or deployed scheduler verification is implied by local tests.

## Production deployment — October 13, 2026

Deployed to the existing `life-rpg` production project at
https://life-rpg-gold.vercel.app (deployment `dpl_HYWB1dxozo7pv4r19mzhE6BoCYnD`).
The production Firebase Admin variables were already configured. Added the missing
production `CRON_SECRET` as a secret; the daily reconciliation job is included in
the deployed Vercel configuration. The existing Firestore rules for the deployed
client's `progress-analysis` project deny challenge/invitation/job collections by
default. Those live rules were inspected and preserved; no Firebase rules or
participant accounts were changed.

Production build and 116 tests passed. Live HTTP checks verified app/bundle delivery,
401 responses for missing/invalid Challenges tokens, and 401 for an unauthenticated
cron request. Real participant sign-in and a scheduled cron execution have not yet
been exercised. The full two-account flow remains verified against local emulators.

The API Admin helper is in `src/server/firebaseAdmin.js` because `.vercelignore`
excludes maintenance scripts. Test tooling, screenshots and debug logs are also
excluded from deployment uploads.

## Verification performed

- `npm test`: **116 passed**, no failures or skips, including the existing
  check-in/widget and gamification tests plus Challenges domain/access/API tests.
- `npm run build`: **passed** for the website, PWA and Electron widget assets.
  Existing nonblocking Firebase chunk-size and stale Browserslist warnings remain.
- Firebase Auth/Firestore emulator + Chrome/Playwright test: **passed**. Real
  Firestore transactions were tested with concurrent invitation redemption,
  eight same-day completion requests, repeated finalization and retained settlement.
  Client SDK reads/writes were denied for participants, nonparticipants and
  anonymous callers across challenge data, photo proof, invitation and job state.
- Browser verification: **passed** with separate Alice/Bob sessions, including
  invitation navigation in an already-open tab, mutual approval, check-in/photo/
  timer proof, day/week closure, punishment fulfillment, reward claiming, reload,
  rejection, history and no horizontal overflow on mobile. Both accounts also
  opened Challenges through the full existing app navigation. Personal quest
  status, existing fields and XP remained intact. Desktop/mobile screenshots were
  inspected under `test-results/challenges/app-alice.png` and `app-bob.png`.
- `git diff --check`: **passed**. Existing uncommitted check-in/widget work was
  preserved. Temporary downloaded test tools and generated artifacts are ignored.

The emulator CLI on this Windows environment left its Java process after shutdown;
only processes matching this repository's emulator binary and the demo project
were stopped after verification. No live account or deployment was touched.

## Calendar duration and chat controls

New challenges ask for a proposed duration (default 28, configurable 1–3650
calendar days). Initial mutual approval starts the clock. A 60-day challenge lasts
60 consecutive dates including its activation date; every daily, weekday and
weekly quest shares that exact start/end. Frequency never changes the term length.
The final day closes at midnight in the fixed challenge timezone. No completions
or proposals are accepted after the term. Outstanding commitments, private proof
and history remain available.

Duration is part of the complete agreement. Changes use the same partner approval
and following-Monday activation as quest changes. The number is the total term
from the original start, not an additional extension from the change date. A change
cannot activate after the current term has ended, and cannot retroactively change
closed accounting. Existing challenges with no duration stay open until a new
finite term is explicitly agreed; old proposals lacking a duration must be rejected
and resubmitted with one. Initial/final partial weeks have no weekly shortfalls;
extra-frequency effort achieved in a final partial week still earns its surge.

The distinct Pact Board uses gold/teal participant accents and a visible term
countdown while retaining the app's fonts, navigation and accessibility.

### MCP endpoint

Use the existing connector endpoint: **https://life-rpg-gold.vercel.app/api/mcp**.
Refresh/reconnect an existing ChatGPT or Claude MCP connection to discover the new
tools. It supports the existing OAuth flow and personal API keys; authentication
is still required. We have not changed your ChatGPT/Claude account connections.

Eleven tools: `list_challenges`, `get_challenge`, `create_challenge`, `delete_challenge`,
`respond_challenge_invitation`, `propose_challenge_rules`,
`review_challenge_proposal`, `complete_challenge_quest`, `get_challenge_photo`,
`settle_challenge_commitment`, and `challenge_history`.

Example requests to a connected assistant:
- “Create a 60-day challenge with [partner email], in Asia/Kolkata.”
- “Show the agreement my partner proposed and its end date.”
- “Accept that challenge proposal.”
- “Record my reading quest today with this check-in; I met the extra threshold.”
- “Show our missed days, weekly shortfalls and earned rewards.”
- “Mark my household-chore commitment fulfilled.”

Authenticated identity comes from Firebase Auth, never from tool arguments. The
same ChallengeService enforces membership, verified invitation identity, partner
approval, assignment, current date and ownership. Agents cannot act as a partner
or inflate completions. Create/propose operations require a stable request ID for
retries. Photos return private MCP image content instead of public URLs. If a chat
client cannot supply a photo data URL, upload it in the app; never fabricate proof.
The MCP server negotiates common protocol versions for existing and newer clients.
Tool annotations distinguish read operations from mutations; `get_challenge` is
marked as a mutation because it may reconcile elapsed periods.

References: [MCP authorization](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2025-06-18/basic/authorization.mdx),
[MCP tool annotations](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/).

Verification for this refinement: 127 tests pass, including duration, ending,
legacy preservation and MCP access tests. Chrome emulator verification passes for
the 60-day UI, desktop/mobile navigation, API-key and OAuth MCP calls, private image
proof and expired/nonparticipant access. Live host account connection setup and
real participant actions are not implied by these tests.
## Deleting a challenge

The creator can delete a challenge strictly before 72 elapsed hours from its
server-recorded creation timestamp. The window does not restart when a partner
joins, an agreement activates, or rules change. Active challenges are eligible.
After that cutoff, history is preserved. The partner cannot delete the creator's
challenge. Missing/invalid legacy creation timestamps do not grant deletion.

The detail view shows the deadline and a confirmation explaining that deletion
removes the challenge for both participants and erases its quests, completions,
private photos, commitments and history. `delete_challenge` provides the same
operation to ChatGPT/Claude, requires `id` and explicit `confirm: true`, and is
annotated as destructive. Identity and the cutoff are enforced in the trusted
service using server time, independently of UI or tool arguments.

An atomic deletion receipt immediately revokes access and stops reconciliation.
All child collections and invitation lookup documents are then recursively
erased using Firestore BulkWriter. Only a minimal private receipt (creator/member
IDs, creation/deletion/purge timestamps and deleted status) remains to prevent
resurrection through retried creation and permit safe deletion retries. There is
no restore operation. If physical erasure fails, deletion remains effective; an
authorized retry or the daily maintenance scan finishes erasure even after the
window has closed. Ordinary API/history/proof reads cannot access a deleted pact.

Deletion verification: all 133 unit tests pass. Real Firestore emulator checks
cover concurrent deletion/completion/retries and physical proof/history erasure.
Chrome checks cover confirmation, cancellation, list removal, partner restrictions
and the exact cutoff. Production MCP dispatch is verified using isolated API-key
and OAuth identities. The production build and whitespace check pass.

## Challenge quests in Today, Quests and the desktop widget

The rules editor always shows frequency per week (1–7 distinct days). Daily
quests show 7; entering a smaller number switches to a flexible weekly target.
For selected-weekday quests, the count follows the checked days. The shared
calendar duration remains independent of this frequency.

The authenticated `today` API projects assigned quests from active, mutually
approved agreements into the Dashboard's Today section, Quests, and widget.
Daily/weekday quests follow the pact timezone; flexible weekly quests show
distinct-date progress. Completed quests remain visible as recorded today.
Weekly targets already met stop generating widget reminders, while an optional
extra-day completion remains available in the list. Pending, expired, ended and
deleted pacts are excluded. Personal habits/side quests and XP remain separate.

These surfaces use the same proof form and trusted completion action as the
Challenges tab. The feed refreshes after local mutations, on focus/reconnection,
and every 30 seconds for partner/MCP changes and midnight boundaries. A failed
refresh shows an error and clears stale recordable entries. Widgets served from
localhost call the hosted API using their Firebase ID token; loopback CORS
preflight is allowed without bypassing authentication. The hosted origin can be
configured with `VITE_CHALLENGES_API_ORIGIN` for a desktop development build.

Verification: 138 unit tests pass, including feed timezone/assignment/privacy,
weekly distinct-date progress, completed/ended/deleted filtering and widget CORS.
The authenticated Chrome/emulator flow verifies the always-visible frequency
input, Quests and Dashboard display, proof recording from Quests and the widget,
cross-window progress, and unchanged personal quests/XP. The production build
and whitespace check pass. Widget proof-flow screenshot:
`test-results/challenges/widget-shared.png`.

## iPhone photo uploads

The photo picker accepts the phone's image library, including HEIC/HEIF and
JPEG files larger than the old 160 KB selection limit. Source images up to
30 MB are prepared locally: decode with native browser support first, then a
lazy `heic-to/csp` fallback if HEIC is unsupported. Resize and JPEG compression
keep the private stored proof within the existing 160 KB server limit. Original
photos are not sent to a third-party conversion service. Raster export removes
EXIF/GPS metadata and retains the browser-decoded image orientation.

The form shows preparation progress, blocks submission until preparation is
complete, and ignores stale results when another photo is selected or the form
closes. Corrupt/empty/iCloud-not-downloaded files show retry guidance and clear
the input so the same file can be selected again. This shared form covers the
Challenges tab, Today/Quests and widget.

Verification: 141 unit tests pass. Chrome and WebKit photo-flow tests pass for
a real HEIC file with an empty MIME type, a multi-megabyte JPEG, EXIF portrait
orientation, rapid selection changes and corrupt-file recovery. Each submitted
result passes the production server's photo validation and size limit. These
are browser-engine checks, not a physical iPhone test. Build and PWA generation
pass; the optional decoder is excluded from initial service-worker precaching.

References: [Safari HEIC support](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/),
[HEIC decoder source](https://github.com/hoppergee/heic-to).
Third-party license and source notices are shipped under `public/third-party/`.
