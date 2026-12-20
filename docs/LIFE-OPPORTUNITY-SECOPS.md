# PERSONAL RADAR — Life & Opportunity Tracker + Personal SecOps

> Product and implementation specification. This document does not claim that external price feeds, breach-monitoring providers, or account OAuth integrations are already connected.

## 1. Product placement

Add two independent modules to PERSONAL RADAR and a compact combined summary card on the main dashboard:

- **الرادار الشخصي للفرص والاهتمامات** — Life & Opportunity Tracker
- **الاستقرار والأمان الرقمي** — Personal SecOps

The modules are personal and private. They must not be mixed with the public-trends collection pipeline or with the separate Media Command Center project.

## 2. Life & Opportunity Tracker

### 2.1 Watchlists

Allow the owner to create, edit, pause, and delete tracked interests:

- Commodities and materials (e.g. metals, industrial inputs).
- Devices and equipment (brand/model or exact product).
- Gold and currencies.
- Technology, platform policy, API, and developer-product updates.

Each watch item should support: title, category, keywords, region/currency, trusted source URLs, target price or threshold (optional), direction (above/below/change), polling interval, enabled state, and notes.

### 2.2 Price tracking

- Store timestamped observations with source, currency, unit, and retrieval time.
- Never display a price without source, unit, currency, and observation timestamp.
- Distinguish live provider data, public-page observations, and user-entered observations.
- Show trend/change only when at least two valid observations exist.
- Flag stale or unavailable feeds; never fabricate or extrapolate a current price.
- Use provider adapters with strict allowlists, timeouts, response-size limits, SSRF protection, and per-provider rate limits.
- Do not scrape login-only, paywalled, or access-controlled pages.
- Do not enable paid feeds by default. API keys must be stored as Worker secrets, never in the browser, D1 plaintext, source control, or logs.

### 2.3 Technology and platform watch

Create a curated watchlist for official release notes and policy/API change feeds (for example Meta developer changelogs, Google product/security notices, browser/platform updates, and relevant vendor status pages).

Each event should include: publisher, canonical URL, published/observed time, affected product, concise summary, impact level, confidence, and recommended review action. Separate confirmed official announcements from third-party commentary.

### 2.4 One daily decision digest

Generate one consolidated daily digest in the configured Cairo time window. Include only items that cross the owner's configured significance threshold:

- Price crossed a target or moved beyond a configured percentage.
- A tracked product has a verified availability or price change.
- An official platform/API change may affect a connected workflow.
- A security event requires action.

Deduplicate related items and suppress repeated alerts until the state changes or a configurable cooldown expires. If nothing qualifies, report “لا توجد تغيّرات تستدعي قرارًا اليوم” rather than generating noise. The digest should link to original evidence and clearly state uncertainty.

## 3. Personal SecOps

### 3.1 Security overview

Provide a private posture dashboard with:
- Known account inventory and connected-app inventory.
- Breach-check status and last checked time.
- OAuth permission review status and last reviewed time.
- Backup checklist, last successful backup date, and overdue reminders.
- Security actions due soon and unresolved findings.

Use statuses such as: healthy, review_due, action_required, not_configured, provider_unavailable. Never label an account “safe” merely because no breach result was returned.

### 3.2 Breach exposure checks

- Email and phone identifiers are optional and must be explicitly added by the owner.
- Never send raw identifiers to an unapproved third party.
- Prefer a provider-supported privacy-preserving lookup (e.g. k-anonymity/range protocol) where available. If an API requires a paid key or direct identifier disclosure, keep the integration disabled until the owner explicitly configures and approves it.
- Store only the minimum required identifier representation; prefer a keyed HMAC fingerprint with a server-side secret, not a plain hash of an email/phone. Do not store passwords, authentication codes, or full breach dumps.
- Return provider name, check time, breach name/date where permitted, affected data classes, confidence, and remediation links. Do not expose breached passwords or personal records.
- Phone-number breach monitoring must remain “غير مفعّل” unless a reputable provider explicitly supports it and its privacy terms are reviewed.
- Rate-limit checks and prevent enumeration of arbitrary third-party identifiers.

### 3.3 Connected-app permissions

- Start with a manual inventory and review checklist.
- OAuth integrations must use official provider consent screens, least-privilege read-only scopes by default, state/PKCE, secure token storage, revocation support, and clear permission-expiry/review dates.
- Never request or store the user's Google/Meta password, session cookies, or copied access tokens in the UI.
- Do not claim to inspect Google, Facebook, Instagram, or other account permissions until that provider's OAuth integration is implemented, authorized, and verified.
- Show each provider as connected, not connected, permission review due, or unsupported.

### 3.4 Backup and recovery reminders

Allow the owner to record backup targets and schedules without storing credentials:
- Google account/device backup checklist.
- Important cloud storage backup checklist.
- Personal Radar database/export backup status.
- Recovery-code and recovery-contact review reminders.

A reminder is not proof that a backup exists. Only mark a backup successful after a verifiable backup job or explicit owner confirmation, with timestamp and destination metadata. Never store recovery codes or passwords in the tracker.

## 4. Navigation and dashboard

Add two sidebar routes:
- `/opportunities` — watchlists, price history, technology updates, daily digest.
- `/security` — security posture, breach checks, app permissions, backup reminders.

Add a compact dashboard summary for each module with a clear link to its details. Keep existing radar navigation and workflows unchanged. The modules must be responsive, RTL, keyboard accessible, and consistent with the existing UI.

## 5. Data model proposal

Use a new additive D1 migration. Suggested tables:

- `watch_items`: owner-defined watchlists and thresholds.
- `watch_observations`: timestamped price/status observations with source metadata.
- `watch_events`: deduplicated technology, policy, and price events.
- `daily_digests`: generated digest records and delivery state.
- `security_identifiers`: minimal protected identifier fingerprints and provider configuration state.
- `breach_checks`: provider check metadata and sanitized findings only.
- `connected_app_inventory`: provider, connection state, granted scope names, review date, and revocation metadata; never raw secrets.
- `security_reminders`: backup and permission-review reminders with completion evidence.

All user-owned records must be scoped to the authenticated device/account model already used by the application. Add indexes for status, due dates, provider, and observation timestamps. Retention and deletion rules must be documented and tested.

## 6. Security and privacy requirements

- Keep every new API route protected by the existing device authentication and CSRF policy; add explicit rate limits to checks and provider callbacks.
- Validate and normalize every input server-side with strict schemas and length limits.
- Apply the existing SSRF defenses to all user-configured URLs and revalidate every redirect.
- Encrypt sensitive provider tokens and identifier material using a server-side secret/key-management design; never log secrets or identifiers.
- Use least privilege, explicit consent, revocation, audit events, and data deletion.
- Avoid third-party tracking scripts and do not transmit personal data to analytics.
- Add threat-model coverage for account takeover, identifier enumeration, SSRF, token leakage, malicious feeds, replay/CSRF, and notification spoofing.
- Do not enable integrations by default and do not silently create paid-service dependencies.

## 7. Acceptance criteria

A module is not “implemented” until all relevant criteria pass:

1. CRUD for watchlists and reminders persists through protected API + D1, with validation and authorization tests.
2. Every price observation displays its provenance, unit, currency, and timestamp; stale/unavailable values are explicit.
3. Official technology updates retain canonical evidence and distinguish official from secondary sources.
4. Daily digest generation is idempotent, deduplicated, configurable, and tested against the Cairo timezone.
5. Breach checks do not disclose raw identifiers; provider absence and errors are shown as not configured/unavailable, never as clean.
6. OAuth permission inventory is backed by a real provider authorization flow before it can be shown as connected.
7. Backup reminders never imply a successful backup without evidence.
8. Unit, integration, route-security, migration, and browser E2E tests cover all new actions and failure states.
9. Typecheck, tests, production build, and CI pass before merge.
10. Deployment and real-provider verification are reported separately from code completion.

## 8. Delivery phases

- **Phase A — Safe foundation:** D1 migration, protected CRUD APIs, UI routes, manual watchlists, manual account/app inventory, backup reminders, and tests.
- **Phase B — Verified public feeds:** official platform changelogs and approved public price sources with provenance and stale-data handling.
- **Phase C — Daily decision digest:** scoring, deduplication, Cairo scheduling, in-app notification, and delivery verification.
- **Phase D — SecOps providers:** privacy-reviewed breach provider and official OAuth permission integrations, each separately opt-in and tested.

Do not present Phase B–D as available until their real providers, credentials, consent flows, and production checks are complete.
