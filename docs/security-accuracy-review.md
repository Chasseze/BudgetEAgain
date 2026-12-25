# Security and financial accuracy review

This branch is a staging candidate, not a production deployment. No financial records were used in tests or changed.

## Changes
- Enforced nosniff, anti-framing, referrer and permissions headers; proposed CSP in report-only mode to avoid breaking Firebase/Google authentication or optional analytics. Enforce CSP only after staging validation.
- Removed Firestore runtime response caching; delete the old named cache when the new application starts and on sign-out.
- New receipts store only their owner-scoped Storage path; authenticated SDK downloads return a temporary browser object URL. Existing Firebase token-backed URLs are translated to their same-bucket path when possible; old bearer tokens are **not** revoked or migrated automatically. Existing attachments are preserved.
- Verification mail has atomic per-account cooldown and daily limit, and confirmation tokens are consumed transactionally. Full account purge requires fresh authentication on the server; client refreshes its Firebase token. Direct owner-scoped record writes are still permitted.
- Dashboard shows signed net cash flow, spending budget comparison and consistent decimals; reduced visual clutter, added the period selector, and corrected savings-rate wording.
- Concurrent posts from updated clients use stable occurrence IDs and transactions; old app versions can still post with legacy random IDs, so test and refresh all clients on rollout.
- Transaction list renders in batches, category totals aggregate in one pass, and failed transaction loading displays a warning. Historical query is intentionally unchanged until monthly rollups and recurring-report parity are designed and tested.

## Staging and rollout checklist
1. Test against a separate Firebase project with two synthetic accounts, including unauthenticated users and cross-account reads/writes; compare the actual deployed rules, not just repository files.
2. Configure and verify CORS for authenticated SDK receipt downloads on the actual staging origin (see Firebase Storage download docs). Test upload, reopen, edit, remove, existing path-only and legacy attachments, logout and account switching. Do not revoke any existing link tokens until backups and migration are verified. Storage metadata and prior exports may contain old tokens; a planned credential migration is required.
3. Verify email/password and Google login, email confirmation, token reuse rejection and purge on synthetic accounts only. Consider verified email and Firebase App Check in monitor mode before enforcement; never enable blindly on existing devices.
4. Verify headers in preview, inspect CSP violations, confirm auth popups, fonts, graphs, camera, downloads and analytics opt-in; tighten and enforce only when functional.
5. Review package vulnerability scan results, Firebase IAM/authorized domains, MFA and recovery settings. Use dependency fixes compatible with Firebase; do not blanket-upgrade or change live rules without review.
6. Preserve all prior history. First measure Firestore reads and page performance; introduce indexed date-range reads plus monthly aggregates in a later change, preserving accurate reports and recurring schedule anchors.
7. Test mobile and desktop with fictional zero income, expense-only deficit, balanced and positive cash flow; compare summaries against transaction totals. Run concurrent recurring posting checks.

## Verification in this branch
- Updated Firebase web SDK to 13.5.1, Admin SDK to 14.7.0, Functions SDK to 7.4.1 and Nodemailer to 11.1.0, plus compatible transitive updates. Both npm audits of production dependencies reported zero known advisories at review time. This does not prove application security or cover future disclosures.
- The build and fictional/unit tests pass, including the report sending regression suite, confirmation replay, verification throttling, stale-account-purge rejection, receipt account/path checks and signed balance formatting.
- A browser preview of the isolated dev server is unavailable in this environment; production Auth/Storage and the existing receipt migration require staging verification. No live project settings, transactions, or delivery recipients were changed.

The newer Firebase SDK increased the generated Firebase bundle; measure cold-start time in staging before claiming overall speed improved. List rendering and category aggregation reduce work but are not a measured end-to-end speedup.

### CSV import date and staging isolation follow-up
- Date-only CSV input must be valid ISO calendar format (YYYY-MM-DD); invalid or ambiguous dates block import until corrected. A prior UTC conversion could shift the first day of a month or year to the previous day in US Central time.
- Run `TZ=America/Chicago npm test` before release. January 1, month boundaries, leap years and invalid dates are covered.
- The checked-in `.firebaserc` and `.env.production` both target production. A Hosting preview of that build is **not** isolated. Do not use it for synthetic account or write tests; use an emulator with a demo project, or a separately approved Firebase staging project and matching build-time configuration. Keep SMTP disabled in test environments.
- Before any real import, validate and reconcile all rows (not just the visible preview), explicitly confirm income/expense, currency, category, amount, date and description, and review possible duplicates. Unknown types and categories must not be silently guessed during preparation.

### Local synthetic isolation verification
Using a deliberately nonexistent demo Firebase project, the local Auth, Firestore and Storage emulators passed all 12 isolation checks: two fictional signed-in accounts; owner transaction create/read; cross-account and signed-out transaction denial; protected report-address verification fields; owner receipt upload/download; cross-account and guest receipt denial; HTML upload rejection. No real accounts, credentials, transactions, receipts, SMTP or cloud resources were used. This verifies the candidate rules, not the deployed production rules, Google OAuth, real hosting headers or real Storage CORS.

Reproduce with Java 21 and the pinned compatible CLI used for the successful test:

```bash
npm ci
npx --yes firebase-tools@15.40.0 emulators:exec --config firebase.emulator.json --project demo-budget-isolation --only auth,firestore,storage 'node tests/firebase-isolation.mjs'
```

The test asserts loopback-only emulator addresses, hard-codes the demo project ID and never loads the production environment. A hosted staging project still needs separate approval and verification before release.

### Hosted Spark verification (December 25)
- Created a separate no-billing Firebase project with its own Web app, Hosting, Auth and locked-down Firestore. No production records or attachments were copied. The Spark-only test build disables receipt Storage, all app-triggered email delivery and full account purge; it prominently identifies itself as staging and discourages indexing. Deploy only Hosting and Firestore rules with a staging-specific config and the explicit staging project ID. Do not deploy or configure Storage or Functions on Spark.
- All 21 application tests and the staging build passed. Ten hosted Firestore checks with synthetic accounts passed (ownership, cross-user and guest denials, protected verification fields). The hosted browser passed email signup/login/logout, expense persistence, date display, and signed cash flow versus remaining budget. Hosting returns all proposed security headers, including CSP report-only, not enforced.
- Google popup worked in Chrome. Redirect fallback initially returned to the signed-out page on the web.app origin. On the same-origin firebaseapp.com origin, the service worker was intercepting Firebase's reserved auth handler. The navigation fallback now excludes all reserved /__/ URLs, and the same-origin redirect test passed. The matching web.app origin and its exact /__/auth/handler redirect URI must be authorized for the project OAuth client before switching VITE_FIREBASE_AUTH_DOMAIN to that project's web.app hostname. The staged web.app callback was saved and the same-origin build deployed; immediate OAuth was still returning redirect_uri_mismatch while Google settings propagate. Retest both popup and redirect on the intended origin, including browsers restricting third-party storage, before considering a production release. See https://firebase.google.com/docs/auth/web/redirect-best-practices.
- The Spark test build does not prove hosted receipt CORS, legacy receipt migration, email/report functionality, or account purge. These need separate hosted or equivalent controlled verification; Cloud Storage and Functions require the Blaze plan for a new Firebase project. A production release remains gated on these tests plus correct production-origin OAuth configuration and rollback preparation. No billing link or production change was made.
