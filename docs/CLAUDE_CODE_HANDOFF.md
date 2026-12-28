# ASCEND handoff for Claude Code

> **Update, 28 December 2026.** The first takeover pass is done. Read [AUDIT_2026-12-28.md](AUDIT_2026-12-28.md) for findings, fixes, open items and device-only checks. It supersedes review leads 2 to 5 below: there is now an on-device learning loop (`src/insights.ts`, `src/plan.tsx`), and the live multi-action Hinglish case passed against Groq.

## Mission

Take over development of ASCEND as a full, dependable personal transformation application. First understand and review the current repository and product in depth, including the user's later edits. Then implement improvements in the repository rather than returning only a critique or mockup. Keep existing data, behavior, visual direction, and useful work intact while making progress in reviewable stages.

The user wants less manual work. ASCEND should make it easier to see what matters today, track progress over time, learn from the user's own history, and keep future plans useful as the user's schedule, adherence, performance, and goals change. The long-term opportunity is permissioned automation: use reliable on-device signals and user-approved integrations to reduce repetitive logging, and use historical data to produce understandable, evidence-based suggestions. Do not claim automatic tracking is available when the device or integration cannot actually provide the data. Keep manual review available and make inferred data visibly different from user-confirmed data.

The product should be a polished iPhone-first app with a web app companion. It must remain usable offline for local records, visually dark at all times, and comfortable at narrow phone widths without overflow. It should feel like a personal tool, not a generic fitness dashboard.

## Why ASCEND exists

ASCEND combines personal routines and progress in one private system. The original goal was to help the user become stronger, leaner, more defined, and athletic while improving skin health, hair care, grooming, consistency, recovery, and personal development. It should answer: what should I do today, what is next, what progress is happening, what needs attention, and what is the smallest useful adjustment?

Personal profile details are not kept in this repository. The app starts with neutral placeholders, and the user enters their own profile in Settings. Calories are off until the user sets a target. No aggressive deficit should be introduced automatically.

Current saved app data and user edits take precedence.

## Health, privacy, and product boundaries

- ASCEND is an organizer, not a clinician. No diagnosis, treatment prescription, guaranteed safety, or unsupported product claims.
- Do not infer a condition from progress photos. Persistent irritation, scalp inflammation, or progressive shedding should lead to a suggestion to consult an appropriate professional.
- Supplements are never an automatic stack. Creatine requires the existing review and approval workflow. B12, D3, and magnesium stay pending until relevant tests or clinician guidance are recorded. Never recommend ashwagandha, iron, or biotin as routine additions. Whey is conditional on an actual dietary protein gap; algae-derived omega-3 is the vegetarian option if supplementation is considered.
- Retinol and salicylic acid must not be scheduled on the same night. Do not increase active frequency automatically. Do not add products or shopping-list entries from an AI suggestion without explicit approval. Prices and purchase links must be verified, not invented.
- Keep photos local. Preserve the local-first IndexedDB tracker and export/restore. If AI is online, clearly show the provider and exactly what minimum context leaves the device. Never silently save AI generated actions or future plan changes.
- Any history-based adaptation should show the time period, records used, uncertainty, and proposed change. Propose only; the user approves before schedules, goals, supplements, inventory, or training plans are changed. Do not treat missed logging as proof an activity was missed.
- Use permissions and integrations only for a clear user benefit. Explain what source is read and allow the user to turn it off. Do not promise background tracking if iOS does not permit it.
- Do not read or disclose `.env.local` values. Never put provider keys into `VITE_*` variables, client bundles, native assets, logs, documentation, or commits. Verify current configuration safely when needed. Do not assume any key is still valid.

## Current application as found in this checkout

The repository describes itself as ASCEND 2.0 in the README and package is version 2.1.0. Treat this mixed naming as historical; review the current release state before renaming anything.

### Working product areas

- Always-dark, responsive dashboard and navigation for Home, Routines, Calendar, AI Coach, Products, Progress, Fitness, Nutrition, Recovery, and Settings.
- Editable recurring schedule with weekday/weekend times, per-day occurrence changes, completion, skipped state, notes, and reminders.
- Skin care schedule with retinol and optional salicylic acid spacing; hair wash and styling plan; dry-skin body-care routine with moisturizer selection; workout and meal prompts.
- Product inventory with purchase state, stock, brand, size, user-editable URL and verification data. Seeded offer records are in `src/offers.json`; links/prices should not be treated as authoritative unless their verification state says so.
- Supplement records for creatine, whey, B12, D3, magnesium, and algae omega-3 with review/evidence gates, dose, observations, and dates. Do not remove or weaken the approval gates.
- Nutrition, hydration, workouts/sets, sleep, measurements, private local progress photos, check-ins, and progress history.
- Local JSON export/restore, legacy localStorage migration, versioned IndexedDB data, pre-migration snapshots, preservation of the original record, and safeguards against replacing user-edited products or making duplicates.
- On-device rule-based coach; optional server-side AI for topic-scoped Q&A and structured log proposals. English, Hindi, and Hinglish are intended. Activity proposals require edit/review/approval. Online request disclosure is shown. Photos are not passed to the coach.
- PWA service worker and Capacitor iOS wrapper, with local notification scheduling and native backup share integration.

### Starting inventory and routines

The starter product list and routines are in `src/catalog.ts`, and the workout templates are in `src/training.ts`. They are templates to adapt, not prescriptions. Current editable statuses always win over this baseline.

## Architecture map

- `src/main.tsx`, `src/ui.tsx`, `src/style.css`: React entry point, application context/shell, responsive interface and always-dark styling.
- `src/model.ts`: Zod data model, initial workspace, validation, IndexedDB access, migration, schedule/occurrence logic and progress calculations.
- `src/catalog.ts`, `src/training.ts`, `src/release.ts`, `src/offers.json`: seeded routine/product/food/exercise data, supplement types, release offer records.
- `src/organize.tsx`, `src/Supplements.tsx`: routine, care, supplement, calendar, inventory, settings and backup/restore experiences.
- `src/tracking.tsx`: food, hydration, training, sleep, check-ins and progress interfaces.
- `src/coach.tsx`, `src/coach-data.ts`, `src/coach-answers.ts`: local coach, minimal context selection, local parsing and online workflow with user approval.
- `netlify/functions/ascend-ai.mjs`, `netlify/functions/lib/provider.mjs`, `guard.mjs`: online server endpoint, provider calls/retries, allow-listed topic context and output validation.
- `src/device.ts`, `capacitor.config.json`, `ios/`: platform detection, local notification scheduling, backup sharing, Capacitor iOS project.
- `sw.js`, `scripts/offline.mjs`, `manifest.webmanifest`, `public/`, `icons/`: installable/offline web shell and static assets.
- `scripts/server.test.mjs`, `tests/`, `scripts/live-coach.mjs`, `scripts/check-links.mjs`: mocked server contract tests, browser/mobile viewport workflows, opt-in live provider smoke check, and product URL verification utility.
- `README.md`: user guide and known platform requirements. Read and update it when real capabilities change.

Storage is local IndexedDB (idb-keyval) and profile timezone-aware dates. The project has an iOS wrapper targeting iOS 16.4, bundle ID `app.ascend.personal`, Capacitor 8, and Node/npm scripts in `package.json`. Netlify hosts the optional function. Local app content and photos are not a cloud synchronization product.

Useful commands:

```sh
npm ci
npm run dev
npm test
npm run build
npm run ios:sync
npm run ios:open
node scripts/live-coach.mjs https://<deployed-site>
```

The iOS commands require macOS/Xcode for signing, installation, and physical-device validation. Browser WebKit is not equivalent to a physical iPhone. Do not claim notification permission/delivery/rescheduling, native share sheet restore, physical safe area, or installed native build are verified until exercised on a real iPhone.

## Known limitations and important review leads

1. Most activity, food, water, sleep, measurements, and training inputs are currently manual. Design a realistic, privacy-first roadmap for lower-friction capture, separating what iOS can provide automatically (such as permitted HealthKit data through a native integration) from activities that still need confirmation. Do not add broad permissions without a working use case. Start with the user's approval and device capability constraints.
2. The current AI is a focused coach/parser, not a longitudinal planning agent. Historical context in `relevantData()` is limited by topic and mostly to the recent week or latest checks. Any longer trend analysis should be local where practical, explainable, bounded, and tested against missing/inconsistent records.
3. The current online parser can omit a distinct completed action. Recent work added a deterministic, evidence-based recovery in `netlify/functions/lib/guard.mjs`; it still creates only proposals and is covered by regression tests. Review its English/Hindi clause matching for false positives, date correctness, conjunctions, negations and ambiguity before expanding it.
4. `scripts/live-coach.mjs` uses synthetic tracker records only. A real live run previously verified a Hinglish creatine action plus “retinol last night” date mapping, and exposed omission of a second hair-care action. After a deterministic recovery and refreshed local test run, later attempts to contact local preview were blocked by the execution environment. Current real-provider behavior for the recovered multi-action case is therefore not yet proven. Never describe mocked tests as a real provider check.
5. The README's older “Verified release results” paragraph may be stale: current project has ten server tests and 26 Playwright cases, with the latest observed run reporting 25 passed and one skipped. Recheck before updating counts. Keep the later section describing physical iPhone/deployment requirements accurate.
6. `git status` previously showed repository source files as untracked in the current checkout. Inspect status and repository history before any Git operation. Do not run cleanup, reset, checkout, or commit unless explicitly requested.
7. iPhone connection over USB does not provide the Mac/Xcode signing environment. User can provide a paired Mac later; until then, document native device requirements and keep progressing on the web and testable code.

## Requested in-depth takeover workflow

### Phase 1: Establish truth and protect the workspace

- Read this document, `CLAUDE.md`, README, current Git status/history, app entry points, tests, migration code, schemas, coach guard, server provider, iOS wrapper, and deployment settings.
- Do not inspect or print `.env.local` values. Look for `AGENTS.md`, other project instructions, TODOs, and existing user edits.
- Run baseline tests and build. Record exact output, failures, warnings, and tests that are mocked. Inspect the UI at 320/375/390/430 CSS px, dark appearance, keyboard/open forms, safe areas, and landscape where tools allow.
- Trace a user's record through input -> validation -> local persistence -> export/restore -> migration -> analytics -> coach context -> approval. Identify destructive or misleading paths.
- Produce a prioritized audit with severity, file/area, evidence, user impact, and a concrete fix. Distinguish confirmed defects from risks and unverified device behavior.

### Phase 2: Plan the lower-manual-work product

Recommend a staged plan ordered by real user impact. Examine appropriate native integrations (HealthKit, reminders, calendar, shortcuts, widgets, iOS share/import, camera/photo pickers) only where they help. For each, state what data is read, OS limits, consent, offline behavior, fallback, and implementation/test needed. Avoid background/location/microphone collection without a specific feature and explicit permission.

Design an explainable learning loop that can use the user's records to:

- Summarize adherence, sleep/recovery, nutrition, workout consistency and performance, routine tolerance, and progress trends over useful time windows.
- Detect data gaps and contradictions instead of inventing values or interpreting silence as failure.
- Suggest small, goal-aligned future plan adjustments with a reason, records/time window used, confidence/limitations, and a preview diff.
- Ask the user to accept, edit or reject each meaningful change; preserve an undo/change history and make it easy to revert.
- Keep medical and supplement decisions, product buying, and aggressive weight/calorie changes out of automatic optimization.

### Phase 3: Implement continuously

- Make scoped changes while preserving the current dark iPhone UI, data, migrations, backups, offline operation and approval gates.
- Add regression coverage for every bug and migration/security risk fixed. Do not weaken tests just to get a green run.
- Verify every change with build and relevant tests. Verify real provider output only with synthetic records and do not print secrets. Mark unavailable physical iPhone checks clearly.
- Update README and this handoff when product behavior changes. Keep status updates short and finish concrete implementation work rather than stopping at a proposal.

## Definition of good progress

ASCEND should reduce repeated data entry while remaining honest about what it knows. The user can open it and quickly see the next useful action; record or import data with minimal friction; understand trends and why a suggestion was made; approve a future plan that fits real life; retain ownership of private data; and undo changes. It remains calm, dark, readable, and reliable on an iPhone without overflow.
