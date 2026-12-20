# PERSONAL RADAR — Personal Intelligence OS

This specification extends PERSONAL RADAR with five private, owner-controlled modules. It is a product/engineering specification, not a claim that external providers or application features are already connected.

## Product boundaries

- Keep this system independent from the separate Media Command Center.
- Keep local trend collection (Mahalla/Egypt) intact; personal records and private integrations must use separate tables, APIs, retention rules, and access controls.
- Use the existing device-authentication, CSRF, rate-limit, D1 migration, and security-header architecture. Every private route is protected by device auth.
- No paid provider, OAuth connection, breach lookup, price feed, backup job, or desktop activity capture is enabled by default.
- Never request passwords, session cookies, recovery codes, or pasted access tokens.

## 1. Life & Opportunity Tracker — الرادار الشخصي للفرص والاهتمامات

### Watchlists and observations
- Owner-managed watchlists for materials, commodities, equipment, devices, gold, currencies, and other selected interests.
- Each item has a category, exact product/material identity, region, currency, unit, trusted sources, optional target/threshold, comparison direction, interval, notes, and enabled state.
- Store timestamped observations with source, canonical URL, retrieval time, currency, unit, and data-quality state.
- Never show a price without provenance, unit, currency, and timestamp. Do not calculate a trend from fewer than two valid observations. Mark stale, unavailable, user-entered, and provider-retrieved values distinctly.
- Public source adapters must use allowlists, strict timeouts and response-size limits, redirect revalidation, SSRF protections, and per-provider rate limits. Never scrape login-only, paywalled, or access-controlled pages.

### Technology and platform watch
- Track official release notes, security notices, platform policy changes, API changelogs, developer-product updates, and vendor status pages.
- Store publisher, affected product, canonical evidence URL, published/observed timestamps, summary, impact, confidence, and recommended review action.
- Label official announcements separately from secondary reporting and commentary.

### One daily decision digest
- Produce one deduplicated digest in a configurable Cairo-time window.
- Include only events crossing owner-defined significance thresholds: meaningful price movement, verified availability change, official API/policy change affecting a workflow, or security action due.
- Suppress repeated unchanged alerts during a configurable cooldown. Link every item to evidence and show uncertainty.
- If nothing qualifies, state: «لا توجد تغيّرات تستدعي قرارًا اليوم».
- Do not turn the digest into a noisy general-news feed.

## 2. Personal SecOps — الاستقرار والأمان الرقمي

### Security posture
- Private dashboard for account inventory, connected-app inventory, breach-check state, permission-review dates, backup reminders, unresolved findings, and due actions.
- Use explicit states: healthy (only with evidence), review_due, action_required, not_configured, provider_unavailable, and unsupported.
- An absent provider response is never proof that an account is safe.

### Breach exposure
- Email/phone identifiers are optional and must be explicitly supplied by the owner.
- Never send raw identifiers to an unapproved third party. Prefer provider-supported privacy-preserving range/k-anonymity lookups. If direct disclosure or paid credentials are required, keep the integration disabled pending explicit approval.
- Store only minimum necessary protected material; use a keyed HMAC fingerprint with a server-side secret where applicable. Never store passwords, one-time codes, or breach dumps.
- Return sanitized breach metadata and remediation links only. Phone checks remain unsupported/not configured unless a reputable provider and its privacy terms are verified.
- Rate-limit checks and prevent arbitrary-identifier enumeration.

### Connected app permissions
- Begin with a manual inventory and owner-reviewed checklist.
- Google, Meta, and other integrations require official OAuth consent, least-privilege scopes, state/PKCE, secure server-side token handling, revocation, audit trail, and clear review dates.
- Do not claim to inspect permissions until the provider integration is authorized and verified. Never collect passwords, session cookies, or copied tokens.

### Backup and recovery
- Track reminders for Google/device backup, cloud storage, PERSONAL RADAR exports/database, and recovery-contact/code review.
- Store no credentials or recovery codes.
- A reminder is not proof of backup. Mark success only after a verifiable backup job or explicit owner confirmation, with timestamp and destination metadata.

## 3. Signal-to-Action OS — رادار القرار الشخصي

- Provide a private inbox accepting a URL, pasted text, note, uploaded screenshot/image, or manually entered idea.
- Normalize and retain the original source, capture timestamp, owner tags, and extracted text/metadata where technically available.
- Let the owner define goals, projects, assumptions, constraints, and decision deadlines.
- Link each captured signal to relevant projects only when supported by evidence or owner confirmation.
- Generate an action brief: what changed, which project/assumption may be affected, evidence, confidence, possible opportunity/risk, recommended next step, and what remains unknown.
- Keep AI-generated inferences visibly separate from verified facts. Never autonomously execute financial, publishing, account, or destructive actions.

## 4. Bias & Narrative Lens — محرك تحليل التغطية والانحياز

- Accept a story URL or selected topic and compare up to five independent sources covering the same event.
- Extract claims with source attribution and canonical links; cluster equivalent claims without erasing disagreements.
- Separate: independently corroborated facts, single-source claims, opinion, promotional language, unsupported inference, and material omissions/questions.
- Show a source-by-source comparison matrix, publication/update times, evidence links, and confidence.
- Do not label a source or person as deceptive based solely on tone or disagreement. “Omission” must be phrased as a coverage gap/question, not proof of intent.
- If fewer than two credible independent sources are available, disclose that limitation instead of fabricating a comparison.

## 5. Life Time-Machine — الذاكرة الزمنية للملفات والحسابات

- Create a searchable, chronological record of owner-approved events: items saved to the app, uploaded files, app actions, project notes, and connected-source events.
- Optional file/cloud/browser/device integrations require explicit user authorization and least-privilege scopes. Do not silently monitor the device, read unrelated private content, or collect keystrokes/screenshots in the background.
- Store event type, timestamp, source, title, project association, and a link/reference to the original object where permitted.
- Support timeline filters, text search, project view, and deletion/export controls.
- Deduplicate by stable provider IDs or content fingerprints without deleting distinct versions.
- Explain retention and allow the owner to disconnect a provider and delete imported records.

## Navigation and dashboard

Add dedicated routes:
- `/opportunities` — watchlists, price history, official technology updates, and daily digest.
- `/security` — security posture, breach-check state, connected-app inventory, and backup reminders.
- `/decisions` — captured signals, projects, decision briefs, and action status.
- `/narrative` — source comparison, claim matrix, and coverage gaps.
- `/timeline` — searchable personal timeline and approved integrations.

Add compact status summaries to the main dashboard. Preserve existing radar routes and workflows. All pages must be RTL, responsive, keyboard accessible, and usable on narrow mobile screens.

## Additive data model

Use additive D1 migrations; never rewrite existing trend tables for private records. Proposed tables:
- `opportunity_watch_items`, `opportunity_observations`, `opportunity_events`, `daily_decision_digests`
- `security_accounts`, `security_identifiers`, `security_breach_checks`, `connected_app_inventory`, `security_reminders`
- `decision_projects`, `decision_signals`, `decision_links`, `decision_briefs`
- `narrative_cases`, `narrative_sources`, `narrative_claims`, `narrative_comparisons`
- `timeline_events`, `timeline_integrations`, `timeline_sync_cursors`

All private records must be scoped to the current owner/device security model. Add indexes for status, category, due date, provider, project, and event timestamps. Define retention, export, and deletion behavior before production use.

## Security and privacy acceptance criteria

1. All private APIs enforce device authentication, CSRF, schema validation, rate limits, and owner scoping.
2. User-configured URLs pass existing SSRF defenses, redirect revalidation, allowlists, and bounded fetches.
3. Secrets are stored only as Worker secrets or through an approved encrypted server-side design; never in browser storage, D1 plaintext, source control, or logs.
4. Every external provider is opt-in, documented, revocable, and tested for provider failure and stale data.
5. No UI claims a provider is connected, an account is clean, a price is current, or a backup succeeded without verifiable evidence.
6. AI summaries and recommendations preserve source attribution, uncertainty, and a human decision boundary.
7. Owner can inspect, export, disconnect, and delete personal records and imported data.
8. Unit, integration, migration, authorization, abuse-case, and browser E2E tests cover every action and failure state.
9. Typecheck, unit tests, integration tests, full E2E, and production build pass before merge.
10. Code completion, provider authorization, D1 migration application, and production deployment are reported as separate statuses.

## Delivery sequence

- **Phase A — Safe foundations:** private data model, CRUD APIs, UI routes, manual watchlists, manual security inventory, backup reminders, projects, captured notes/URLs, and timeline for in-app events.
- **Phase B — Evidence ingestion:** approved public price sources, official platform/API feeds, source comparison, and evidence-backed narrative clustering.
- **Phase C — Decision intelligence:** project linking, confidence-aware decision briefs, deduplication, and one daily Cairo-time digest.
- **Phase D — External personal integrations:** breach provider and Google/Meta/cloud/device integrations, only after provider review, explicit consent, secure token handling, and separate verification.
- **Phase E — Advanced timeline capture:** approved file/cloud/browser integrations with bounded sync, deduplication, retention, and user deletion controls.

No Phase B–E capability may be represented as live until its real provider, credentials/consent, tests, and production behavior are verified.
