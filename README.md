# ASCEND 2.0

*Become your next version.*

ASCEND is a local-first personal transformation journal with an iOS app and an installable web app. Both use the same always-dark interface. Routine tracking, photos, food, training, progress, backups and the on-device coach work without an account or API key.

## Run locally

Use Node 22.14 or later and npm.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. To run the offline-capable production build, use `npm run build` followed by `npm run preview`. Open it online once before testing offline reloads. Each origin and browser profile has independent storage.

## Install on iPhone

**Native app.** The repository includes a Capacitor 8 iOS project using Swift Package Manager, the original ASCEND icon, a dark launch screen, a system share sheet for backups, and local notifications. The deployment target is iOS 16.4. On a Mac with an Xcode version compatible with Capacitor 8 and the target device, run:

```sh
npm ci
npm run ios:sync
npm run ios:open
```

Select the App target, set your signing team and choose your device. The provisional bundle identifier is `app.ascend.personal`. Adjust it for your Apple developer account before distribution. Run from Xcode or archive for TestFlight. Sync again after changing the web application. The native app bundles its interface and assets for first launch offline.

**Home Screen app.** Open the deployed HTTPS site in Safari and use Share → Add to Home Screen. On iPhone, the bottom navigation provides Home, Routines, Calendar and AI Coach. More opens the remaining destinations. Safe-area spacing accommodates the status bar and home indicator.

## Use ASCEND each day

1. Open **Home** to see the next activity and daily targets. Tap a timeline row for instructions, product availability, individual product-use entries, notes, skip and time changes. Tap the circle after completing the whole activity. Earlier pending activities are labeled overdue.
2. Use **Quick log** for food, water, training, sleep or a daily note. Portions in Nutrition use grams and each food’s values per 100 g. Add custom label values for your own products. **Log exercise** saves a whole exercise at once, with one line for each weight or rep count. It suggests names you have used and starts from your last session.
3. In **Routines**, change times, repeat days and weekend overrides. A blank repeat-days field pauses the routine. Care guide controls wash days, retinol and optional salicylic acid. A scheduled acid treatment moves past a retinol night. The next interval starts from that adjusted treatment date.
4. Review supplements before activating creatine. Record relevant conditions and medications and confirm review. Product purchases remain separate decisions in **Products**. Change a conditional item’s status explicitly to put it on the shopping list.
5. Use **Calendar** to inspect or adjust an individual occurrence. **Fitness** contains the weekly plan, the existing exercise templates, restrictions and history. **Settings** controls the profile, IANA time zone and goals. Calorie tracking is off until you set a target.
6. In **AI Coach**, ask a schedule question or enter a daily update and tap **Mark my day** or **Log this**. Inspect the date, action and observation, edit them, then approve or reject. Partial treatment observations can record product use without completing the entire evening routine.
7. Use **Progress** for weight, waist, private monthly photos, skin tolerance, scalp and shedding observations, haircut history and reviews. Compare two photos in the same category. Weekly statistics use saved entries. The recovery percentage estimates sleep duration relative to the configured goal.

8. Open **Insights** to see what the last four weeks of your own records show. When a pattern repeats often enough, ASCEND suggests a plan change with the records behind it and a before/after view. Approve, edit or choose Not now. Approved changes stay in **Plan history** with an Undo button. If you ticked Sleep one day and Wake the next but logged no sleep, **Review** drafts those nights from the activity times. Nothing is saved until you choose **Add sleep**, and existing sleep entries are never replaced.

### Logging with fewer taps

- **Quick log** adds 250 or 500 ml of water in one tap, and has weight and whole-session entries.
- **Fitness → Log whole session** lists the planned exercises with your last numbers filled in. Only the exercises you tick are saved.
- **Nutrition → Log again** re-adds your usual portions in one tap or repeats the previous day’s meals after you confirm.
- **Home** shows the next activity with a one-tap **Done** button and a ring for the day’s progress.
- **Insights → Trends** charts sleep, protein, water and weight over 2, 4 or 12 weeks. Days you did not log stay empty.
- **AI Coach → Mark my day** reads typed or dictated amounts, such as “200 g paneer, 500 ml water, slept 2 to 9:30, weight 70.5”. Check, edit or leave out each one, then approve them together. This works offline, in English, Hindi and Hinglish, and these amounts are not sent to the online provider.
- **A whole day in one go:** type or dictate “on 28th December I woke up at 7:30 am, started work at 9 am, gym at 6 pm”, then tap **Mark my day** (after dictating, the list opens by itself when you tap Stop). Check the times and approve them together. Clear English is read on the device. If anything is unclear and online AI is on, your account of the day is sent with your activity names and usual times; amounts of food, water, sleep and weight are taken out first. A time, date or event you did not say is never accepted.
- **Dictate** shows words as you speak and keeps listening through pauses until you tap Stop. If the phone blocks it, use the microphone on the keyboard.
- Tap any food, exercise or check-in entry to correct or remove it. Entries cannot be dated in the future.
- Between midnight and 5 AM, Home offers to log to the evening you are still finishing.

### How suggestions work

**Build my weekday routine around my logs** appears in Insights after five recorded weekdays, when the times of at least two steady activities differ from the plan by 30 minutes or more. It moves the whole day in one step that you can edit, approve and undo. Once it is answered, a separate weekend version appears if at least two recorded weekend days run at different hours. Activities with too few entries keep their place between the others and are marked so. Supplement times never move.

Suggestions are calculated on the device by fixed rules in `src/insights.ts`; no AI and no network are involved. They can change only four things: a routine’s time (weekday or weekend), a routine’s weekdays, which session falls on which training day, and your profile weight. Supplements, treatments, nutrition targets, goals and products cannot be changed this way. A day without entries is reported as a gap and never counted as a missed activity. Tapping a timeline circle on the current day also stores the time of the tap, which is used only to suggest more realistic times and to draft sleep for your review. Sleep and Wind down times before noon count as the evening before, so a 6:30 AM bedtime stays on the right day; other activities switch at 5 AM.

## Backup, restore and migration

Use **More → Settings → Export JSON**. The native app opens the iOS share sheet. The browser downloads a JSON file. Backups include photos and health notes in plaintext. Save them in a private location.

Use **Restore JSON**, select an ASCEND backup, review the replacement prompt and confirm. The app validates the file before replacing current data in an IndexedDB transaction. The workspace being replaced is kept on the device, and **Undo last restore** switches back to it. Only the most recent one is kept, so export first if you need a permanent copy.

Version 1 used a single inline HTML application, a `transformOS` localStorage record and date-prefixed keys. Its day selection used UTC, its supplement checklist lacked an approval gate, and several care-product states were fixed in the UI. Version 2 rebuilds the interface and scheduling engine while retaining the named exercise templates, icons, monthly review workflow, JSON import and server-side AI integration.

On first launch on the same origin and in the same browser storage context, ASCEND reads `transformOS`. Migration maps daily completions, individual skincare steps, nutrition and water totals, sleep records, workout sets, weight and waist measurements, notes, monthly reviews and identifiable sunscreen orders. Recorded historical dates are preserved as written. The original localStorage entry remains intact. A complete copy of the old object is included in the new backup and available under **Previous ASCEND records**. Ambiguous legacy entries, photo references and other unmapped fields remain in that archive. Historical supplement checkmarks never activate a new regimen.

Safari, Home Screen installs and native apps can have separate storage. To move between them, export from the old installation and restore in the new one. Deleting the app or clearing site data can remove the local database.

## Architecture and files

| Files | Responsibility |
| --- | --- |
| `index.html`, `src/main.tsx`, `src/style.css`, `src/ui.tsx` | React shell, responsive navigation, dashboard, accessible dialogs, task actions and always-dark appearance |
| `src/Select.tsx` | The one dropdown used everywhere, built on Radix Select and sized to the space on screen |
| `src/model.ts`, `src/catalog.ts`, `src/training.ts` | Zod schemas, IndexedDB transactions, migration, recurrence, frozen daily schedules, products, food and original exercise templates |
| `src/organize.tsx` | Recurring routines, care guide, supplement review, calendar, inventory, backup and settings |
| `src/tracking.tsx` | Nutrition, training, recovery, check-ins, comparison and analytics |
| `src/insights.ts`, `src/plan.tsx` | On-device history analysis, suggested plan changes, approval, plan history and undo |
| `src/PrivatePhoto.tsx` | Loads a stored photo when it is about to be seen |
| `src/Trends.tsx` | Trend charts, drawn without a chart library |
| `src/amounts.ts`, `src/AmountReview.tsx` | On-device reading of typed amounts and their review list |
| `src/photo.ts` | Reduces camera photos and drops their location data before saving |
| `src/coach.tsx`, `netlify/functions/ascend-ai.mjs` | Local answers, voice input, opt-in online questions and structured proposals with explicit approval |
| `src/device.ts`, `capacitor.config.json`, `ios/` | Native notification scheduling, backup sharing and Xcode project |
| `manifest.webmanifest`, `sw.js`, `scripts/offline.mjs`, `icons/` | PWA metadata, generated versioned offline cache, original app icons and locally bundled hero image |
| `package*.json`, `tsconfig.json`, `netlify.toml` | Dependencies, type checking, build and hosting configuration |
| `playwright.config.ts`, `tests/`, `scripts/server.test.mjs` | Browser, migration, mobile layout, privacy and server-contract tests |

IndexedDB holds one validated versioned workspace. Writes use atomic read-modify-write transactions and other open tabs receive update messages. Photos stay in that workspace. There is no cloud tracker or synchronization service.

## Hosting and optional online coach

Deploy the repository to the existing Netlify site to retain its web origin. The included configuration builds with `npm run build`, publishes `dist/` and deploys `netlify/functions/`. A static host can serve the offline app without online AI. Uploading only `dist/` to a static host does not deploy the server function.

| Variable | Location and purpose |
| --- | --- |
| `GROQ_API_KEY` | Server-side only (Netlify function environment). Preferred provider; default model `openai/gpt-oss-120b` (override with `GROQ_MODEL`). Never a Vite variable and never in the iOS bundle. |
| `OPENAI_API_KEY` | Server-side only. Used when no Groq key is set, when `ASCEND_PROVIDER=openai`, or automatically as a fallback when Groq is rate-limited or unavailable. On Netlify it does not need to be set: Netlify AI Gateway injects `OPENAI_API_KEY` and `OPENAI_BASE_URL`, and the function uses them. Set `ASCEND_PROVIDER=groq` to disable the fallback. Requests send `store: false`. Default model `gpt-4o-mini` (`OPENAI_MODEL`). |
| `ASCEND_ACCESS_CODE` | Server-side only, required on a deployed site. A private code of at least 16 characters. Without it the online coach stays off. Enter the same code once per device in AI Coach. It is not needed for `npm run dev` or `npm run preview` on this computer. |
| `VITE_AI_ORIGIN` | Optional public HTTPS origin of your Netlify site for a native build with online AI. Set before `npm run ios:sync`. The hosted web app uses its own origin. |

Generate an access code with:

```sh
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```

Set it as `ASCEND_ACCESS_CODE` in the Netlify site’s environment variables and redeploy. The app asks for it the first time the online coach refuses a request, keeps it on that device only, and leaves it out of backups.

### Deploying from a private repository

On some Netlify plans, a private repository only builds when Netlify recognises the author of the newest commit. If a deploy says “Unrecognized Git contributor”, push to `ascend-app` and merge it into `main` on GitHub while signed in as the site owner. Free sites may also show a “Powered by Netlify” badge; the app keeps its bottom buttons above it.

The user explicitly enables online AI. Questions send the typed question and a limited daily summary. Parsing first reads amounts of food, water, sleep and weight on the device, then sends the remaining text, date and allowed activity IDs and names. The server requests `store: false`, has a per-IP rate-limit configuration, and never receives local photos through the coach interface. The provider’s own data handling terms still apply. Device or browser speech recognition can use its own speech service. On devices without web speech recognition, use iOS keyboard dictation.

## Verification and limits

```sh
npm run build
npx playwright install chromium webkit
npm test
```

The tests cover all ten destinations under a light system preference at 320, 390 and 430 CSS pixels, profile editing, overflow checks, legacy import, restarts, calendar recurrence, active-ingredient spacing, inventory changes, supplement review, food and fitness logs, photo comparison, backup and invalid restore, offline reload and explicit coach approval. Thirteen server tests exercise the provider contract, retries, error classes, the reply guard (invented, uncertain and mis-dated drafts are dropped) and the supplement safety note. Fourteen more in `scripts/insights.test.mjs` cover the suggestion rules, late nights, sleep drafts and exercise names, and eight in `scripts/amounts.test.mjs` cover typed amounts. `scripts/live-coach.mjs <origin>` additionally checks a real provider with synthetic data only: English, Hinglish, a hedged statement and a Hindi nutrition question. Browser tests use isolated profiles without personal records.

Web reminders require the app to be running. Native iOS schedules up to 60 upcoming pending alerts within 14 days and refreshes the queue when the app runs. Device settings control presentation. Testing on Windows covers the web runtime and synchronization of the iOS project. Signing, native notification delivery, share-sheet behavior, keyboard dictation and device installation require validation on an iPhone or Mac. Live provider responses require a configured deployment.

The mountain image is bundled locally from [Unsplash](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b). Typefaces are bundled through Fontsource. Care guidance includes links to the American Academy of Dermatology and NIH Office of Dietary Supplements.


### Verified results, 28 December 2026

On Windows: the production build succeeded, 43 of 43 unit and server-contract tests passed, and 81 of 82 browser cases passed across Chromium and iPhone-sized WebKit. The remaining case is the landscape check, which is skipped in Chromium by design and passes in WebKit. `scripts/live-coach.mjs` also passed against the real Groq provider through the local preview server, using synthetic records only. The deployed Netlify function was not tested. The full audit is in [docs/AUDIT_2026-12-28.md](docs/AUDIT_2026-12-28.md).

### ASCEND 2.1 data safety

Before any migration, the original workspace is copied to a snapshot (`pre-2.1`, `pre-2.1-final`) that is never overwritten; snapshots and the pre-restore copy are available in Settings. The upgrade keeps products you edited, never replaces a URL you verified yourself, adds no duplicate products, supplements or routines, and never approves a supplement. Online AI replies are re-validated on the device, shown as drafts, and saved only after you approve them. A disclosure under each coach reply lists exactly what was sent to the provider.

Photos are stored as separate records next to the main workspace, so logging stays quick as photos add up. Photos saved by earlier versions move the first time the app opens, in a single all-or-nothing step. No extra snapshot is kept for this step, because it changes no image or field and a copy would double the space photos use. JSON exports still contain them.

### Still requires a real device or deployment

These cannot be proven on Windows and are not claimed as verified:

- Installation on a physical iPhone (signing team, bundle identifier, Xcode build) and Home Screen install from the deployed HTTPS site.
- Native notification permission prompt, delivery, and rescheduling after the app reopens.
- Share-sheet backup export and restore from Files on iOS.
- Keyboard dictation and Web Speech input on iOS.
- Real safe-area appearance on notch and Dynamic Island devices (WebKit emulation passes).
- Deploying the server function with a provider key in the Netlify environment, then running `node scripts/live-coach.mjs https://<your-site>` with `ASCEND_ACCESS_CODE` set in the terminal.
- Medical review of B12, D3 and magnesium: they stay pending until you enter test results or confirm clinician guidance. Purchase URLs and prices are shown only when verified; check each before buying.