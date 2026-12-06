# English Coach — design context

## North Star

An expressive pink learning notebook with a calm, adult workspace. The learner sees their own sentence become clearer, then knows what to practice next. The correction pair is the signature, not a mascot or invented performance score.

## Audience and register

Ukrainian-speaking adult students and professionals; Telegram on mobile and a desktop companion. Product UI is English, conversation and learning targets are English. New accounts default to Hindi for explanations and translations, independently of Telegram locale. Settings can change this preference; Auto still adapts explanations to learner messages and uses Telegram locale for translations. An explicitly saved language remains authoritative. No Japan market scope.

## Visual direction

Blush-white study space, near-black ink and desktop sidebar, pink primary actions and dashboard hero, restrained green corrections. The approved brand pair is pink #FF79AC (primary) and near-black #121118. Pink carries emphasis; dark text on pink preserves readability. A slightly rotated annotated sentence sheet is confined to the dashboard illustration. No stock imagery, fake charts, gradients, childish rewards, or fabricated user history.

## Tokens

Runtime owner: `src/app/globals.css` `:root`; this document describes that source, not generated artifacts.

- Background `--bg` #faf7f9; surface `--surface` #ffffff.
- Text and sidebar `--ink` #121118; secondary `--muted` #706773.
- Action `--primary` #ff79ac; hover `--primary-hover` #f4619a; tint `--primary-tint` #fff0f6.
- Text on pink `--on-primary` #121118; links and focus `--primary-text` / `--focus` #9d2859. Bright pink is a fill, not small text on white.
- Inverse text `--inverse` #fff8fb; secondary `--inverse-muted` #bcb2c0; divider `--inverse-line` #35303d; hover `--inverse-hover` #26212d.
- Input border `--field-line` #b6a6b0; keyboard focus uses the darker rose token on light surfaces and pink in the sidebar.
- Correction `--green` #25735b; mistake `--red` #a74758.
- Border `--line` #ece4e9; radius `--radius` 22px.
- Scrollbar tokens: `--scroll-thumb` #b9a6b2, `--scroll-track` #f2eaf0, `--scroll-hover` #947b8a, `--scroll-active` #745768.

## Typography

Body: Avenir Next → Segoe UI → Arial. Display: Trebuchet MS → Avenir Next. Editorial sample: Georgia. Local fonts avoid external font requests and late layout shifts. English examples preserve normal sentence case.

## Layout and spacing

Fixed 242px desktop sidebar; max 1400px workspace, 42px page inset. Below 760px: document scrolling, 18px inset, five-item bottom navigation with safe-area support. Profile remains accessible in the header; Home, Practice, My mistakes, Vocabulary and Progress appear in both navigation variants. Main cards use 22px radius and 20–25px inner spacing.

Public homepage: ordinary browser visits render an English landing immediately, including when a session cookie exists. Telegram launch data selects the existing Mini App; server verification still owns authentication. The landing uses the same runtime tokens and local typefaces, a 1120px maximum width, and a Telegram conversation inside a phone frame, clearly labeled as an example. The public brand is English Mova Bot, with a pink circular avatar containing a dark speech bubble and pink “e.”, recreated as an inline SVG from the supplied reference. The example shows an English conversation, corrections and a Ukrainian explanation; phone chrome and the composer are static illustrations. Below 760px, the offer, three benefits and Telegram CTA precede the phone and supporting detail, with natural document scrolling and safe-area insets. The CTA links directly to the configured bot with `start=web`; no invented claims about pricing, learner counts or results.

## Components and motion

The landing hero explicitly introduces the product as a Telegram bot in its eyebrow, headline and lead. A blue circular Telegram plane logo appears in the eyebrow; the “Open bot in Telegram” CTAs have no Telegram logo. This platform mark is scoped to the landing and does not change the pink product palette.

Primary buttons use pink with dark labels; the CTA within the pink hero uses near-black with light text. Active desktop and mobile navigation use pink fills. Chart bars and meters use the primary pink. Error and success colors retain their semantic meaning.

Shared Button, Empty and Meter in `src/components/ui.tsx`; shared heading, filter and pagination in coach-app. Busy buttons preserve width. Loading uses a status spinner, no skeleton. Motion is limited to hover and pending state; reduced motion disables animation.

## Content and data honesty

No sample stats in authenticated UI. Level is a provisional writing estimate from learner messages, shown as estimated; no certified CEFR or all-skills claim. Accuracy means messages without detected mistakes. Skill mastery means review stage, not language proficiency. Legacy goal minutes remain in stored profiles for compatibility but are no longer collected or displayed.

Conversation and message translation belong to Telegram. Its native Show translation button sends a separate reply beside the unchanged original; language follows the explanation preference, falling back to Telegram locale for Auto. The web app has no learner chat, message history or composer. Lesson links open the configured Telegram bot; legacy `/chat` redirects there. Vocabulary owns saving deduplicated suggestions from recent Telegram lessons, using existing word cards, Button, Pagination and inline status inside a native details disclosure. Saved suggestions stay visible and disabled.

## Verification

Static audit artifact: `docs/premium-audit.json`. Runtime, responsive screenshots, build and typecheck are deliberately deferred per user instruction; no runtime quality claim is made.

## Telegram conversation interface

Telegram owns the native message, reply keyboard and inline-button appearance. Entry offers language buttons and accepts typed language names. The six-question introduction mixes three tap-to-answer tasks with three adaptive open prompts. Each prompt shows saved progress and a Skip button. The final reply shows the personal curriculum. Regular bot lessons explain a topic and check understanding conversationally; separate practice tasks are completed in the web app. The coach adapts level and interests from learner answers; optional manual preferences remain in Settings and the web Profile. New accounts reply in text. Settings share the core schema across both surfaces. Assigned practice and the completed introductory plan include a contextual web-app link; explicit app/section commands retain navigation. Balance and Settings occupy a persistent native reply keyboard below the input field, owned by `apps/bot/src/keyboard.ts`. Balance and Settings labels route to existing service commands before lesson processing. Start new lesson and Lessons plan share the first row. They invoke `/lesson` and `/lessons_plan`, respectively. The plan reply offers View full plan, which opens `/practice`. Balance and Settings share the second row. Keyboard version 6 installs this layout on the next suitable text reply for existing users. The former Start lesson and Lesson labels remain command aliases while older keyboards update. The keyboard is attached to an ordinary text reply; no separate service message is sent. If the first reply also needs inline controls, existing text is split at a natural boundary: the introduction and native-language question stay together, followed by the existing answer guidance with Show translation. The stored installation version survives bot restarts. Show translation, Show text, practice links and contextual settings controls remain inline. Daily reminders stay free text. Exercises use English and explanations follow the saved or automatically selected language.

Learning credits replace time-based purchases. Core `pricing.ts` owns pack and action prices; `billing.ts` owns wallet reservations and settlement. `/balance` opens the shared native Telegram pack selector (100/250/500 Stars for 1000/2500/5000 credits); `/premium` and old buttons redirect here. Existing paid access is grandfathered until its original expiry.

The header links to the Profile wallet: available credits, three pack links to Telegram invoices, refresh with inline status, per-action rates, and a disclosure containing the last 20 completed operations. Reuse panel, Button, native details, root colors and number formatters. Packs stack on narrow screens; history owns its bounded scroll. No new palette or typography. Credit balances and XP are separate. Bot reply preferences show both text and audio rates before saving. Audio is billed per started second; a new spoken reply reserves at most 50 credits and refunds unused units. Bot speaking in Telegram settings and the web Profile owns the default reply format. Replies that assign practice or finish assessment link to the relevant web screen. Voice replies retain Show text, which reads saved text without AI or billing; practice navigation follows separately. Native audio playback remains free. Old Listen buttons open the speaking settings without generating speech.

## Administration

Trial usage reuses the administration table with three columns: Telegram username (fallback: saved name or ID), total saved user messages, and last saved message time in Kyiv. Legacy trial records are grouped by user before filtering and pagination, with one row per user and newest activity first. Messages across all dates and plans are shown by default. Native OS-owned From/To date inputs, Apply dates and All dates filter saved messages by an inclusive Kyiv calendar-date range; either boundary may be empty. Users without messages in the selected range are omitted. With no date filter, users without saved messages show zero and a dash for the last message. Bot replies and failed unsaved requests are excluded. Username is refreshed from authenticated Telegram data; the tab badge counts distinct legacy trial users.

All administration timestamps use a 24-hour clock (00:00–23:59), owned by the shared `formatDate` formatter in `apps/web/src/components/uzerz.tsx`.

`/uzerz` is a public, read-only data workspace with a standalone main-content layout; Telegram authentication is not required. It reuses the pink table-header tint, panel, filter buttons, native OS-owned selects and shared pagination. Wide semantic tables own horizontal overflow and a bounded vertical scroller; the page keeps document scrolling. Full long values expand in place. Registration and other timestamps include the year and time, use Europe/Kyiv with automatic daylight-saving adjustment, and are explicitly labeled Kyiv time. This display timezone applies only to administration; stored dates and user schedule settings retain their original meaning.

## Conversation preferences

Keep routine teaching copy focused on progress and practice. Prices belong in Balance/Wallet, purchases, reply-format selection, insufficient-balance notices and buttons that initiate a paid action in the web app. Do not repeat rates or free/included badges in introductions, curriculum summaries, lesson completion, assignments, reminders or navigation. Payment receipts and failure/refund status retain the amounts or charge status needed to understand the outcome. Existing shared Button and native Telegram controls remain the owners; billing rules are unchanged.

Reuse the optional Profile form and native labeled selects without new visual tokens; there is no onboarding gate in either surface. New accounts use text, an unknown writing level, no manual interests, no scheduled reminders and UTC until the learner chooses a time zone. Existing explicit preferences remain intact. New accounts default to Hindi; Telegram locale is retained for the optional Auto mode and legacy profile initialization, and never determines a time zone. Profile can change language, reply mode, reminder time, time zone, goal and interests. Reply format applies to ordinary replies and explicitly requested lessons. Service messages and daily reminders remain free text. Legacy voice preferences remain included during existing paid access; after expiry, paid auto-voice requires acceptance of the displayed credit rates. Voice retains transcript and text fallback. Learned interests and provisional level are stored separately from manual preferences. The broader web redesign is deferred.

Administration Analytics reuses the existing count definitions, filter buttons, semantic table and pagination. Three all-time user counts sit above a bounded daily retention table; no new palette or type styles. The tab is URL-addressable as `table=analytics`. Empty denominators show a dash, and the current incomplete Kyiv day is excluded.

## Personal plan and assigned practice

Practice is the canonical owner of the curriculum and assigned-task queue. Reuse existing panels, Button, Pagination, type tags, answer fields and inline status, with root tokens. The plan shows objectives, reasons and conversation status (Discussed does not claim mastery), eight items per page. The assignment queue shows the oldest 30 tasks and total waiting. Opening a task or saved result is free; Check answer displays the price before submission. Stable request IDs protect retries; text is preserved on failures and when switching tasks in the mounted screen. The task heading receives focus after opening. Bot and web conversation link directly to assigned practice. Broader home/dashboard redesign remains deferred.
