import { createHash, randomUUID } from "node:crypto";
import { ai } from "./ai";
import { database } from "./db";
import { HttpError } from "./errors";
import { defaultSettings, rateLimit } from "./users";
import { usageContext } from "./usage";
import type { MessageTranslation, User } from "./schema";

const key = (...values: string[]) =>
  createHash("sha256").update(JSON.stringify(values)).digest("hex");
const ignoreConcurrentInsert = (error: unknown) => {
  if ((error as { code?: number }).code !== 11000) throw error;
};

// Only server-owned messages can become Telegram translation targets.
export async function saveTranslationSource(userId: string, text: string) {
  const db = await database();
  const id = key(userId, text).slice(0, 32);
  await db.translationSources
    .updateOne(
      { _id: id, userId },
      { $setOnInsert: { text, createdAt: new Date() } },
      { upsert: true },
    )
    .catch(ignoreConcurrentInsert);
  return id;
}

function translationLanguage(user: User) {
  const selected = user.settings?.nativeLanguage?.trim();
  const language =
    selected && selected.toLowerCase() !== "auto"
      ? selected
      : defaultSettings(user.telegramLanguage).nativeLanguage;
  if (language === "Auto")
    throw new HttpError(
      400,
      "Choose your language in Settings → Explanation language, then tap Show translation again.",
    );
  return language;
}

async function translate(
  user: User,
  text: string,
): Promise<MessageTranslation> {
  if (!text.trim() || text.length > 8000)
    throw new HttpError(400, "This message cannot be translated.");
  const language = translationLanguage(user);
  const id = key(
    "message-translation-v1",
    user._id,
    language.toLowerCase(),
    text,
  );
  const db = await database();
  const cached = await db.translations.findOne({ _id: id, userId: user._id });
  if (cached?.translation) return { text: cached.translation, language };

  // An expired lease can be reclaimed after a crash; repeated button clicks share the cache.
  await db.translations
    .updateOne(
      { _id: id, userId: user._id },
      { $setOnInsert: { language, createdAt: new Date() } },
      { upsert: true },
    )
    .catch(ignoreConcurrentInsert);
  const owner = randomUUID();
  const claim = await db.translations.updateOne(
    {
      _id: id,
      userId: user._id,
      translation: { $exists: false },
      $or: [
        { leaseUntil: { $exists: false } },
        { leaseUntil: { $lte: new Date() } },
      ],
    },
    { $set: { owner, leaseUntil: new Date(Date.now() + 120000) } },
  );
  if (!claim.modifiedCount) {
    const ready = await db.translations.findOne({ _id: id, userId: user._id });
    if (ready?.translation) return { text: ready.translation, language };
    throw new HttpError(
      409,
      "This translation is being prepared. Try again shortly.",
    );
  }
  try {
    await rateLimit(user._id);
    const result = await usageContext.run(
      { userId: user._id, operationId: `translation:${id}` },
      () => ai.translateMessage(text, language),
    );
    const saved = await db.translations.updateOne(
      { _id: id, userId: user._id, owner },
      {
        $set: { translation: result.text },
        $unset: { owner: "", leaseUntil: "" },
      },
    );
    if (!saved.matchedCount)
      throw new HttpError(409, "Please retry to open the saved translation.");
    return { text: result.text, language };
  } catch (error) {
    await db.translations.updateOne(
      { _id: id, userId: user._id, owner },
      { $unset: { owner: "", leaseUntil: "" } },
    );
    throw error;
  }
}

export async function translateTelegramMessage(user: User, id: string) {
  const source = /^[a-f0-9]{32}$/.test(id)
    ? await (
        await database()
      ).translationSources.findOne({ _id: id, userId: user._id })
    : null;
  if (!source)
    throw new HttpError(
      404,
      "This message is no longer available for translation.",
    );
  return translate(user, source.text);
}
