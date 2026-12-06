import { z } from "zod";
import { database } from "@engbot/core/db";
import { logEvent } from "@engbot/core/events";
import { ensureUser } from "@engbot/core/users";
import { learningGoals, readGoal } from "@engbot/core/goals";
import { HttpError } from "@engbot/core/errors";
import {
  analyze,
  lessonStarter,
  learningPlanReply,
  needsIntroductoryLesson,
  awaitingNativeLanguage,
  isLegacyWelcome,
} from "@engbot/core/learning";
import { notifyAdmins } from "@engbot/core/notifications";
import {
  settingsSchema,
  type BotReply,
  type LessonState,
  type User,
} from "@engbot/core/schema";
import { telegramCall, TelegramDeliveryError } from "./api";
import { sendBotReply, showVoiceText } from "./voice";
import { keyboardCommand } from "./keyboard";
import { translateTelegramMessage } from "@engbot/core/translations";
import {
  releaseVoiceTime,
  reserveVoiceTime,
  voiceUsageKey,
} from "./voice-quota";
import {
  transcribeVoice,
  validateVoice,
  type IncomingVoice,
} from "./transcription";
import {
  AccessError,
  hasPremium,
  ensureWallet,
  pointsOptionsReply,
  paidOperation,
  wantsVoice,
} from "@engbot/core/billing";
import {
  POINT_PACKS,
  PRICES,
  MAX_SPEECH_POINTS,
  pointsToUnits,
  audioUnits,
  formatPoints,
} from "@engbot/core/pricing";
import {
  acceptPayment,
  acceptRefund,
  sendPointsInvoice,
  validPayment,
} from "./payments";
const sender = z.object({
  id: z.number(),
  first_name: z.string(),
  username: z.string().optional(),
  language_code: z.string().optional(),
});
const chat = z.object({ id: z.number(), type: z.string() });
const invoiceDetails = z.object({
  currency: z.string(),
  total_amount: z.number().int(),
  invoice_payload: z.string(),
});
const paymentDetails = invoiceDetails.extend({
  telegram_payment_charge_id: z.string().min(1),
});
const updateSchema = z.object({
  update_id: z.number().int(),
  message: z
    .object({
      chat,
      from: sender.optional(),
      text: z.string().optional(),
      voice: z
        .object({
          file_id: z.string(),
          duration: z.number().nonnegative(),
          file_size: z.number().nonnegative().optional(),
        })
        .optional(),
      successful_payment: paymentDetails.optional(),
      refunded_payment: paymentDetails.optional(),
    })
    .optional(),
  pre_checkout_query: invoiceDetails
    .extend({
      id: z.string(),
      from: sender,
    })
    .optional(),
  callback_query: z
    .object({
      id: z.string(),
      from: sender,
      data: z.string().optional(),
      message: z.object({ chat, message_id: z.number() }).optional(),
    })
    .optional(),
});
const routes: Record<string, string> = {
  "/app": "/",
  "/practice": "/practice",
  "/mistakes": "/mistakes",
  "/words": "/vocabulary",
  "/progress": "/progress",
};

const pendingAdminNotifications = new Set<Promise<void>>();

export async function waitForAdminNotifications() {
  await Promise.all(pendingAdminNotifications);
}

function startTyping(chatId: number) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = async () => {
    await telegramCall("sendChatAction", {
      chat_id: chatId,
      action: "typing",
    }).catch(() => {});
    if (!stopped) {
      timer = setTimeout(() => void refresh(), 4000);
      timer.unref();
    }
  };
  void refresh();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

function settingsReply(user: User): BotReply {
  return {
    text: `Settings\n\nReply format: ${wantsVoice(user) ? "Voice" : "Text"}.\nExplanation language: ${user.settings?.nativeLanguage || "Auto"}.\nLesson reminders: ${user.bot?.enabled ? `${String(user.bot.hour ?? 19).padStart(2, "0")}:00 (${user.settings?.timezone || "UTC"})` : "Off"}.\n\nYour level and interests adapt as you practice.`,
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: "Reply format: text or voice",
            callback_data: "settings:speaking",
          },
        ],
        [{ text: "Explanation language", callback_data: "settings:language" }],
        [{ text: "Learning goal", callback_data: "settings:goal" }],
        [{ text: "Lesson reminders", callback_data: "settings:reminders" }],
        [{ text: "Continue lesson", callback_data: "lesson:continue" }],
      ],
    },
  };
}

function languageReply(user: User): BotReply {
  return {
    text: `Explanation and translation language: ${user.settings?.nativeLanguage || "Auto"}.\n\nAuto follows the language you use when asking for help; translations use your Telegram language. English exercises stay in English. Choose below, or send /language followed by a language name.`,
    reply_markup: {
      inline_keyboard: [
        ...[
          ["Auto", "Auto"],
          ["English", "English"],
          ["Hindi · हिन्दी", "Hindi"],
          ["Hinglish · Hindi + English", "Hinglish"],
          ["Ukrainian · Українська", "Ukrainian"],
        ].map(([label, value]) => [
          { text: label, callback_data: `settings:language:${value}` },
        ]),
        [{ text: "← Settings", callback_data: "settings:menu" }],
      ],
    },
  };
}

function remindersReply(user: User, prefix = ""): BotReply {
  const timezone = user.settings?.timezone || "UTC";
  return {
    text: `${prefix}Lesson reminders are ${user.bot?.enabled ? "on" : "off"}.\n\nChoose a daily time in ${timezone}. To change your time zone, send /timezone followed by its name, for example: /timezone Europe/Kyiv.\n\nReminders arrive as text messages. You can turn them off anytime with /pause.`,
    reply_markup: {
      inline_keyboard: [
        ...[9, 13, 19].map((hour) => [
          {
            text: `${String(hour).padStart(2, "0")}:00 · ${timezone}`,
            callback_data: `settings:reminder:${hour}`,
          },
        ]),
        [
          {
            text: "Turn reminders off",
            callback_data: "settings:reminder:off",
          },
        ],
        [{ text: "← Settings", callback_data: "settings:menu" }],
      ],
    },
  };
}

function assessmentButtons(lesson: LessonState | undefined) {
  if (lesson?.kind !== "assessment" || lesson.completedAt) return [];
  const prefix = `intro:${lesson.id}:${lesson.revision}:`;
  const button = (label: string, value: string, key: string) => ({
    text: label,
    value,
    callback_data: prefix + key,
  });
  if (lesson.awaitingNativeLanguage)
    return [
      [button("हिन्दी", "Hindi", "hi"), button("Hinglish", "Hinglish", "mix")],
      [
        button("Українська", "Ukrainian", "uk"),
        button("English", "English", "en"),
      ],
    ];
  if (lesson.awaitingGoal)
    return learningGoals.map((goal, index) => [
      button(goal, goal, `g${index}`),
    ]);
  const exercise = lesson.plan.exercises[lesson.step];
  return [
    ...exercise.options.map((option, index) => [
      button(option, option, String(index)),
    ]),
    [button("Skip", "skip", "skip")],
  ];
}

async function lessonReply(
  user: User,
  id: string,
  newLesson = false,
): Promise<BotReply> {
  const text = await lessonStarter(user, `telegram:lesson:${id}`, {
    newLesson,
  });
  return {
    // Starting or resuming is always text. Voice applies to exercise replies.
    voice: false,
    translatable: true,
    text,
  };
}

async function makeReply(
  user: User,
  id: string,
  command?: string,
  text?: string,
  callback?: string,
  voice?: IncomingVoice,
): Promise<BotReply> {
  const db = await database();
  if (callback === "nav:balance") command = "/balance";
  if (callback === "nav:settings") command = "/settings";
  const argument = text?.replace(/^\S+\s*/, "").trim();
  if (
    command === "/goal" ||
    callback === "settings:goal" ||
    callback?.startsWith("goal:")
  ) {
    const choice = callback?.startsWith("goal:")
      ? learningGoals.find((_, index) => callback === `goal:${index}`)
      : argument;
    const currentGoal = user.settings!.goal;
    const preference = choice && readGoal(choice, currentGoal);
    if (!choice || !preference) {
      return {
        text: `Current goal: ${currentGoal}${user.settings?.practiceSituation ? `\nPractice focus: ${user.settings.practiceSituation}` : ""}\n\nChoose a goal below or send /goal followed by a situation or phrase (up to 200 characters). For example: /goal I need to reschedule a client call.`,
        reply_markup: {
          inline_keyboard: learningGoals.map((goal, index) => [
            { text: goal, callback_data: `goal:${index}` },
          ]),
        },
      };
    }
    if (user.lesson?.awaitingGoal) {
      const result = await analyze(user, choice, `telegram:${id}`, false, user.lesson);
      return { text: result.reply, translatable: true, voice: false };
    }
    await db.users.updateOne(
      { _id: user._id },
      {
        $set: {
          "settings.goal": preference.goal,
          "settings.practiceSituation": preference.practiceSituation,
        },
      },
    );
    return {
      text: `Practice goal saved: ${preference.practiceSituation || preference.goal}\n\nYour next lessons will use this context. Send /start to continue.`,
    };
  }
  if (command === "/plan" || command === "/lessons_plan")
    return {
      text: await learningPlanReply(user),
      translatable: true,
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "View full plan",
              web_app: { url: new URL("/practice", process.env.APP_URL).href },
            },
          ],
        ],
      },
    };
  if (command === "/paysupport") {
    return {
      text: "For payment help, send /paysupport followed by a description of the issue and your Telegram payment receipt ID. Never send card details or passwords.",
    };
  }
  if (
    ["/balance", "/buy", "/premium"].includes(command || "") ||
    (command === "/start" &&
      ["balance", "premium"].includes(text?.split(/\s+/)[1] || "")) ||
    callback?.startsWith("premium:buy")
  ) {
    const current = await ensureWallet(user._id);
    return pointsOptionsReply(
      `Available balance: ${formatPoints(current.balanceUnits || 0)} credits.` +
        (hasPremium(current)
          ? `\nYour previously purchased access is included until ${current.premiumUntil!.toISOString().slice(0, 10)} (UTC). Credits are saved until it ends.`
          : ""),
    );
  }
  const startPack = command === "/start" ? text?.split(/\s+/)[1] : undefined;
  if (callback?.startsWith("points:buy:") || startPack?.startsWith("points_")) {
    const pack = POINT_PACKS.find(
      (pack) =>
        callback === `points:buy:${pack.stars}` ||
        startPack === `points_${pack.stars}`,
    );
    if (!pack) return pointsOptionsReply();
    await sendPointsInvoice(user._id, user.bot!.chatId, pack.stars);
    return {
      text: `Pay the invoice above to add ${pack.points.toLocaleString("en-US")} credits. This is a one-time top-up with no expiry or automatic renewal.`,
    };
  }
  if (
    command === "/voice" ||
    command === "/speaking" ||
    callback === "settings:speaking" ||
    callback?.startsWith("voice:play:")
  )
    return {
      text: `Reply format\n\nCurrent default: ${wantsVoice(user) ? "Voice" : "Text"}. Choose how I reply to your exercise answers, whether you write or send voice.\n\nText with feedback: ${PRICES.text} credits per reply. Voice adds ${PRICES.speech} credits/minute, billed per started second. Each spoken reply reserves up to ${MAX_SPEECH_POINTS} extra credits; unused credits are returned. Show text under a voice reply is free. Your incoming voice adds ${PRICES.transcription} credits/minute in either mode.`,
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: `Text · ${PRICES.text} credits`,
              callback_data: "mode:text",
            },
          ],
          [
            {
              text: `Enable voice · +${PRICES.speech} credits/min`,
              callback_data: "mode:voice",
            },
          ],
          [{ text: "← Settings", callback_data: "settings:menu" }],
        ],
      },
    };
  if (
    command === "/text" ||
    callback === "mode:text" ||
    callback === "mode:voice"
  ) {
    const mode = callback === "mode:voice" ? "voice" : "text";
    await db.users.updateOne(
      { _id: user._id },
      {
        $set: {
          "settings.replyMode": mode,
          "settings.voicePricingVersion": 1,
        },
      },
    );
    return {
      text:
        mode === "text"
          ? "Reply format saved: Text. Change this in /settings → Reply format."
          : "Reply format saved: Voice. Tap Show text under a voice message to read it. Change this in /settings → Reply format.",
    };
  }
  if (command === "/pause" || callback === "settings:reminder:off") {
    await db.users.updateOne(
      { _id: user._id },
      { $set: { "bot.enabled": false } },
    );
    return {
      text: "Lesson reminders are off. Your lesson is saved — send /start to continue anytime. Use /resume to choose a reminder time.",
    };
  }
  if (
    command === "/settings" ||
    callback === "settings:menu" ||
    callback === "settings:profile"
  )
    return settingsReply(user);
  if (
    callback === "settings:language" ||
    callback === "settings:language:Russian" ||
    (command === "/language" && !argument)
  )
    return languageReply(user);
  if (callback?.startsWith("settings:language:") || command === "/language") {
    const language = callback?.slice("settings:language:".length) ?? argument;
    const parsed = settingsSchema.shape.nativeLanguage.safeParse(language);
    if (!parsed.success)
      return {
        text: "Use a language name between 2 and 40 characters, for example /language Hindi. Send /settings to choose from a list.",
      };
    if (awaitingNativeLanguage(user) && parsed.data.toLowerCase() !== "auto") {
      const result = await analyze(
        user,
        parsed.data,
        `telegram:${id}`,
        false,
        user.lesson,
      );
      return { text: result.reply, voice: false, translatable: true };
    }
    await db.users.updateOne(
      { _id: user._id },
      { $set: { "settings.nativeLanguage": parsed.data } },
    );
    return {
      text: `Explanation language saved: ${parsed.data}. Send /start to continue your lesson.`,
    };
  }
  if (command === "/resume" || callback === "settings:reminders")
    return remindersReply(user);
  if (command === "/timezone") {
    const parsed = settingsSchema.shape.timezone.safeParse(argument);
    if (!parsed.success)
      return {
        text: "Send a valid time zone, for example /timezone Europe/Kyiv, /timezone Asia/Kolkata or /timezone America/New_York.",
      };
    await db.users.updateOne(
      { _id: user._id },
      { $set: { "settings.timezone": parsed.data } },
    );
    return remindersReply(
      { ...user, settings: { ...user.settings!, timezone: parsed.data } },
      `Time zone saved: ${parsed.data}.\n\n`,
    );
  }
  if (callback?.startsWith("settings:reminder:")) {
    const selected = callback.slice("settings:reminder:".length);
    if (!["9", "13", "19"].includes(selected)) return remindersReply(user);
    const hour = Number(selected);
    await db.users.updateOne(
      { _id: user._id },
      { $set: { "bot.enabled": true, "bot.hour": hour } },
    );
    return {
      text: `I’ll remind you to continue your lesson every day at ${String(hour).padStart(2, "0")}:00 (${user.settings!.timezone}). Use /pause to turn them off or /settings to change the time.`,
    };
  }
  if (callback?.startsWith("ob:") || callback === "lesson:continue")
    return lessonReply(user, id);
  let expectedLesson: Pick<LessonState, "id" | "revision"> | undefined;
  if (callback?.startsWith("intro:")) {
    const action = assessmentButtons(user.lesson)
      .flat()
      .find((item) => item.callback_data === callback);
    if (action) {
      text = action.value;
      expectedLesson = user.lesson;
    } else {
      // Delivery may retry after the answer committed but before the payload was saved.
      const saved = await db.messages.findOne({
        _id: `${user._id}:telegram:${id}`,
      });
      if (!saved && callback.endsWith(":hint")) return lessonReply(user, id);
      if (!saved)
        return {
          text: "That question has moved on. Send /start to see where you left off.",
        };
      text = saved.text;
    }
    callback = undefined;
  }
  if (callback !== undefined)
    return {
      text: "This button is no longer active. Send /start to continue your lesson or /settings to change your preferences.",
    };
  if (command && routes[command]) {
    return {
      text: "This section is available in the app.",
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "Open section",
              web_app: {
                url: new URL(routes[command], process.env.APP_URL).href,
              },
            },
          ],
        ],
      },
    };
  }
  if (command && !["/start", "/lesson", "/topic"].includes(command)) {
    return {
      text: `/start — continue your lesson\n/goal — choose a learning goal or describe a situation\n/plan — your personal lesson plan\n/lessons_plan — view your lesson plan\n/lesson — next lesson\n/topic — same as /lesson\n/balance — balance and credits packs\n/settings — reply format, language and reminders\n/pause — turn off lesson reminders\n/resume — choose a reminder time\n/paysupport — payment help\n/app — open the app\n\nAnswer the exercise, or ask me to explain it more simply.`,
    };
  }
  if (!command) {
    let result;
    if (voice) {
      validateVoice(voice);
      const seconds = Math.max(1, voice.duration);
      const quotaKey = voiceUsageKey(user);
      const voiceRequest = `incoming:${id}`;
      result = await paidOperation(
        user._id,
        `voice-message:${id}`,
        "voice_message",
        audioUnits("transcription", seconds) +
          pointsToUnits(
            needsIntroductoryLesson(user) || awaitingNativeLanguage(user) || user.lesson?.awaitingGoal
              ? 0
              : PRICES.text,
          ),
        async () => {
          if (
            hasPremium(user) &&
            !(await reserveVoiceTime(quotaKey, voiceRequest, seconds))
          )
            throw new HttpError(
              429,
              "Your included daily voice allowance is used. Send text to continue your lesson.",
            );
          try {
            const saved = await db.updates.findOne({ _id: id });
            let transcript = saved?.transcription;
            if (!transcript) {
              transcript = await transcribeVoice(voice);
              await db.updates.updateOne(
                { _id: id },
                { $set: { transcription: transcript } },
              );
            }
            if (transcript.length > 3000)
              throw new HttpError(
                400,
                "Please send a shorter voice message. No credits were charged.",
              );
            return await analyze(user, transcript, `telegram:${id}`, true);
          } catch (error) {
            if (hasPremium(user))
              await releaseVoiceTime(quotaKey, voiceRequest);
            throw error;
          }
        },
      );
    } else {
      if (!text)
        return {
          text: "Send your exercise answer as text or voice, or /start to see your current lesson. Send /balance for prices.",
        };
      if (text.length > 3000)
        return {
          text: "Split your message into parts of up to 3,000 characters so I can reply to each one.",
        };
      result = await analyze(
        user,
        text,
        `telegram:${id}`,
        false,
        expectedLesson,
      );
    }
    return {
      // Setup and lesson openings stay text, including replayed language answers.
      voice: !!result.learnerProfile && wantsVoice(user),
      translatable: true,
      text: result.reply,
      ...(result.practiceAssigned ||
      (result.lesson?.kind === "assessment" && result.lesson.completed)
        ? {
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: result.practiceAssigned
                      ? "Open your exercise"
                      : "View your lesson plan",
                    web_app: {
                      url: new URL(
                        result.practiceAssigned
                          ? `/practice?source=lesson&id=${result.practiceAssigned.id}`
                          : "/practice",
                        process.env.APP_URL,
                      ).href,
                    },
                  },
                ],
              ],
            },
          }
        : {}),
    };
  }
  return lessonReply(
    user,
    id,
    command === "/lesson" ||
      command === "/topic" ||
      (command === "/start" && argument === "lesson"),
  );
}

export async function telegramUpdate(body: unknown) {
  const update = updateSchema.parse(body);
  if (update.pre_checkout_query) {
    const query = update.pre_checkout_query;
    const ok = validPayment(String(query.from.id), query);
    await telegramCall(
      "answerPreCheckoutQuery",
      {
        pre_checkout_query_id: query.id,
        ok,
        ...(!ok
          ? {
              error_message:
                "This invoice is no longer available. Send /balance to get a credits invoice.",
            }
          : {}),
      },
      5000,
    );
    return;
  }
  const callback = update.callback_query;
  const target = callback?.message?.chat || update.message?.chat;
  const refunded = update.message?.refunded_payment;
  const payment = refunded ?? update.message?.successful_payment;
  // Payment service messages belong to the private chat. The payment handler
  // separately verifies the owner against the invoice or recorded charge.
  const from =
    payment && target?.type === "private"
      ? { id: target.id, first_name: "Telegram user", username: undefined }
      : callback?.from || update.message?.from;
  if (!target || !from || target.type !== "private" || target.id !== from.id)
    return;
  if (callback)
    await telegramCall("answerCallbackQuery", {
      callback_query_id: callback.id,
    }).catch(() => {});
  const db = await database();
  const id = String(update.update_id);
  const old = await db.updates.findOne({ _id: id });
  if (old?.status === "sent") return;
  const leaseUntil = new Date(Date.now() + 300000);
  if (!old) {
    try {
      await db.updates.insertOne({ _id: id, status: "processing", leaseUntil });
    } catch (error) {
      if ((error as { code?: number }).code === 11000)
        throw new HttpError(503, "Your message is still being processed.");
      throw error;
    }
  } else {
    const claim = await db.updates.updateOne(
      {
        _id: id,
        status: { $ne: "sent" },
        $or: [
          { leaseUntil: { $lte: new Date() } },
          { leaseUntil: { $exists: false } },
        ],
      },
      { $set: { status: "processing", leaseUntil } },
    );
    if (!claim.modifiedCount)
      throw new HttpError(503, "Your message is still being processed.");
  }
  const stopTyping = payment ? undefined : startTyping(target.id);
  try {
    if (payment) {
      const userId = String(target.id);
      let receipt: BotReply;
      try {
        receipt = refunded
          ? await acceptRefund(userId, payment)
          : await acceptPayment(userId, payment);
      } catch (error) {
        if (!(error instanceof HttpError) || ![400, 409].includes(error.status))
          throw error;
        console.error("Telegram payment could not be matched", {
          updateId: update.update_id,
        });
        receipt = { text: error.message };
      }
      try {
        await sendBotReply(target.id, receipt, `telegram:${id}`);
      } catch (error) {
        if (!(error instanceof TelegramDeliveryError) || error.code !== 400)
          throw error;
        console.error("Telegram rejected payment receipt delivery", {
          updateId: update.update_id,
        });
      }
      await db.updates.updateOne(
        { _id: id },
        { $set: { status: "sent" }, $unset: { leaseUntil: "" } },
      );
      return;
    }
    // Reading an existing transcript bypasses lesson generation and billing.
    if (callback?.message && callback.data?.startsWith("voice:text:")) {
      await showVoiceText(
        target.id,
        callback.message.message_id,
        callback.data,
      );
      await db.updates.updateOne(
        { _id: id },
        { $set: { status: "sent" }, $unset: { leaseUntil: "" } },
      );
      return;
    }
    const text = update.message?.text;
    const command =
      keyboardCommand(text) ||
      (text?.startsWith("/") ? text.split(/\s/)[0].split("@")[0] : undefined);
    const obsoletePayload =
      old?.payload?.reply_markup?.inline_keyboard.some((row) =>
        row.some((button) => button.callback_data?.startsWith("ob:")),
      ) ||
      !!old?.payload?.introText ||
      (!!old?.payload?.text && isLegacyWelcome(old.payload.text));
    const unfinishedOnboarding =
      !command &&
      !callback &&
      !!(
        await db.users.findOne(
          { _id: String(from.id) },
          { projection: { "bot.draft": 1 } },
        )
      )?.bot?.draft;
    const resumeLesson =
      old?.startConversation || obsoletePayload || unfinishedOnboarding;
    // Preserve recovery across retries before ensureUser migrates the old draft.
    // An answer to the retired questionnaire must not be graded as an exercise.
    if (resumeLesson && !old?.startConversation)
      await db.updates.updateOne(
        { _id: id },
        { $set: { startConversation: true } },
      );
    const uid = await ensureUser(
      String(from.id),
      from.first_name,
      from.username,
      callback?.from.language_code || update.message?.from?.language_code,
    );
    await db.users.updateOne(
      { _id: uid },
      { $set: { "bot.chatId": target.id, "bot.lastContactAt": new Date() } },
    );
    const user = (await db.users.findOne({ _id: uid }))!;
    // LOGGING: /start is deduplicated by the Telegram update ID.
    if (command === "/start")
      await logEvent({
        _id: `bot:start:${id}`,
        event: "bot_start",
        source: "Telegram Bot",
        userId: uid,
      });
    if (update.message) {
      const notification = notifyAdmins({
        id: `telegram:${id}:message`,
        event:
          command === "/start"
            ? "🤖 Started the bot (/start)"
            : "💬 Message sent to the bot",
        source: "Telegram Bot",
        user,
        details: `✉️ Message: ${text || (update.message.voice ? "[Voice message]" : "[Non-text message]")}`,
      }).catch(() => {
        console.error("Admin notification failed");
      });
      pendingAdminNotifications.add(notification);
      void notification.then(() => {
        pendingAdminNotifications.delete(notification);
      });
    }
    let payload = obsoletePayload ? undefined : old?.payload;
    if (!payload) {
      try {
        if (callback?.message && callback.data?.startsWith("translate:")) {
          const translation = await translateTelegramMessage(
            user,
            callback.data.slice("translate:".length),
          );
          payload = {
            text: `Translation (${translation.language})\n\n${translation.text}`,
            voice: false,
            replyToMessageId: callback.message.message_id,
          };
        } else
          payload = resumeLesson
            ? await lessonReply(user, id)
            : await makeReply(
                user,
                id,
                command,
                text,
                callback ? callback.data || "" : undefined,
                update.message?.voice,
              );
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        payload =
          error instanceof AccessError
            ? pointsOptionsReply(error.message)
            : {
                text: `${error.message}\n\n${callback?.data?.startsWith("translate:") ? "Tap Show translation on the original message to try again." : "Use /start to return to your lesson."}`,
              };
      }
      if (payload.translatable && !payload.reply_markup) {
        const current = await db.users.findOne(
          { _id: uid },
          { projection: { lesson: 1 } },
        );
        if (current?.lesson?.lastReply === payload.text) {
          if (current.lesson.awaitingNativeLanguage) payload.translatable = false;
          const buttons = assessmentButtons(current.lesson);
          if (buttons.length)
            payload.reply_markup = {
              inline_keyboard: buttons.map((row) =>
                row.map(({ text, callback_data }) => ({ text, callback_data })),
              ),
            };
        }
      }
      await db.updates.updateOne(
        { _id: id },
        { $set: { status: "ready", payload } },
      );
    }
    await sendBotReply(target.id, payload, `telegram:${id}`);
    stopTyping?.();
    await db.starters.updateOne(
      { _id: `telegram:lesson:${id}` },
      { $set: { sentAt: new Date() } },
    );
    await db.updates.updateOne(
      { _id: id },
      { $set: { status: "sent" }, $unset: { leaseUntil: "" } },
    );
    if (
      callback?.message &&
      !callback.data?.startsWith("translate:") &&
      !callback.data?.startsWith("intro:") &&
      !callback.data?.startsWith("nav:") &&
      !callback.data?.startsWith("points:buy:") &&
      callback.data !== "premium:buy" &&
      !callback.data?.startsWith("premium:buy:")
    )
      await telegramCall("editMessageReplyMarkup", {
        chat_id: target.id,
        message_id: callback.message.message_id,
        reply_markup: { inline_keyboard: [] },
      }).catch(() => {});
  } catch (error) {
    if (error instanceof TelegramDeliveryError && error.code === 403) {
      await db.users.updateOne(
        { _id: String(from.id) },
        { $set: { "bot.enabled": false } },
      );
      await db.updates.updateOne(
        { _id: id },
        { $set: { status: "sent" }, $unset: { leaseUntil: "" } },
      );
      return;
    }
    await db.updates.updateOne(
      { _id: id },
      { $set: { status: "retry" }, $unset: { leaseUntil: "" } },
    );
    throw error instanceof HttpError ||
      (payment && error instanceof TelegramDeliveryError)
      ? error
      : new HttpError(502, "Could not process the Telegram message.");
  } finally {
    stopTyping?.();
  }
}
