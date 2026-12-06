"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  BookOpen,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
  Flame,
  GraduationCap,
  House,
  MessageCircle,
  Plus,
  Send,
  Settings2,
  Sparkles,
  Target,
  TrendingUp,
  Zap,
  LoaderCircle,
} from "lucide-react";
import type { AppData, Settings } from "@engbot/core/schema";
import { settingsSchema, botScheduleSchema } from "@engbot/core/schema";
import {
  POINT_PACKS,
  DAILY_AI_LIMIT,
  PRICES,
  MAX_SPEECH_POINTS,
  formatPoints,
} from "@engbot/core/pricing";
import { TELEGRAM_BOT_URL, TELEGRAM_LESSON_URL } from "@/lib/telegram-bot";
import { loadTelegramWebApp } from "@/lib/telegram-web-app";
import { trackWebEvent } from "@/lib/telemetry";
import { trackEvent } from "@/lib/track-event";
import { Button, Empty, Meter, Pagination } from "./ui";
import { languageLabel } from "./language-select";
const navigation = [
  { path: "/", key: "home", label: "Home", icon: House },
  { path: "/practice", key: "practice", label: "Practice", icon: Zap },
  {
    path: "/mistakes",
    key: "mistakes",
    label: "My mistakes",
    icon: GraduationCap,
  },
  {
    path: "/vocabulary",
    key: "vocabulary",
    label: "Vocabulary",
    icon: BookOpen,
  },
  {
    path: "/progress",
    key: "progress",
    label: "Progress",
    icon: ChartNoAxesCombined,
  },
];
class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
async function api<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(60000),
  });
  const data = await response.json();
  if (!response.ok)
    throw new ApiError(
      response.status,
      data.error || "Could not complete the request.",
    );
  return data as T;
}
const errorText = (error: unknown) =>
  error instanceof Error
    ? error.name === "TimeoutError"
      ? "The response is taking too long. Please try again."
      : error.message
    : "Could not complete the request.";
const number = (n: number) => new Intl.NumberFormat("en-US").format(n);
const pluralRules = new Intl.PluralRules("en-US");
function plural(n: number, one: string, many: string) {
  return pluralRules.select(n) === "one" ? one : many;
}

function date(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
  }).format(new Date(value));
}
export function CoachApp({ page }: { page: string }) {
  const [data, setData] = useState<AppData | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [bot, setBot] = useState<string | null>(null),
    [needsLogin, setNeedsLogin] = useState(false);
  const loginRequest = useRef<AbortController | null>(null);
  const trackedPage = useRef<string | null>(null);
  const authenticatedUserId = data?.user._id;
  const loggedAuthentication = useRef<string | null>(null);
  useEffect(() => {
    if (
      !authenticatedUserId ||
      loggedAuthentication.current === authenticatedUserId
    )
      return;
    loggedAuthentication.current = authenticatedUserId;
    trackWebEvent("web_app_authenticated");
  }, [authenticatedUserId]);
  useEffect(() => {
    if (!authenticatedUserId) return;
    if (trackedPage.current === page) return;
    trackedPage.current = page;
    if (page === "home" || page === "profile")
      trackEvent("profile_visit", crypto.randomUUID());
  }, [authenticatedUserId, page]);
  const reload = useCallback(async () => {
    const value = await api<AppData>("me");
    setData(value);
    setNeedsLogin(false);
  }, []);
  useEffect(() => {
    if (!authenticatedUserId) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void reload().catch(() => {});
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [authenticatedUserId, reload]);
  const login = useCallback(() => {
    loginRequest.current?.abort();
    const controller = new AbortController();
    loginRequest.current = controller;
    const timer = window.setTimeout(() => {
      controller.abort(new DOMException("Login timed out", "TimeoutError"));
    }, 25000);
    async function authenticate() {
      const tg = await loadTelegramWebApp();
      controller.signal.throwIfAborted();
      tg.ready();
      tg.expand();
      try {
        return await api<AppData>("me", undefined, controller.signal);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        if (!tg?.initData)
          throw new ApiError(401, "Open the app through Telegram.");
        await api(
          "auth/telegram",
          { initData: tg.initData },
          controller.signal,
        );
        return api<AppData>("me", undefined, controller.signal);
      }
    }
    return authenticate()
      .then((value) => {
        if (loginRequest.current !== controller) return;
        setData(value);
        setNeedsLogin(false);
      })
      .catch((error) => {
        if (loginRequest.current !== controller) return;
        setNeedsLogin(error instanceof ApiError && error.status === 401);
        setError(errorText(error));
      })
      .finally(() => {
        clearTimeout(timer);
        if (loginRequest.current === controller) setLoading(false);
      });
  }, []);
  useEffect(() => {
    void login();
    void api<{ botUsername: string | null }>("config")
      .then((c) => setBot(c.botUsername))
      .catch(() => {});
    return () => {
      loginRequest.current?.abort();
      loginRequest.current = null;
    };
  }, [login]);
  if (loading)
    return (
      <main className="gate">
        <LoaderCircle className="spin" />
        <p role="status">Opening your learning space…</p>
      </main>
    );
  if (!data)
    return (
      <main className="gate">
        <div className="brand">
          <span className="brand-mark">e.</span> English Coach
        </div>
        <div className="gate-content">
          <span className="eyebrow">YOUR ENGLISH. YOUR JOURNEY.</span>
          <h1>
            Making mistakes means
            <br />
            <em>learning.</em>
          </h1>
          <p>
            Speak English. Get clear corrections and practice tailored to you.
          </p>
          <div className="sentence-demo">
            <span>I go yesterday to shop</span>
            <ArrowDown size={18} />
            <strong>I went to the shop yesterday.</strong>
          </div>
          {bot ? (
            <a className="button" href={`https://t.me/${bot}?start=web`}>
              Open in Telegram <Send size={17} />
            </a>
          ) : (
            <p className="muted">
              Sign-in will be available once the Telegram bot is connected.
            </p>
          )}
          <p className="helper">
            Open the Mini App using the button in the bot.
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {(!needsLogin || error) && (
            <Button
              className="secondary"
              onClick={() => {
                setLoading(true);
                setError("");
                void login();
              }}
            >
              Try signing in again
            </Button>
          )}
        </div>
        <p className="gate-footer">
          Telegram lessons → your mistakes → personal practice
        </p>
      </main>
    );
  const title = navigation.find((n) => n.key === page)?.label || "Profile";
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" href="/">
          <span className="brand-mark">e.</span> English Coach
        </Link>
        <div className="sidebar-caption">YOUR LEARNING SPACE</div>
        <nav aria-label="Main navigation">
          {navigation.map((n) => (
            <Link
              key={n.key}
              href={n.path}
              aria-current={page === n.key ? "page" : undefined}
              className={page === n.key ? "nav-item active" : "nav-item"}
            >
              <n.icon size={20} />
              <span>{n.label}</span>
              {n.key === "mistakes" && data.counts.mistakes > 0 && (
                <small>{data.counts.mistakes}</small>
              )}
            </Link>
          ))}
        </nav>
        <div className="sidebar-note">
          <Sparkles size={21} />
          <strong>A little better every day.</strong>
          <p>Every mistake shows you what to learn next.</p>
        </div>
        <Link href="/profile" className="profile-link">
          <span className="avatar">{data.user.name.slice(0, 1)}</span>
          <span>
            <strong>{data.user.name}</strong>
            <small>
              {data.user.learnerProfile?.englishLevel &&
              data.user.learnerProfile.englishLevel !== "unknown"
                ? `Estimated ${data.user.learnerProfile.englishLevel}`
                : "Learning your level"}
            </small>
          </span>
          <Settings2 size={17} />
        </Link>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <span>{title}</span>
          <div>
            <Link
              className="wallet-link"
              href="/profile#wallet"
              aria-label={`Balance: ${formatPoints(data.wallet.balanceUnits)} credits. Top up your balance.`}
            >
              {formatPoints(data.wallet.balanceUnits)} credits
            </Link>
            <span className="streak">
              <Flame size={17} />
              {data.user.streak} {plural(data.user.streak, "day", "days")}
            </span>
            <span className="xp">
              <Zap size={16} />
              {number(data.user.xp)} XP
            </span>
            <Link
              className="mobile-profile avatar"
              href="/profile"
              aria-label="Profile"
            >
              {data.user.name.slice(0, 1)}
            </Link>
          </div>
        </header>
        <main id="main-content" className="main-content">
          {page === "profile" ? (
            <Profile data={data} reload={reload} bot={bot} />
          ) : page === "home" ? (
            <Dashboard data={data} />
          ) : page === "mistakes" ? (
            <Mistakes data={data} />
          ) : page === "vocabulary" ? (
            <Vocabulary data={data} reload={reload} />
          ) : page === "practice" ? (
            <Practice reload={reload} data={data} />
          ) : (
            <Progress data={data} />
          )}
        </main>
        <footer className="app-footer">
          A little practice. Noticeable progress.<span>English Coach</span>
        </footer>
      </div>
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {navigation.map((n) => (
          <Link
            key={n.key}
            href={n.path}
            aria-current={page === n.key ? "page" : undefined}
          >
            <n.icon size={21} />
            <span>{n.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
function Heading({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="heading">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </div>
  );
}
function skills(data: AppData) {
  const groups = new Map<
    string,
    { total: number; count: number; occurrences: number }
  >();
  for (const m of data.mistakes) {
    const g = groups.get(m.category) || { total: 0, count: 0, occurrences: 0 };
    g.total += m.mastery;
    g.count++;
    g.occurrences += m.occurrences;
    groups.set(m.category, g);
  }
  return [...groups]
    .map(([name, g]) => ({
      name,
      mastery: Math.round(g.total / g.count),
      occurrences: g.occurrences,
    }))
    .sort((a, b) => a.mastery - b.mastery);
}
function Dashboard({ data }: { data: AppData }) {
  const weak = skills(data).slice(0, 3);
  const messages = data.activity.reduce((n, d) => n + d.messages, 0);
  const accurate = data.activity.reduce((n, d) => n + d.accurate, 0);
  const today = data.activity.find((a) => a.day === data.today);
  return (
    <>
      <Heading
        eyebrow="MORE CONFIDENT EACH TIME"
        title={`${data.user.name}, ready to continue?`}
      >
        Your Telegram lessons become your learning plan. One small step for
        today.
      </Heading>
      <div className="dashboard-grid">
        <section className="hero-card">
          <div className="hero-copy">
            <span className="pill">
              <Sparkles size={14} /> YOUR PRACTICE FOR TODAY
            </span>
            <h2>
              {data.counts.due
                ? "Turn “almost”\ninto “got it”."
                : "Start with a few\nsimple sentences."}
            </h2>
            <p>
              {data.counts.due
                ? `${number(data.counts.due)} ${plural(data.counts.due, "exercise", "exercises")} to review. Revisit your mistakes before they become habits.`
                : "Continue your lesson in Telegram. Your coach will guide you and add exercises here."}
            </p>
            {data.counts.due ? (
              <Link className="button light" href="/practice">
                Start practicing <ArrowRight size={18} />
              </Link>
            ) : (
              <a className="button light" href={TELEGRAM_BOT_URL}>
                Continue in Telegram <ArrowRight size={18} />
              </a>
            )}
          </div>
          <div className="hero-visual" aria-hidden="true">
            <span className="paper-label">A LITTLE BETTER, EVERY DAY</span>
            <div className="paper">
              <span className="paper-kicker">Yesterday…</span>
              <span className="crossed">I go to the shop.</span>
              <span className="hand-arrow">↳</span>
              <strong>
                I went to
                <br />
                the shop.
              </strong>
              <span className="paper-check">
                <Check size={20} />
              </span>
            </div>
            <span className="visual-caption">
              Mistakes are a starting point.
            </span>
          </div>
        </section>
        <section className="daily-card">
          <div className="section-heading">
            <h3>Your rhythm</h3>
            <Flame size={22} />
          </div>
          <div className="streak-number">
            {data.user.streak}
            <span>{plural(data.user.streak, "day", "days")} in a row</span>
          </div>
          <div className="week-dots">
            {Array.from({ length: 7 }, (_, i) => {
              const d = new Date(`${data.today}T12:00:00Z`);
              d.setUTCDate(d.getUTCDate() - 6 + i);
              const key = d.toISOString().slice(0, 10);
              const active = data.activity.some((a) => a.day === key);
              return (
                <div key={key}>
                  <span>
                    {new Intl.DateTimeFormat("en-US", {
                      weekday: "narrow",
                      timeZone: "UTC",
                    }).format(d)}
                  </span>
                  <i className={active ? "done" : ""}>
                    {active ? <Check size={14} /> : <span>·</span>}
                  </i>
                </div>
              );
            })}
          </div>
          <p>
            {today
              ? "You have already taken a step today. Keep it up!"
              : "Start with one conversation today."}
          </p>
        </section>
      </div>
      <div className="stats-grid">
        <Stat
          icon={<GraduationCap />}
          label="Your level"
          value={
            data.user.learnerProfile?.englishLevel &&
            data.user.learnerProfile.englishLevel !== "unknown"
              ? data.user.learnerProfile.englishLevel
              : "—"
          }
          note="Provisional estimate from your writing"
        />
        <Stat
          icon={<BookOpen />}
          label="Personal vocabulary"
          value={number(data.counts.words)}
          note="Words from your conversations"
        />
        <Stat
          icon={<Target />}
          label="Error-free messages"
          value={messages ? `${Math.round((accurate / messages) * 100)}%` : "—"}
          note="Messages · last 30 active days"
        />
        <Stat
          icon={<Zap />}
          label="Learning experience"
          value={number(data.user.xp)}
          note={`Practice level ${Math.floor(data.user.xp / 500) + 1} · XP`}
        />
      </div>
      <Link className="text-link progress-link" href="/progress">
        View all progress <ArrowRight size={16} />
      </Link>
      <div className="two-columns">
        <section className="panel">
          <div className="section-heading">
            <h2>What to focus on</h2>
            <span className="tag">YOUR FOCUS</span>
          </div>
          {weak.length ? (
            weak.map((s) => (
              <Link className="skill-row" href="/practice" key={s.name}>
                <div>
                  <strong>{s.name}</strong>
                  <small>
                    {number(s.occurrences)}{" "}
                    {plural(s.occurrences, "mistake", "mistakes")} in
                    conversations
                  </small>
                </div>
                <div>
                  <span>{s.mastery}%</span>
                  <Meter value={s.mastery} label={s.name} />
                </div>
                <ChevronRight size={17} />
              </Link>
            ))
          ) : (
            <Empty title="Let’s discover your strengths">
              Practice topics will appear here after your first conversation.
            </Empty>
          )}
          <p className="helper">Mastery reflects your review results.</p>
        </section>
        <section className="panel">
          <div className="section-heading">
            <h2>From your conversations</h2>
            <Link href="/mistakes">
              All mistakes <ArrowRight size={15} />
            </Link>
          </div>
          {data.mistakes.length ? (
            data.mistakes.slice(0, 2).map((m) => (
              <div className="mini-mistake" key={m._id}>
                <span className="tag">{m.category}</span>
                <p>
                  <del>{m.wrong}</del>
                  <ArrowRight size={16} />
                  <strong>{m.correct}</strong>
                </p>
                <small>
                  Occurred {number(m.occurrences)}{" "}
                  {plural(m.occurrences, "time", "times")}
                </small>
              </div>
            ))
          ) : (
            <Empty
              title="Your progress starts here"
              href={TELEGRAM_BOT_URL}
              label="Open Telegram"
            >
              Answer your coach in Telegram and we’ll save what needs practice.
            </Empty>
          )}
        </section>
      </div>
    </>
  );
}
function Stat({
  icon,
  label,
  value,
  note,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  note: string;
}) {
  return (
    <section className="stat">
      <div>
        {icon}
        <span>{label}</span>
      </div>
      <strong>{value}</strong>
      <small>{note}</small>
    </section>
  );
}
const profileFormSchema = settingsSchema.extend({
  botSchedule: botScheduleSchema,
});
type ProfileForm = Settings & { botSchedule: { hour: number | null } };
const profileGoals = [
  ["Speak confidently", "Speak confidently"],
  ["Travel", "Travel"],
  ["Work", "Work"],
  ["Job interviews", "Job interviews"],
  ["Move abroad", "Move abroad"],
  ["Understand content", "Understand movies and videos"],
  ["Improve grammar", "Improve grammar"],
  ["Expand vocabulary", "Expand vocabulary"],
] as const;
function Wallet({
  data,
  bot,
  reload,
}: {
  data: AppData;
  bot: string | null;
  reload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function refresh() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const labels: Record<string, string> = {
    welcome: "Welcome credits",
    top_up: "Stars top-up",
    text: "Text reply",
    topic: "New topic",
    exercise: "Exercise + answer check",
    answer: "Answer check",
    speech: "Bot voice",
    voice_message: "Your voice + text reply",
    payment_refund: "Payment refund",
  };
  return (
    <section
      id="wallet"
      className="panel wallet-panel"
      aria-labelledby="wallet-title"
    >
      <div className="wallet-heading">
        <div>
          <span className="eyebrow">YOUR LEARNING BALANCE</span>
          <h2 id="wallet-title">
            {formatPoints(data.wallet.balanceUnits)} credits
          </h2>
        </div>
        <Button
          className="secondary small"
          busy={busy}
          onClick={() => void refresh()}
        >
          Refresh balance
        </Button>
      </div>
      <p>
        Pay as you go. Credits do not expire. Your balance is shared by Telegram
        and this app; XP tracks your progress separately.
      </p>
      {data.wallet.legacyPremiumUntil && (
        <p className="helper">
          Your previously purchased access is included until{" "}
          {new Intl.DateTimeFormat("en-US", {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "UTC",
          }).format(new Date(data.wallet.legacyPremiumUntil))}{" "}
          UTC. Your credits are saved until then.
        </p>
      )}
      {data.wallet.balanceUnits < 0 && (
        <p className="error">
          A refunded purchase left a negative balance. Your next top-up first
          covers this amount.
        </p>
      )}
      <div className="wallet-packs">
        {POINT_PACKS.map((pack) =>
          bot ? (
            <a
              className="wallet-pack"
              href={`https://t.me/${bot}?start=points_${pack.stars}`}
              key={pack.stars}
            >
              <strong>{number(pack.points)} credits</strong>
              <span>{pack.stars} Telegram Stars</span>
              <span className="text-link">Top up in Telegram →</span>
            </a>
          ) : (
            <div className="wallet-pack" key={pack.stars}>
              <strong>{number(pack.points)} credits</strong>
              <span>{pack.stars} Telegram Stars</span>
            </div>
          ),
        )}
      </div>
      <p className="helper">
        {bot
          ? "Choose a pack to open a Stars invoice in the bot. After paying, return here and refresh your balance."
          : "Open your Telegram bot and send /balance to top up."}
      </p>
      <dl className="wallet-rates">
        <div>
          <dt>Text reply / new topic</dt>
          <dd>{PRICES.text} credits</dd>
        </div>
        <div>
          <dt>Exercise + one answer check</dt>
          <dd>{PRICES.exercise} credits</dd>
        </div>
        <div>
          <dt>Your voice</dt>
          <dd>+{PRICES.transcription} credits/min</dd>
        </div>
        <div>
          <dt>Bot voice</dt>
          <dd>+{PRICES.speech} credits/min</dd>
        </div>
      </dl>
      <p className="helper">
        Audio is billed per started second. Voice replies reserve up to{" "}
        {MAX_SPEECH_POINTS} extra credits and return the unused amount. Choose
        text replies below to spend less. Listening again and daily text
        reminders are free. Up to {DAILY_AI_LIMIT} AI requests per day.
      </p>
      <details className="wallet-history">
        <summary>Recent balance activity</summary>
        <ul>
          {data.wallet.transactions.map((item) => (
            <li key={item.id}>
              <span>
                {labels[item.kind] || "Learning activity"}
                <small>
                  {new Intl.DateTimeFormat("en-US", {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: data.user.settings?.timezone || "UTC",
                  }).format(new Date(item.createdAt))}
                </small>
              </span>
              <strong>
                {item.deltaUnits > 0 ? "+" : ""}
                {formatPoints(item.deltaUnits)}
              </strong>
            </li>
          ))}
        </ul>
        <p className="helper">
          Last 20 completed operations. Times use{" "}
          {data.user.settings?.timezone || "UTC"}. Available credits exclude
          requests still processing.
        </p>
      </details>
      <div className="form-status" role="status">
        {error && <span className="error">{error}</span>}
      </div>
    </section>
  );
}
function Profile({
  data,
  reload,
  bot,
}: {
  data: AppData;
  bot: string | null;
  reload: () => Promise<void>;
}) {
  const draftKey = `engbot:profile:v5:${data.user._id}`;
  const [form, setForm] = useState<ProfileForm>(() => {
    try {
      const raw = sessionStorage.getItem(draftKey);
      if (raw) {
        const restored = profileFormSchema.safeParse(JSON.parse(raw));
        if (restored.success)
          return {
            practiceSituation: data.user.settings?.practiceSituation,
            ...restored.data,
            voicePricingVersion: 1,
            nativeLanguage: languageLabel(restored.data.nativeLanguage),
          };
      }
    } catch {}
    return data.user.settings
      ? {
          ...data.user.settings,
          voicePricingVersion: 1,
          replyMode:
            (data.user.settings.replyMode ?? "text") === "voice" &&
            (data.user.settings.voicePricingVersion === 1 ||
              data.wallet.legacyPremiumUntil)
              ? "voice"
              : "text",
          botSchedule: {
            hour: data.user.bot?.enabled ? (data.user.bot.hour ?? 19) : null,
          },
          nativeLanguage: languageLabel(data.user.settings.nativeLanguage),
        }
      : {
          nativeLanguage: "Auto",
          voicePricingVersion: 1,
          englishLevel: "unknown",
          replyMode: "text",
          botSchedule: { hour: null },
          goal: "Speak confidently",
          interests: "",
          dailyGoal: 10,
          timezone: "UTC",
        };
  });
  const savedForm = data.user.settings
    ? {
        ...data.user.settings,
        voicePricingVersion: 1 as const,
        nativeLanguage: languageLabel(data.user.settings.nativeLanguage),
        replyMode:
          (data.user.settings.replyMode ?? "text") === "voice" &&
          (data.user.settings.voicePricingVersion === 1 ||
            data.wallet.legacyPremiumUntil)
            ? "voice"
            : "text",
        botSchedule: {
          hour: data.user.bot?.enabled ? (data.user.bot.hour ?? 19) : null,
        },
      }
    : null;
  const savedFormJson = savedForm
    ? JSON.stringify(profileFormSchema.parse(savedForm))
    : "null";
  const formJson = JSON.stringify(
    profileFormSchema.safeParse(form).success
      ? profileFormSchema.parse(form)
      : form,
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    try {
      if (formJson === savedFormJson) sessionStorage.removeItem(draftKey);
      else sessionStorage.setItem(draftKey, JSON.stringify(form));
    } catch {}
  }, [form, formJson, savedFormJson, draftKey]);
  const dirty = formJson !== savedFormJson;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setSaved(false);
    const valid = profileFormSchema.safeParse(form);
    if (!valid.success) {
      setError(valid.error.issues[0]?.message || "Check the profile fields.");
      const field = valid.error.issues[0]?.path[0];
      ref.current
        ?.querySelector<HTMLInputElement>(
          field === "timezone"
            ? '[name="timezone"]'
            : '[name="nativeLanguage"]',
        )
        ?.focus();
      return;
    }
    setBusy(true);
    try {
      await api("profile", { ...form, voicePricingVersion: 1 });
      await reload();
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const scheduleFields = (
    <>
      <label>
        Daily Telegram conversation
        <select
          aria-describedby="schedule-help"
          value={form.botSchedule.hour ?? "off"}
          onChange={(e) =>
            setForm({
              ...form,
              botSchedule: {
                hour: e.target.value === "off" ? null : Number(e.target.value),
              },
            })
          }
        >
          <option value="off">Only when I message you</option>
          {Array.from({ length: 24 }, (_, hour) => (
            <option key={hour} value={hour}>
              {String(hour).padStart(2, "0")}:00
            </option>
          ))}
        </select>
      </label>
      <p id="schedule-help" className="helper">
        Times use {form.timezone || "your saved time zone"}, which also sets
        your practice days. Reminders stay off until you choose a time. They
        arrive in Telegram as text messages after you start the bot.
      </p>
      <label>
        Time zone
        <input
          name="timezone"
          value={form.timezone}
          placeholder="For example: Europe/Kyiv"
          aria-invalid={
            !!error &&
            !settingsSchema.shape.timezone.safeParse(form.timezone).success
          }
          aria-describedby="timezone-help profile-status"
          onChange={(e) => setForm({ ...form, timezone: e.target.value })}
        />
      </label>
      <p id="timezone-help" className="helper">
        Use a time zone such as Europe/Kyiv or Asia/Kolkata. New accounts use
        UTC until you choose your time zone.
      </p>
    </>
  );
  return (
    <>
      <Heading eyebrow="YOUR PREFERENCES" title="Make learning work for you">
        These settings are optional. You can start a lesson right away.
      </Heading>
      <Wallet data={data} bot={bot} reload={reload} />
      <form
        ref={ref}
        className="panel profile-form"
        noValidate
        onSubmit={submit}
      >
        <label>
          Language for explanations
          <input
            name="nativeLanguage"
            value={form.nativeLanguage}
            maxLength={40}
            aria-invalid={
              !!error &&
              !settingsSchema.shape.nativeLanguage.safeParse(
                form.nativeLanguage,
              ).success
            }
            aria-describedby="profile-status"
            onChange={(e) =>
              setForm({ ...form, nativeLanguage: e.target.value })
            }
          />
        </label>
        <p className="helper">
          Use Auto to let your coach choose explanations from the language you
          use. Your writing level is estimated gradually from your answers.
          Message translations use this language, or your Telegram language when
          Auto is selected.
        </p>
        <label>
          Bot speaking
          <select
            aria-describedby="bot-speaking-help"
            value={form.replyMode || "text"}
            onChange={(e) =>
              setForm({
                ...form,
                replyMode: e.target.value as "text" | "voice",
              })
            }
          >
            <option value="text">Text · {PRICES.text} credits per reply</option>
            <option value="voice">Voice · +{PRICES.speech} credits/min</option>
          </select>
        </label>
        <p className="helper" id="bot-speaking-help">
          Your default reply format in Telegram, whether you send text or voice.
          Voice replies include Show text. Voice charges are added to the text
          reply rate. Incoming voice: +{PRICES.transcription} credits/min.
          Outgoing voice reserves up to {MAX_SPEECH_POINTS} extra credits per
          reply. Audio is billed per started second; unused reserved credits are
          returned. Saving enables the selected reply format at these rates.
        </p>
        {scheduleFields}
        <label>
          Why you’re learning English
          <select
            value={form.goal}
            onChange={(e) =>
              setForm({
                ...form,
                goal: e.target.value as Settings["goal"],
                practiceSituation: "",
              })
            }
          >
            {profileGoals.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Situation or phrase to practise
          <input
            placeholder="For example: ask a client to move a deadline"
            value={form.practiceSituation ?? ""}
            maxLength={200}
            onChange={(e) => setForm({ ...form, practiceSituation: e.target.value })}
          />
        </label>
        <label>
          What are you interested in?
          <input
            placeholder="For example: technology, music, travel"
            value={form.interests}
            maxLength={300}
            onChange={(e) => setForm({ ...form, interests: e.target.value })}
          />
        </label>
        <p className="helper">
          Interests are optional. Your coach also learns what you enjoy from
          your conversations.
        </p>
        <div id="profile-status" className="form-status" role="status">
          {error ? (
            <span className="error">{error}</span>
          ) : saved ? (
            "Profile saved. You’re ready to continue your lesson."
          ) : dirty && data.user.settings ? (
            "You have unsaved changes."
          ) : (
            ""
          )}
        </div>
        <div>
          <Button busy={busy} type="submit">
            Save profile
            <ArrowRight size={17} />
          </Button>
        </div>
        {saved && (
          <a className="text-link" href={TELEGRAM_BOT_URL}>
            Continue in Telegram →
          </a>
        )}
      </form>
    </>
  );
}
// Preserve filters in links created before the English interface.
const legacyFilters: Record<string, string> = {
  Усі: "All",
  Граматика: "Grammar",
  Словник: "Vocabulary",
  Артиклі: "Articles",
  Часи: "Tenses",
  Прийменники: "Prepositions",
  "Порядок слів": "Word order",
  "Повторити сьогодні": "Due today",
  Опановано: "Mastered",
  Все: "All",
  Грамматика: "Grammar",
  Словарь: "Vocabulary",
  Артикли: "Articles",
  Времена: "Tenses",
  Предлоги: "Prepositions",
  "Порядок слов": "Word order",
  "Повторить сегодня": "Due today",
  Освоено: "Mastered",
};
function useFilter() {
  const [filter, setFilter] = useState(() =>
    typeof window === "undefined"
      ? "All"
      : new URLSearchParams(window.location.search).get("filter") || "All",
  );
  return [
    legacyFilters[filter] || filter,
    (value: string) => {
      setFilter(value);
      const url = new URL(window.location.href);
      url.searchParams.set("filter", value);
      window.history.replaceState(null, "", url);
    },
  ] as const;
}
function Filters({
  values,
  active,
  onChange,
}: {
  values: string[];
  active: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="filters" aria-label="Filters">
      {values.map((v) => (
        <button
          key={v}
          aria-pressed={v === active}
          className={v === active ? "selected" : ""}
          onClick={() => onChange(v)}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
function Mistakes({ data }: { data: AppData }) {
  const [filter, setFilter] = useFilter();
  const [page, setPage] = useState(0);
  const types: Record<string, string> = {
    Grammar: "Grammar",
    Vocabulary: "Vocabulary",
    Articles: "Articles",
    Tenses: "Tenses",
    Prepositions: "Prepositions",
    "Word order": "Word order",
  };
  const items = data.mistakes.filter(
    (m) => filter === "All" || m.type === types[filter],
  );
  return (
    <>
      <Heading
        eyebrow="YOUR PERSONAL MISTAKE BANK"
        title="Make your mistakes work for you."
      >
        Review what comes up in your conversations and watch your progress.
      </Heading>
      <div className="toolbar">
        <Filters
          values={["All", ...Object.keys(types)]}
          active={filter}
          onChange={(v) => {
            setFilter(v);
            setPage(0);
          }}
        />
        {data.mistakes.length > 0 && (
          <Link className="button" href="/practice">
            Practice <ArrowRight size={16} />
          </Link>
        )}
      </div>
      {!items.length ? (
        <section className="panel">
          <Empty
            title={
              data.mistakes.length
                ? "No mistakes in this category"
                : "A fresh page for now"
            }
            href={TELEGRAM_BOT_URL}
            label="Open Telegram"
          >
            Talk to your coach in Telegram and significant mistakes will appear
            here automatically.
          </Empty>
        </section>
      ) : (
        <>
          <div className="mistakes-list">
            {items.slice(page * 10, page * 10 + 10).map((m) => (
              <article className="panel mistake-card" key={m._id}>
                <div className="section-heading">
                  <span className="tag">{m.category}</span>
                  <small>
                    Occurred {number(m.occurrences)}{" "}
                    {plural(m.occurrences, "time", "times")}
                  </small>
                </div>
                <div className="correction-pair">
                  <div>
                    <span>YOUR SENTENCE</span>
                    <p>
                      <del>{m.original}</del>
                    </p>
                  </div>
                  <ArrowRight size={20} />
                  <div>
                    <span>CORRECTED VERSION</span>
                    <p>{m.corrected}</p>
                  </div>
                </div>
                <p className="explanation">{m.explanation}</p>
                <div className="mistake-bottom">
                  <div>
                    <small>Mastery · {m.mastery}%</small>
                    <Meter value={m.mastery} label={`Mastery ${m.category}`} />
                  </div>
                  <Link
                    className="text-link"
                    href={`/practice?source=mistake&id=${m._id}`}
                  >
                    Review <ArrowRight size={16} />
                  </Link>
                </div>
              </article>
            ))}
          </div>
          <Pagination page={page} count={items.length} setPage={setPage} />
        </>
      )}
      <p className="helper">
        Showing up to 500 frequent mistakes out of {data.counts.mistakes}.
        Practice uses your entire mistake bank.
      </p>
    </>
  );
}
function SuggestedWords({
  data,
  reload,
}: {
  data: AppData;
  reload: () => Promise<void>;
}) {
  const [page, setPage] = useState(0);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const suggestions = data.wordSuggestions;
  const currentPage = Math.min(
    page,
    Math.max(0, Math.ceil(suggestions.length / 6) - 1),
  );
  async function save(messageId: string, index: number, word: string) {
    if (saving) return;
    setSaving(`${messageId}:${index}`);
    setError("");
    setSaved("");
    try {
      await api("vocabulary", { messageId, index });
      await reload();
      setSaved(`${word} added to your vocabulary.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving("");
    }
  }
  if (!suggestions.length) return null;
  return (
    <details className="panel word-suggestions">
      <summary>Words from your Telegram lessons ({suggestions.length})</summary>
      <p className="helper">
        Save useful words from your recent lessons for later review.
      </p>
      <div className="word-grid">
        {suggestions.slice(currentPage * 6, currentPage * 6 + 6).map((word) => (
          <article
            className="panel word-card"
            key={`${word.messageId}:${word.index}`}
          >
            <div className="section-heading">
              <h2>{word.word}</h2>
            </div>
            <p className="translation" dir="auto">
              {word.translation}
            </p>
            <p className="muted">{word.definition}</p>
            <blockquote>{word.example}</blockquote>
            <Button
              className="secondary small"
              disabled={word.saved || !!saving}
              busy={saving === `${word.messageId}:${word.index}`}
              aria-label={`${word.saved ? "Saved" : "Save"} ${word.word}`}
              aria-describedby="word-save-status"
              onClick={() => void save(word.messageId, word.index, word.word)}
            >
              {word.saved ? <Check size={14} /> : <Plus size={14} />}
              {word.saved ? "Saved" : "Save word"}
            </Button>
          </article>
        ))}
      </div>
      {suggestions.length > 6 && (
        <Pagination
          page={currentPage}
          count={suggestions.length}
          pageSize={6}
          setPage={setPage}
          busy={!!saving}
        />
      )}
      <div id="word-save-status" className="form-status" role="status">
        {error ? <span className="error">{error}</span> : saved}
      </div>
    </details>
  );
}
function Vocabulary({
  data,
  reload,
}: {
  data: AppData;
  reload: () => Promise<void>;
}) {
  const [filter, setFilter] = useFilter();
  const [page, setPage] = useState(0);
  const items = data.words.filter((w) =>
    filter === "Mastered"
      ? w.mastery === 100
      : filter === "Due today"
        ? new Date(w.nextReview) <= new Date()
        : true,
  );
  return (
    <>
      <Heading
        eyebrow="WORDS FROM YOUR LIFE"
        title="Your words. Your vocabulary."
      >
        Save words from your Telegram lessons here and review them when they’re
        due.
      </Heading>
      <SuggestedWords data={data} reload={reload} />
      <div className="toolbar">
        <Filters
          values={["All", "Due today", "Mastered"]}
          active={filter}
          onChange={(v) => {
            setFilter(v);
            setPage(0);
          }}
        />
        {data.words.length > 0 && (
          <Link className="button" href="/practice?source=word">
            Review words <ArrowRight size={16} />
          </Link>
        )}
      </div>
      {!items.length ? (
        <section className="panel">
          <Empty
            title={
              data.words.length
                ? "No words in this filter"
                : "No saved words yet"
            }
            href={data.wordSuggestions.length ? undefined : TELEGRAM_BOT_URL}
            label="Open Telegram"
          >
            {data.wordSuggestions.length
              ? "Open the word suggestions above to save words from your Telegram lessons."
              : "Take a lesson in Telegram. Suggested words will appear here for you to save."}
          </Empty>
        </section>
      ) : (
        <>
          <div className="word-grid">
            {items.slice(page * 10, page * 10 + 10).map((w) => (
              <article className="panel word-card" key={w._id}>
                <div className="section-heading">
                  <h2>{w.word}</h2>
                  <BookOpen size={18} />
                </div>
                <p className="translation">{w.translation}</p>
                <p className="muted">{w.definition}</p>
                <blockquote>{w.example}</blockquote>
                <Meter value={w.mastery} label={`Mastery ${w.word}`} />
                <div className="section-heading">
                  <small>
                    {w.mastery}% · Review {date(w.nextReview)}
                  </small>
                  <Link
                    className="text-link"
                    href={`/practice?source=word&id=${w._id}`}
                  >
                    Review
                  </Link>
                </div>
              </article>
            ))}
          </div>
          <Pagination page={page} count={items.length} setPage={setPage} />
        </>
      )}
      <p className="helper">
        Showing up to 500 recent words out of {data.counts.words}. Reviews use
        your entire vocabulary.
      </p>
    </>
  );
}
interface Task {
  id: string;
  type: "translation" | "gap" | "fix" | "choice" | "free";
  prompt: string;
  options: string[];
  sourceType: "mistake" | "word" | "lesson";
  topic?: string;
  checkCost: number;
  result?: { correct: boolean; feedback: string; answer: string };
}
function Practice({
  reload,
  data,
}: {
  reload: () => Promise<void>;
  data: AppData;
}) {
  const [task, setTask] = useState<Task | null>(null);
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<Task["result"]>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [opening, setOpening] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const taskHeading = useRef<HTMLHeadingElement>(null);
  const practiceRequest = useRef<{ key: string; id: string } | null>(null);
  const answerDrafts = useRef(new Map<string, string>());
  const [planPage, setPlanPage] = useState(0);
  const path = data.user.learningPath;
  const remaining = data.assignedPractice.filter(
    (item) => !result || item.id !== task?.id,
  );
  const completedLessons =
    path?.lessons.filter((item) => item.status === "completed").length || 0;
  const [linkedExercise] = useState(() => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    return params.get("source") === "lesson" ? params.get("id") : null;
  });
  useEffect(() => {
    if (task) taskHeading.current?.focus();
  }, [task]);
  async function start(
    sourceType: "lesson" | "mistake" | "word",
    sourceId?: string,
  ) {
    if (busy) return;
    setBusy(true);
    setOpening(sourceId || sourceType);
    setError("");
    const key = `${sourceType}:${sourceId || "next"}`;
    if (task && !result) answerDrafts.current.set(task.id, answer);
    if (practiceRequest.current?.key !== key)
      practiceRequest.current = { key, id: crypto.randomUUID() };
    try {
      const next = await api<Task>("practice", {
        requestId: practiceRequest.current.id,
        sourceType,
        sourceId,
      });
      setTask(next);
      practiceRequest.current = null;
      setResult(next.result);
      setAnswer(next.result ? "" : answerDrafts.current.get(next.id) || "");
      await reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setOpening("");
    }
  }
  function startReview() {
    const params = new URLSearchParams(window.location.search);
    const source = params.get("source");
    void start(
      source === "word" || (source !== "mistake" && data.counts.mistakes === 0)
        ? "word"
        : "mistake",
      source === "word" || source === "mistake"
        ? params.get("id") || undefined
        : undefined,
    );
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !task || result) return;
    if (!answer.trim()) {
      setError("Enter an answer or choose an option.");
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      setResult(await api("practice/answer", { id: task.id, answer }));
      answerDrafts.current.delete(task.id);
      await reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        eyebrow="YOUR LEARNING PATH"
        title="Learn with Alex. Put it into practice."
      >
        Your introductory conversation in Telegram shapes the lessons. Your
        teacher adds exercises here as you learn.
      </Heading>
      <section
        className="panel lesson-plan"
        aria-labelledby="lesson-plan-title"
      >
        <div className="section-heading">
          <h2 id="lesson-plan-title">Your lesson plan</h2>
          {path && (
            <span className="tag">
              {completedLessons}/{path.lessons.length} lessons discussed
            </span>
          )}
        </div>
        {path ? (
          <>
            <p>{path.summary}</p>
            <p className="helper">
              {path.englishLevel === "unknown"
                ? "We will adjust the starting level as you share more independent answers."
                : `Starting writing-level estimate: ${path.englishLevel}.`}
            </p>
            {path.strengths.length > 0 && (
              <p>
                <strong>Already working: </strong>
                {path.strengths.join("; ")}
              </p>
            )}
            <ol className="lesson-plan-list" start={planPage * 8 + 1}>
              {path.lessons
                .slice(planPage * 8, planPage * 8 + 8)
                .map((lesson) => (
                  <li key={lesson.id}>
                    <div className="section-heading">
                      <h3>{lesson.title}</h3>
                      <span className="tag">
                        {lesson.status === "completed"
                          ? "Discussed"
                          : lesson.status === "in_progress"
                            ? "In progress"
                            : "Up next"}
                      </span>
                    </div>
                    <p>{lesson.objective}</p>
                    <p className="helper">{lesson.reason}</p>
                  </li>
                ))}
            </ol>
            {path.lessons.length > 8 && (
              <Pagination
                page={planPage}
                count={path.lessons.length}
                pageSize={8}
                setPage={setPlanPage}
              />
            )}
            <p className="helper">
              Lessons take place in Telegram; practice is completed below. Send
              /lesson for your next topic.
            </p>
          </>
        ) : (
          <>
            <p>
              First, take a short introductory lesson in Telegram. Your answers
              and your learning goal will shape the situations you practise.
            </p>
            {data.user.lesson?.kind === "assessment" && (
              <p className="helper">
                {data.user.lesson.awaitingNativeLanguage
                  ? "Choose the language your teacher should use for explanations."
                  : data.user.lesson.awaitingGoal
                    ? "Choose a learning goal in Telegram, or describe a situation you want to practise."
                  : `${data.user.lesson.step} of ${data.user.lesson.totalSteps} introductory questions answered. Your progress is saved.`}
              </p>
            )}
          </>
        )}
        <a className="button" href={TELEGRAM_LESSON_URL}>
          {path
            ? data.user.lesson && !data.user.lesson.completed
              ? "Resume in Telegram"
              : `Next lesson in Telegram${data.wallet.legacyPremiumUntil ? "" : ` · ${PRICES.topic} credits`}`
            : "Start in Telegram"}
          <ArrowRight size={17} />
        </a>
      </section>
      <section
        className="panel assigned-practice"
        aria-labelledby="assigned-practice-title"
      >
        <div className="section-heading">
          <h2 id="assigned-practice-title">From your teacher</h2>
          <span className="tag">{data.assignedPracticeCount} waiting</span>
        </div>
        <p className="helper">
          Practice the topics you’ve discussed with your teacher. Your results
          help shape the next lesson.
        </p>
        {!remaining.length && (
          <p>
            No exercises waiting. Continue your lesson with Alex to get focused
            practice.
          </p>
        )}
        {linkedExercise &&
          !data.assignedPractice.some((item) => item.id === linkedExercise) && (
            <Button
              className="secondary"
              disabled={busy}
              busy={opening === linkedExercise}
              onClick={() => void start("lesson", linkedExercise)}
            >
              Open linked exercise or saved result
            </Button>
          )}
        <ul className="assigned-practice-list">
          {remaining.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.topic}</strong>
                <p className="helper">
                  {
                    {
                      gap: "Fill in the gap",
                      choice: "Choose an option",
                      fix: "Correct a sentence",
                      translation: "Translate or rephrase",
                      free: "Write your own answer",
                    }[item.type]
                  }
                </p>
              </div>
              <Button
                className="secondary small"
                disabled={busy}
                busy={opening === item.id}
                onClick={() => void start("lesson", item.id)}
              >
                {item.id === linkedExercise
                  ? "Open linked exercise"
                  : "Open exercise"}
              </Button>
            </li>
          ))}
        </ul>
        {data.assignedPracticeCount > data.assignedPractice.length && (
          <p className="helper">
            Showing the first {data.assignedPractice.length} of{" "}
            {data.assignedPracticeCount} exercises. More appear as you finish
            these.
          </p>
        )}
      </section>
      <section className="panel practice-panel">
        {!task ? (
          <>
            <span className="practice-icon">
              <Target size={32} />
            </span>
            <h2>More practice from your mistakes and words</h2>
            <p>
              Generate a review exercise from your saved mistakes and words.
              Each exercise includes one answer check.
            </p>
            {data.counts.mistakes + data.counts.words > 0 ? (
              <Button
                disabled={busy}
                busy={busy && !opening.includes("-")}
                onClick={startReview}
              >
                Get a review exercise
                {!data.wallet.legacyPremiumUntil &&
                  ` · ${PRICES.exercise} credits`}
                <ArrowRight size={17} />
              </Button>
            ) : (
              <p className="helper">
                Your review bank will grow as you learn. Start with the
                introductory conversation above.
              </p>
            )}
          </>
        ) : (
          <form noValidate onSubmit={submit}>
            <span className="tag">
              {
                {
                  translation: "TRANSLATION",
                  gap: "FILL IN THE GAP",
                  fix: "FIX THE MISTAKE",
                  choice: "CHOOSE AN OPTION",
                  free: "FREE RESPONSE",
                }[task.type]
              }
            </span>
            {task.topic && <p className="helper">{task.topic}</p>}
            <h2 ref={taskHeading} tabIndex={-1}>
              {task.prompt}
            </h2>
            {task.options.length ? (
              <fieldset disabled={busy || !!result}>
                <legend>Your answer</legend>
                {task.options.map((option, i) => (
                  <label className="option" key={i}>
                    <input
                      type="radio"
                      name="answer"
                      checked={answer === option}
                      onChange={() => setAnswer(option)}
                    />
                    {option}
                  </label>
                ))}
              </fieldset>
            ) : (
              <label>
                Your answer
                <textarea
                  ref={input}
                  rows={4}
                  className="resize-none"
                  maxLength={2000}
                  value={answer}
                  disabled={busy || !!result}
                  onChange={(e) => setAnswer(e.target.value)}
                  aria-describedby="practice-status"
                />
              </label>
            )}
            {result ? (
              <div
                className={`practice-result ${result.correct ? "success" : ""}`}
                role="status"
              >
                <strong>
                  {result.correct ? "Correct answer" : "Review this example"}
                </strong>
                <p>{result.feedback}</p>
                <small>Example answer</small>
                <p>{result.answer}</p>
                {remaining.length > 0 ? (
                  <Button
                    busy={busy}
                    onClick={() => void start("lesson", remaining[0].id)}
                    type="button"
                  >
                    Open next assigned exercise
                    <ArrowRight size={17} />
                  </Button>
                ) : (
                  <Button
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      setTask(null);
                      setResult(undefined);
                      setAnswer("");
                    }}
                    type="button"
                  >
                    Back to practice
                  </Button>
                )}
              </div>
            ) : (
              <Button busy={busy} type="submit">
                Check answer
                {task.checkCost > 0 && !data.wallet.legacyPremiumUntil
                  ? ` · ${task.checkCost} credits`
                  : ""}
                <Check size={17} />
              </Button>
            )}
          </form>
        )}
        <div id="practice-status" className="form-status" role="status">
          {error && <span className="error">{error}</span>}
        </div>
        <a className="text-link" href={TELEGRAM_BOT_URL}>
          Continue in Telegram
        </a>
      </section>
    </>
  );
}
function Progress({ data }: { data: AppData }) {
  const list = skills(data);
  const total = data.activity.reduce((n, a) => n + a.exercises, 0),
    correct = data.activity.reduce((n, a) => n + a.correct, 0);
  const days = Array.from({ length: 14 }, (_, i) => {
    const day = new Date(`${data.today}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() - 13 + i);
    const key = day.toISOString().slice(0, 10);
    return { day: key, xp: data.activity.find((a) => a.day === key)?.xp || 0 };
  });
  const max = Math.max(20, ...days.map((d) => d.xp));
  return (
    <>
      <Heading
        eyebrow="KEEP SHOWING UP. KEEP IMPROVING."
        title="Your English is growing."
      >
        Real results from your conversations and reviews.
      </Heading>
      <div className="stats-grid">
        <Stat
          icon={<Flame />}
          label="Longest streak"
          value={`${data.user.longestStreak}`}
          note="Consecutive practice days"
        />
        <Stat
          icon={<MessageCircle />}
          label="Messages"
          value={number(data.activity.reduce((n, a) => n + a.messages, 0))}
          note="Over 30 active days"
        />
        <Stat
          icon={<Check />}
          label="Exercises"
          value={number(total)}
          note="Over 30 active days"
        />
        <Stat
          icon={<TrendingUp />}
          label="Correct answers"
          value={total ? `${Math.round((correct / total) * 100)}%` : "—"}
          note="Over 30 active days"
        />
      </div>
      <section className="panel">
        <div className="section-heading">
          <h2>A little every day</h2>
          <span className="tag">14 DAYS · XP</span>
        </div>
        <div className="activity-chart">
          {days.map((d) => (
            <div className="chart-column" key={d.day}>
              <span>{d.xp}</span>
              <div className="bar-track">
                <div
                  className="bar"
                  style={{ height: `${(d.xp / max) * 100}%` }}
                />
              </div>
              <small>{d.day.slice(8)}</small>
              <span className="sr-only">
                {d.day}: {d.xp} XP
              </span>
            </div>
          ))}
        </div>
      </section>
      <section className="panel">
        <div className="section-heading">
          <h2>Topic mastery</h2>
          <span className="muted">Based on your reviews</span>
        </div>
        {list.length ? (
          list.map((s) => (
            <div className="skill-row" key={s.name}>
              <strong>{s.name}</strong>
              <div>
                <span>{s.mastery}%</span>
                <Meter value={s.mastery} label={s.name} />
              </div>
            </div>
          ))
        ) : (
          <Empty title="Start with a little practice">
            Your progress by topic will appear here after conversations and
            exercises.
          </Empty>
        )}
        <p className="helper">
          This estimates your progress in reviewing mistakes; it is not a CEFR
          assessment.
        </p>
      </section>
      <Link className="text-link" href="/profile">
        Learning settings <ArrowRight size={16} />
      </Link>
    </>
  );
}
