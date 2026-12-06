import { database } from "./db";
import { HttpError } from "./errors";
import { ensureWallet } from "./billing";
import { DAILY_AI_LIMIT } from "./pricing";
import { settingsSchema, type Settings } from "./schema";
import {
  assessmentIntroduction,
  introductoryLesson,
  isCafeAssessment,
  isLegacyWelcome,
} from "./curriculum";

const telegramLanguages: Record<string, string> = {
  ar: "Arabic",
  be: "Belarusian",
  bn: "Bengali",
  cs: "Czech",
  de: "German",
  en: "English",
  es: "Spanish",
  fa: "Persian",
  fr: "French",
  he: "Hebrew",
  hi: "Hindi",
  id: "Indonesian",
  it: "Italian",
  ja: "Japanese",
  kk: "Kazakh",
  ko: "Korean",
  ms: "Malay",
  nl: "Dutch",
  pl: "Polish",
  pt: "Portuguese",
  ro: "Romanian",
  ru: "Russian",
  sv: "Swedish",
  ta: "Tamil",
  te: "Telugu",
  th: "Thai",
  tr: "Turkish",
  uk: "Ukrainian",
  ur: "Urdu",
  uz: "Uzbek",
  vi: "Vietnamese",
  zh: "Chinese",
};

export function defaultSettings(languageCode?: string): Settings {
  const language = languageCode?.trim().toLowerCase().split(/[-_]/)[0];
  return {
    nativeLanguage:
      language && Object.hasOwn(telegramLanguages, language)
        ? telegramLanguages[language]
        : "Auto",
    englishLevel: "unknown",
    goal: "Speak confidently",
    interests: "",
    dailyGoal: 10,
    timezone: "UTC",
    replyMode: "text",
  };
}

export function knownNativeLanguage(text: string): string | null {
  const value = text
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "");
  const aliases: Record<string, string> = {
    ru: "Russian",
    uk: "Ukrainian",
    en: "English",
    русский: "Russian",
    "русский язык": "Russian",
    російська: "Russian",
    українська: "Ukrainian",
    "українська мова": "Ukrainian",
    украинский: "Ukrainian",
    английский: "English",
    англійська: "English",
    हिन्दी: "Hindi",
    हिंदी: "Hindi",
    хинди: "Hindi",
    español: "Spanish",
    français: "French",
    deutsch: "German",
    polski: "Polish",
    português: "Portuguese",
    italiano: "Italian",
    日本語: "Japanese",
    한국어: "Korean",
    中文: "Chinese",
    العربية: "Arabic",
    hinglish: "Hinglish",
  };
  if (Object.hasOwn(aliases, value)) return aliases[value];
  return (
    Object.values(telegramLanguages).find(
      (name) => name.toLowerCase() === value,
    ) || null
  );
}

// Lazily migrate accounts that stopped in the old questionnaire. A conditional
// write keeps a concurrently saved profile authoritative.
export async function initializeUserSettings(
  id: string,
  languageCode?: string,
) {
  const { users } = await database();
  let user = await users.findOne({ _id: id });
  if (!user) return null;
  if (
    user.lesson?.kind === "assessment" &&
    user.lesson.step === 0 &&
    (isLegacyWelcome(user.lesson.lastReply) ||
      (user.lesson.awaitingNativeLanguage &&
        (isCafeAssessment(user.lesson) ||
          user.lesson.plan.exercises[0]?.type !== "choice")))
  ) {
    await users.updateOne(
      {
        _id: id,
        "lesson.id": user.lesson.id,
        "lesson.revision": user.lesson.revision,
      },
      {
        $set: {
          "lesson.lastReply": assessmentIntroduction,
          "lesson.plan": introductoryLesson(),
          "lesson.awaitingNativeLanguage": true,
        },
        $inc: { "lesson.revision": 1 },
      },
    );
    user = (await users.findOne({ _id: id })) || user;
  }
  if (user.settings?.replyMode && !user.bot?.draft) return user;
  if (!user.settings) {
    const settings = defaultSettings(languageCode);
    const draft = user.bot?.draft;
    if (draft?.version === 4) {
      const language = settingsSchema.shape.nativeLanguage.safeParse(
        draft.settings.nativeLanguage,
      );
      if (language.success) settings.nativeLanguage = language.data;
      const goal = settingsSchema.shape.goal.safeParse(draft.settings.goal);
      if (draft.step >= 2 && goal.success) settings.goal = goal.data;
      // v4 only stored replyMode after an explicit choice with displayed rates.
      if (
        draft.settings.replyMode === "text" ||
        draft.settings.replyMode === "voice"
      ) {
        settings.replyMode = draft.settings.replyMode;
        settings.voicePricingVersion = 1;
      }
    }
    await users.updateOne(
      { _id: id, settings: null },
      {
        $set: {
          settings,
          profileAutoInitialized: true,
          ...(user.bot ? { "bot.enabled": false } : {}),
        },
      },
    );
  } else if (!user.settings.replyMode) {
    await users.updateOne(
      { _id: id, "settings.replyMode": { $exists: false } },
      { $set: { "settings.replyMode": "text" } },
    );
  }
  if (user.bot?.draft)
    await users.updateOne(
      { _id: id, "bot.draft.revision": user.bot.draft.revision },
      { $unset: { "bot.draft": "" } },
    );
  return users.findOne({ _id: id });
}

export async function ensureUser(
  id: string,
  name: string,
  username?: string,
  languageCode?: string,
) {
  const { users } = await database();
  await users.updateOne(
    { _id: id },
    {
      $set: {
        username: username ?? null,
        ...(languageCode
          ? { telegramLanguage: languageCode.slice(0, 40) }
          : {}),
      },
      $setOnInsert: {
        name,
        // New accounts start in Hindi regardless of their Telegram locale.
        settings: defaultSettings("hi"),
        profileAutoInitialized: true,
        xp: 0,
        streak: 0,
        longestStreak: 0,
        lastActiveDay: null,
        createdAt: new Date(),
      },
    },
    { upsert: true },
  );
  await initializeUserSettings(id, languageCode);
  await ensureWallet(id);
  return id;
}
export async function rateLimit(userId: string) {
  const { limits } = await database();
  const key = `${userId}:${Math.floor(Date.now() / 86400000)}`;
  const item = await limits.findOneAndUpdate(
    { _id: key },
    { $inc: { count: 1 } },
    { upsert: true, returnDocument: "after" },
  );
  if ((item?.count || 0) > DAILY_AI_LIMIT)
    throw new HttpError(
      429,
      `You’ve reached today’s ${DAILY_AI_LIMIT} AI request limit. Come back tomorrow; your credits do not expire.`,
    );
}
