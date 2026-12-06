# Verification evidence

## Price disclosures at decision points (2026-10-25)

- Removed repeated prices and free/included labels from lesson introductions, plans, exercise assignments, reminders, saved-setting confirmations, payment follow-up guidance and routine navigation. Show text now uses the plain action label.
- Retained prices in Balance/Wallet, top-ups, reply-format selection, insufficient-credit messages and web buttons that initiate a charge. Free, prepaid and legacy-access actions omit the price suffix. Existing rates, access rules and billing logic are unchanged.
- A narrow delivery filter removes known retired price boilerplate from saved translatable lesson replies before their translation source or new voice transcript is registered. Existing messages and stored translation sources are not rewritten; service, balance and payment messages are unaffected.
- Prettier applied; ESLint on changed TypeScript/TSX and the setup script passed. Strict premium static audit reported zero findings; `git diff --check` passed. No project startup, tests, build, `tsc`, browser, live Telegram/database operations or command setup were run.
- Manual verification remains: new and resumed introductions/lessons, `/plan`, assignments, reminders, Show text, settings and saved confirmations; paid web actions versus prepaid/legacy checks; Balance/Wallet, top-ups and insufficient-credit messages retain relevant amounts. Confirm billing remains unchanged. Updated command descriptions take effect through the normal Telegram setup process.

## Introductory question progress (2026-10-25)

- Added a server-rendered progress heading to introductory question replies: current question out of six and how many follow it. The sixth is explicitly final; completion confirms all six are finished and the personal plan is ready. Native-language setup remains outside this count.
- Progress uses the persisted lesson step, so help stays at the same number and answers/skips advance according to existing rules. Saved replies include the heading. Resuming an older assessment adds the current heading without changing lesson state or duplicating it in new replies. Ordinary lessons are unaffected.
- Removed the early Telegram reply truncation; the existing bounded text sender delivers long feedback, progress and the next question in full.
- Prettier applied. Changed TypeScript passed ESLint; strict premium static audit reported zero findings; `git diff --check` passed. No project startup, tests, build, `tsc`, browser or live Telegram/database operations were run.
- Manual verification remains: native language → question 1/6; questions 2–6, singular remaining count and final-question message; help and skip; repeated `/start` and restart, including older assessments; completion and plan; translation, voice/text fallback and long replies.

## Hindi default for new accounts (2026-10-25)

- Shared bot/web account creation now sets Hindi for explanations and translations in `$setOnInsert`, independently of Telegram locale. Existing settings, legacy profile initialization, Auto translation fallback and manual language changes retain their behavior. The introductory native-language question remains available to update the initial preference.
- Prettier applied; ESLint on `users.ts` and `git diff --check` passed. No project startup, tests, build, `tsc` or live database operations were run. Manual verification remains: new accounts with different/missing Telegram locales start with Hindi; returning accounts preserve their language; settings changes persist after another login.

## Navigation without a service message (2026-10-25)

- Removed the separate keyboard-instruction message and its delivery calls. The shared text sender now attaches Balance / Settings to an ordinary reply and records installation after successful delivery.
- When first delivery needs both keyboard types, existing text is split at a question or paragraph boundary. The introductory explanation and native-language question remain together; existing answer guidance follows with Show translation. Translation still uses the complete original. Short indivisible inline replies defer keyboard installation to the next suitable text reply. Already installed keyboards remain in place.
- Text fallback, voice feedback and transcripts use the same delivery helper. Existing contextual inline buttons and reply-to metadata are retained. No live messages were edited or deleted.
- Prettier applied; changed TypeScript passed ESLint, strict premium static audit reported zero findings, and `git diff --check` passed. No project, tests, build or `tsc` were run.
- Manual verification remains: first `/start` has no keyboard service text; the original question, guidance and translation remain available; Balance / Settings work below the input; existing users, long replies, voice fallback and transcripts retain their controls. The service-message installation described in the older entry below is superseded.

## Persistent Telegram navigation keyboard (2026-10-23)

- Moved Balance / Settings from the inline row beneath replies to a native persistent reply keyboard below the input field. Removed the navigation row from text/voice delivery and transcripts while preserving translation, transcript, practice and contextual settings buttons.
- `apps/bot/src/keyboard.ts` owns the keyboard and exact-label command mapping. Button text routes to existing free service handlers before language setup or lesson grading; legacy `nav:*` callbacks remain supported.
- A short, silent service message installs the keyboard after the first reply, keeping the native-language introduction first and preserving its inline translation action. Successful installation is stored in `users.bot.navigationKeyboardVersion` so later updates and restarts do not repeat the service message. As with other Telegram delivery, an ambiguous network failure between sending and recording success can repeat a delivered message.
- Prettier applied; ESLint on changed TypeScript passed. Strict premium static audit passed with zero findings, and `git diff --check` passed. No project startup, tests, build, `tsc`, browser or live Telegram/database operations were run.
- Manual checks remaining: new and existing users send `/start`; Balance / Settings appear below the input; button presses during language setup and assessment do not change lesson progress or charge credits; voice, translation and practice actions retain their inline controls; keyboard persists after later replies and restart. Historical inline-row checks below are superseded.

## Telegram-only conversation (2026-10-22)

- Removed the learner web chat, composer, chat-specific styles and navigation entry. Home, Profile, Practice and empty learning views link to the configured Telegram bot; legacy `/chat` redirects there. Progress now appears in the five-item mobile navigation.
- Retired web chat and message-translation API handlers and web-only translation types/helpers. Telegram teaching and translation remain available. The learner snapshot returns word suggestions and lesson progress instead of conversation history and the current reply.
- Moved word saving into Vocabulary using the existing cards, Button, Pagination and inline status. Suggestions are deduplicated from the latest 30 messages; saved state checks all stored words. The existing server-owned message lookup and idempotent word upsert remain in use.
- Prettier applied. ESLint on changed TS/TSX passed; strict premium static audit passed with zero findings. `git diff --check` passed. No project startup, tests, build, `tsc`, browser or live service operations were run.
- Manual verification remains: bot links and legacy redirect in a browser and Telegram Mini App; five-item mobile navigation; suggestion pagination/save/retry and duplicate saves; assigned exercise submission and return to Telegram; existing bot translation. Earlier web-chat verification scenarios below are historical and superseded by this removal.

## Native-language entry and bot navigation (2026-10-22)

- Removed the separate Alex welcome. Entry now explains the six-question introductory conversation and asks the native language. The free language step persists with lesson revision checks, updates explanation/translation settings, and grants no XP or diagnostic progress. Explicit language choices through Telegram settings also complete this step.
- Common names/scripts resolve locally; other statements use a constrained language classifier. Ambiguous answers stay at the prompt. The greeting `Hi` is not treated as the Hindi locale code. Pending legacy welcomes recover to the saved current step without replaying the retired introduction.
- Renamed translation actions to Show translation and added a bottom Balance / Settings inline row to bot messages, voice replies and transcripts. Navigation calls existing service handlers and keeps original buttons usable.
- Prettier applied; ESLint on changed TS/TSX passed. Strict premium static audit passed with zero findings. `git diff --check` passed. No project startup, tests, build, `tsc`, browser or live Telegram/database operations were run.
- Manual checks remaining: new `/start` → language → question 1/6; unclear language and retry; language choice from Settings; zero charge/XP for setup; state after restart and concurrent answers; translation label; Balance / Settings on text, voice, translated replies and menus; migration of an unfinished old welcome without resetting progressed lessons.

## Message translation (2026-10-22)

- Added free translation buttons to new Telegram greetings, lesson replies/questions, plans, voice replies and saved voice transcripts. Translations reply to the source message and leave its keyboard intact. Long translated text is delivered in bounded chunks without cutting off the end.
- Added a shared Chat translation disclosure with loading/error/retry, hide/show, cancellation and keys that reset on source text or language changes. Server reads enforce ownership and reject stale displayed text; clients cannot submit arbitrary translation content.
- Private source records and translation cache use existing MongoDB `_id` uniqueness. A two-minute ownership lease deduplicates concurrent generation; source/language changes have distinct keys. Cached reads skip AI and its quota; fresh generation uses the existing daily cap. No wallet, lesson, XP or mistake mutation is performed by translation.
- Prettier applied. ESLint on changed TS/TSX: passed, no findings. Strict premium static audit: zero findings (`docs/premium-audit.json`). `git diff --check`: passed. No tests, project startup, build, `tsc`, browser run or live Telegram/database mutation was performed.

Manual verification remaining with the user:

1. `/start`: greeting and question remain separate; each has Translate. Translate both, then answer: the lesson still advances exactly once, and translation costs no credits/XP.
2. Repeat Translate at zero balance and after restart; the saved result is reused. Change Explanation language, then translate the same message: the new language is used. Auto uses Telegram locale; missing locale gives a settings instruction.
3. Translate an ordinary answer, `/plan`, a voice reply and its Show text transcript. Exercise navigation and original translation buttons remain available.
4. In web Chat, translate an old answer/current lesson/plan, hide and reopen, navigate while pending and change language. No late result appears under the wrong message; typed answers remain intact on failures.
5. Try another user's message/source ID and a mismatched original: no translation or private content is returned. Concurrent requests generate one result; a failed generation can be retried. After a killed worker, retry after the two-minute lease.
6. Check long translations, Cyrillic, Hindi and right-to-left text, narrow screen and keyboard navigation. Telegram may repeat already-delivered chunks after an ambiguous delivery failure; cached translation generation remains independent of delivery retries.

## Separate welcome and introductory lesson (2026-10-22)

- Restored the original greeting verbatim and separated it from the introductory lesson in Telegram. The existing `introText` / `introSent` delivery path sends the greeting first and the introduction/question second, including entry through an ordinary message and previously saved combined introductions.
- Narrowed legacy onboarding-payload detection so retries of the new welcome are not mistaken for old onboarding. Later questions still advance one at a time after learner replies.
- Runtime delivery remains for manual verification; no project, tests, build or `tsc` run.

## Introductory assessment, curriculum and assigned web practice (2026-10-22)

- Restored Alex’s greeting; added six adaptive diagnostic questions, persisted answers/help markers, and a validated personal curriculum with objectives and reasons.
- Regular lessons follow the curriculum and assign separate web exercises. Practice shows the plan, pending tasks and saved results; checked exercise outcomes inform further teaching.
- Reviewed state transitions, user-scoped assignment reads, private-answer redaction, atomic plan/assignment writes and request/step deduplication in source. Billing is explicit: assignments open free, check once for the existing exercise price; old review tasks keep prepaid checks.
- Prettier applied to changed files. ESLint on all changed TS/TSX and setup scripts: passed, no findings. Strict premium UI static audit: passed, zero findings (`docs/premium-audit.json`). `git diff --check`: passed.
- No project startup, tests, build, `tsc`, browser execution, live database changes or Telegram setup commands were run. Runtime and AI behavior remain unverified; manual scenarios are in [RETENTION.md](RETENTION.md).

## Lessons without required onboarding (2026-10-22)

- Removed the mandatory bot/web questionnaire, added safe lazy defaults and direct optional Telegram settings, and preserved explicit preferences.
- Added an authored first lesson and generated follow-up plans, three exercises with persisted progress, a revision check for concurrent answers, deduplicated learning events, and private-answer redaction from `/api/me`.
- Reviewed first entry, old-draft recovery, replayed update IDs, paid-operation settlement, text/voice defaults, and shared bot/web state in source. Manual scenarios and retention measurement notes: [RETENTION.md](RETENTION.md).
- `npm exec --no -- prettier --write` applied to changed files.
- `npm exec --no -- eslint` on changed TypeScript, TSX and setup script: passed, no findings.
- Premium UI static audit in strict mode: passed, zero findings. Artifact: `docs/premium-audit.json`.
- `git diff --check`: passed.
- No project startup, tests, build, `tsc`, browser execution, database migration or Telegram mutation was performed, per the user's instruction. Runtime and integration verification remain with the user.

## Long polling migration (2026-09-25)

- Replaced the bot webhook endpoint with outgoing getUpdates polling and startup deleteWebhook without dropping pending updates.
- Offset advances only after processing; retries and shutdown preserve pending work. HTTP remains only for /health.
- Removed webhook URL and secret from env files without changing other values. Setup script now configures only the menu and commands.
- No bot startup, build, tsc, live message processing or Telegram mutation performed during implementation. Older webhook checks below are historical.

## Bot Node types and environment loading (2026-09-25)

- Explicit `types: ["node"]` in the shared TypeScript config used by bot and core; both workspaces now declare their Node types and TypeScript development dependencies.
- Bot start/dev preload optional workspace and root `.env.local`/`.env` files, preserving existing process variables. No secrets were edited.
- Root web development and maintenance scripts also accept `.env` in addition to `.env.local`.
- npm lockfile updated without lifecycle scripts. Build, bot startup and tsc not run; editor diagnostics need rechecking after the TypeScript server reloads.

## Railway without Dockerfile (2026-09-24)

- Removed `apps/bot/Dockerfile` and `.dockerignore`.
- Switched `railway.json` to Railpack with `buildCommand: "true"` to skip the root web build, and `startCommand: "npm run start:bot"`.
- Updated deployment instructions; reviewed configuration and script paths statically.
- No build, application startup, tsc or live deployment performed for this change.
- The Docker-specific dependency-plan check below describes the previous configuration, not the current Railpack install.

## Workspace split (2026-09-24)

- Split into `@engbot/web`, `@engbot/bot`, and `@engbot/core`; updated root npm lockfile with installation lifecycle scripts disabled.
- `npm ls --workspaces --depth=0`: passed; all three workspaces resolve their dependencies.
- `npm run lint`: passed, no errors or warnings after the split.
- Prettier applied to changed source, configuration and documentation.
- Simulated the Docker manifest layout in a temporary directory and ran `npm ci --dry-run --offline --ignore-scripts --omit=dev --workspace @engbot/bot --workspace @engbot/core --include-workspace-root=false`: passed. The install plan excludes Next.js and React. This was a dependency-plan check, not a Docker build.
- Static import review: bot and shared core do not import Next.js or `server-only`; the browser imports only the shared schema module.
- Existing `.env.local` values preserved; appended an empty `TELEGRAM_WEBHOOK_URL` placeholder if missing.
- Build, Docker build, application startup, tsc, live database operations, Telegram registration and platform deployment: not run. Runtime verification remains with the user per their instruction. Deployment steps: [DEPLOYMENT.md](DEPLOYMENT.md).

## Earlier implementation evidence

- `npm install --ignore-scripts --no-audit --no-fund`: completed; package-lock.json created. Install scripts intentionally not executed.
- Prettier: applied to source, configuration and maintained documentation.
- `npm run lint`: passed, no errors or warnings.
- Premium static UI audit, strict mode: passed, zero findings. Artifact: `premium-audit.json`.
- Build, application startup and tsc: not run, explicitly requested by user.
- Browser, Telegram webhook, MongoDB transaction and live AI integration checks: not run. They require environment configuration and user runtime verification. See README checklist.

A clean static audit and lint do not establish typecheck, runtime correctness or accessibility conformance.
