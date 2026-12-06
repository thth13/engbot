# MVP architecture

## Scope and sequence

1. Foundation: Next.js App Router, strict TypeScript, MongoDB driver, validated environment boundaries.
2. Identity: Telegram Mini App HMAC verification, short-lived initData, signed seven-day cookie, automatic defaults without a profile gate.
3. Core loop: introductory conversation → personal lesson plan → teacher-led lesson → assigned web exercise → server grading → feedback for future teaching. The mistake/word review bank also retains spaced repetition.
4. Vocabulary: save real conversation suggestions and review with the same scheduler.
5. Companion UI: dashboard, mistakes, vocabulary, practice, progress, profile; bot commands and text conversation.

Optional voice replies and transcription, saved lessons and opt-in text reminders are implemented. Measured speaking time and weekly reports are not implemented. The introductory conversation estimates a starting writing level; it does not certify CEFR or assess listening/pronunciation.

## Stack

Next.js 16 + React 19 + TypeScript, Tailwind 4 with CSS design tokens. Vercel runs `apps/web`; Railway runs the independent long-polling bot in `apps/bot`. Both import domain services from the npm workspace `packages/core`. MongoDB native driver; no Prisma. The bot runs TypeScript with tsx, without a separate compilation step. Transactions require Atlas or a replica set. npm is the package manager.

## Collections

- users: Telegram ID as string primary key; first name; settings including timezone; XP, streak, longest streak, last active local day.
- messages: user ID, current text, validated AI analysis, timestamp. Deterministic user/request key prevents duplicate learning writes. Recent exchanges and delivered bot conversation starters inform AI (up to 16 chronological entries); the learner web snapshot projects only vocabulary suggestions from the last 30 messages, deduplicated by the saved-word identity. Full exchanges remain server-side for teaching and administration.
- mistakes: deterministic user/category/wrong/correct key, most recent source sentence and explanation, occurrence count, shared review state. Raw occurrence history is retained in message analyses.
- words: deterministic user/normalized-word key, translation, definition, contextual example and shared review state.
- exercises: generated content including private answer and explanation, source reference, optional single immutable result and attempt timestamp. Answers are never sent before grading.
- activity: deterministic user/local-date key, XP and counters. Derived skills group mistakes by grammar category. No unnecessary separate skill or XP tables.
- limits: per-user UTC date bucket, max 100 AI operations per day. Counts include failed provider requests. Deployments should additionally cap request sizes and traffic at the ingress.
- conversationStarters: deterministic request/day key, user ID, generated question, creation and delivery timestamps; no learner XP or message counters.
- telegramUpdates: update ID, processing state, cached text/inline-button payload and onboarding completion checkpoint. See operational limitations below.

Recommended indexes are provided by `scripts/mongo-indexes.mjs`. Primary keys provide uniqueness from the outset. Learner clients receive only their own data; learning selectors include the session user ID or a user-scoped deterministic key. The public read-only cross-user endpoint is described below.

## Routes

UI: `/`, `/mistakes`, `/vocabulary`, `/practice`, `/progress`, `/profile`.
API: GET `/api/config`, `/api/me`; POST `/api/auth/telegram`, `/api/profile`, `/api/vocabulary`, `/api/practice`, `/api/practice/answer`.
Bot (Railway): outgoing Telegram `getUpdates` requests; GET `/health` for internal Railway readiness (polling state and MongoDB ping). No incoming Telegram routes.

Legacy `/chat` redirects to the Telegram bot. POST `/api/chat` and `/api/translation` are retired; the bot owns conversation and message translation.

The web route dispatcher is intentionally thin. Web-only session authentication is in `apps/web/src/lib/auth.ts`. Framework-independent user creation and limits are in `packages/core/src/users.ts`; validated types in schema.ts, persistence in db.ts, scheduling and transactions in learning.ts, provider in ai.ts. Telegram adapter and HTTP transport are in `apps/bot/src`. Shared core has no Next.js or server-only imports. Only the schema and pricing subpaths are intended for browser imports; AI, database and learning modules are server code. The Next.js config transpiles the core workspace and traces files from the monorepo root.

## Authentication and boundaries

Only server-verified Telegram initData can create a session. HMAC is checked in constant time, signed data age at most one hour, future skew at most 30 seconds. Cookie is httpOnly, SameSite Lax, Secure in production. Web mutations require configured application Origin. The bot authenticates outgoing Telegram requests using its server-side bot token. It exposes no inbound Telegram endpoint. AI provider credentials stay server-side. AI text is untrusted, schema validated and rendered as plain React text.

## Learning behavior

- Lesson feedback, message analysis and a new web assignment share one provider call. During assessment that call instead adapts the next question or proposes the curriculum. The server owns advancement and appends the next question or summary.
- Mistakes are saved for review. Telegram lesson messages show teaching feedback once; the web app shows mistake review cards.
- Review stages 0 → 1 → 2 → 3 → 4 → 5 correspond to 0, 1, 3, 7, 14, 30 days; correct answer advances a stage, incorrect answer resets to same-day review. Stage × 20 gives mastery.
- Repeated mistake resets mastery and due date. Occurrence count increments once per distinct correction per message.
- A submitted lesson answer earns 10 XP; help and introductions earn none. Separate bank exercises earn 20 correct / 5 incorrect. Duplicate requests do not re-award XP.
- Activity and streak use profile timezone. Missing more than one local calendar day displays current streak as zero; next activity establishes a new series.
- New lesson accuracy tracks correct task answers; legacy messages use absence of detected mistakes. Dashboard totals are not a calibrated grammar score.
- Daily minutes are a user preference; no fabricated minutes or voice statistics.

## Provider

`translations.ts` resolves immutable, user-owned `translationSources` records referenced by Telegram buttons; arbitrary text is not accepted for translation. `messageTranslations` caches generated text by user + language + exact content, with a two-minute ownership lease for concurrent requests and crash recovery. These private collections rely on the default unique `_id` indexes and are not exposed by public administration. Translation has its own provider prompt, no lesson mutation or wallet operation. Cached results bypass the daily AI limit; fresh generation uses it. Telegram's saved locale is only a language fallback, never a timezone signal.

`AIProvider` owns analyzeMessage, createLesson, generateExercise, gradeAnswer. OpenAI Responses API is the adapter, selected by an explicit server-side export. JSON schema constrains response format; Zod validates again before writes. API key and model are environment configuration. A different provider implements the same interface. No mock responses in production.

## Operational limitations

The bot deletes the old webhook without dropping pending updates and uses long polling (30-second Telegram wait, 45-second fetch deadline). Updates are processed sequentially; offset advances only after successful processing or explicitly skipping an unsupported payload. A failed update is retried before later messages. Offset is in memory: after restart Telegram can redeliver unconfirmed messages; MongoDB delivery state handles already-sent updates. Transient failures retry with a delay; 429 respects retry_after, 409 reports conflicting pollers, invalid tokens stop the process. Run one process per token, without platform sleeping. SIGTERM aborts the pending poll and waits for current message processing before closing MongoDB, with a 75-second deadline subject to host termination grace. HTTP remains only for healthchecks. The web API retains maxDuration=60 on Vercel. Durable queues/outbox and Telegram sendMessage reconciliation are future production hardening: Telegram has no sendMessage idempotency key, so a crash after delivery but before marking sent can cause a duplicate outbound reply. Learning writes remain idempotent. A processing lease allows interrupted requests to be retried; provider work may be repeated after lease expiration. MongoDB transactions prevent partially persisted learning updates. No automated retention or deletion policy is invented.

## Sources checked during implementation

- https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
- https://nextjs.org/docs/app/api-reference/functions/cookies
- https://www.mongodb.com/docs/drivers/node/v6.x/crud/transactions/
- https://developers.openai.com/api/docs/guides/structured-outputs

## Telegram lessons and reminders

`apps/bot/src/keyboard.ts` owns the persistent Balance / Settings reply keyboard and exact-label command routing. The shared text-delivery helper attaches the keyboard to an ordinary reply, with no additional service text. For the first reply with inline controls, it splits existing text at a question or paragraph boundary: reply keyboard on the first part, inline actions on the last. The introduction keeps its explanation and native-language question together. Translation still resolves the complete original. If an inline reply has no natural split, keyboard installation waits for the next suitable text response. The successful installation version is stored in `users.bot.navigationKeyboardVersion`; subsequent updates and restarts reuse it. Existing `nav:*` callbacks remain compatible. Native keyboard contract: [Telegram ReplyKeyboardMarkup](https://core.telegram.org/bots/api#replykeyboardmarkup).

`users.ts` initializes new accounts with Hindi explanation/translation settings in `$setOnInsert`, independently of Telegram locale. Both bot and web registration use this path. Existing preferences are preserved; legacy incomplete drafts retain their previous locale/default migration behavior. Auto translation still uses the stored Telegram locale. `telegram.ts` routes /start and retired onboarding buttons to a saved lesson. Direct optional settings replace the questionnaire. Starter IDs use telegram:lesson: to separate pending old welcomes.

`learning.ts` owns lessonStarter, grading and persistence. `curriculum.ts` supplies the explanation-language prompt and a six-question diagnostic with three fixed multiple-choice tasks and three adaptive open prompts. `awaitingNativeLanguage` persists the free setup stage; known names/scripts resolve locally and other explicit language statements use the provider classifier. The choice and next question commit together without XP or assessment evidence. The former Alex greeting is retired. Telegram buttons carry the saved lesson ID and revision. The server resolves each choice against that lesson and excludes choices from writing-level evidence. Introductions already past language setup continue from their saved questions. Meaningful answers and skips advance; help keeps the same question and marks the eventual answer assisted. The final response creates a validated four-to-eight-topic `users.learningPath` with objectives, reasons and supported strengths. The level remains unknown without enough independent, unassisted answers. `users.lesson` stores the current conversation and private rubrics/assessment evidence. Existing users without a path enter this introduction lazily, preserving manual settings.

Regular lessons follow the first unfinished curriculum item. AI generates an explanation, example and three natural conversational checks. A first incorrect answer gets a retry; a second incorrect answer or skip shows a worked example and advances. Help does not advance. Each substantive check assigns at most one separate web exercise, identified deterministically by lesson and step. Types include gap, choice, correction, translation and free response. Assignments have `sourceType: lesson`, `billingVersion: 2` and private solutions; opening is free, checking uses the existing exercise price. Lesson completion means the conversation was discussed, not that homework was completed or the skill mastered. Completed web results inform the current conversation and subsequent lesson generation.

A revision compare-and-set prevents concurrent replies advancing the same step twice. Lesson/path state, assignments, messages, mistakes, rewards, product events and wallet settlement commit together; conflicts release reservations. `/start`, `/plan` and resuming an unfinished lesson are free. Public snapshots omit private lesson plans, rubrics and assessment evidence; assigned practice lists expose only IDs, topics, types and dates. Opening an owned assignment exposes its prompt/options and only reveals the canonical answer after grading. Practice shows the pending count and oldest 30 assignments, refreshed after grading, plus the paginated curriculum. The source/type/attempt-time index is declared in `scripts/mongo-indexes.mjs` but was not applied to a live database.

`conversations.ts` sends opt-in static reminders during the selected local hour, at least one hour after interaction, with at most one reserved attempt per date. New users have UTC and reminders off. Reminders never reset lessons, generate AI/voice or spend credits. Ambiguous delivery failures skip that date; rate limits allow retry; blocked bots are disabled.

## Web administration

`/uzerz` and POST `/api/uzerz` provide a public read-only cross-user view, per the explicit product decision. Neither requires a Telegram session or an ID allowlist. The page renders outside CoachApp so anonymous browser visitors can open it directly. The endpoint uses the existing Origin check and returns private/no-store responses. Learner endpoints retain their existing session checks. All projected user data, messages and payment records on this page are publicly accessible.

Tables cover users, messages, mistakes, vocabulary, exercises, daily activity, payments and bot conversation starters. Explicit per-table projections prevent raw delivery payloads and private exercise solutions from being returned. Other collections expose estimated counts only. Search text is escaped before regex matching, limited to 150 characters and sent in a POST body; collection names, searchable fields, projections and sort fields come from server-maintained metadata. Pagination is bounded to 10/25/50 rows, empty pages clamp to the current last page, and database operations have ten-second deadlines.

## Automatic settings (October 2026)

New and unfinished profiles receive a Telegram-derived explanation language (or Auto), unknown level, empty interests, a neutral goal, legacy daily goal of ten minutes, text replies and UTC. Auto infers explanation language from learner questions, with simple English until evidence appears. Explicit language, level and interests take priority. No profile form is required. profileAutoInitialized excludes these accounts from historical onboarding completion counts.

learnerProfile stores provisional writing level and explicitly expressed non-sensitive interests separately from settings. Level persistence requires three substantive messages and eighty words plus model evidence; copied exercises, gaps and choices cannot establish a level. Daily goal is a compatibility field, not an entry requirement.

## Credits billing

See [POINTS.md](POINTS.md) for the current billing contract, replacing all previous trial/day-based purchase rules. `pricing.ts` is browser-safe; wallet services, usage logging, and database access remain server-only. `users.balanceUnits` stores integer units (60,000 per credit). `walletOperations` uses deterministic user/request keys, a five-minute ownership lease, reserved/settled/released states and signed deltas. MongoDB transactions jointly debit/refund balances, persist learning results and settle operations. Authentication and UI snapshots lazily grant the one-time welcome balance; no bulk migration is needed.

`payments` preserves historical time-based records and adds credits, original invoice payload, and refund timestamp for new records. `aiUsage` records provider token counts and duration-based estimates, including unsuccessful validated generations where usage is returned. Prices are explicitly estimates and must be reconciled with provider invoices; unknown model prices are omitted. AsyncLocalStorage associates calls with their user and operation without passing credentials into logs. These collections are not exposed as public administration tables.

Practice has an outer client-request receipt and an inner source/review-cycle charge to prevent both lost-response retries and concurrent-tab double purchases. Grading is prepaid by the exercise and preserves the first committed answer. Text results remain available in Mini App history even if Telegram delivery fails. Audio temporarily persists generated bytes until a Telegram file ID is available, enabling delivery retries without regeneration; the final file ID and duration support free replay. Telegram still has no delivery idempotency key, so ambiguous network failures can duplicate a delivered message, but not a wallet debit.
