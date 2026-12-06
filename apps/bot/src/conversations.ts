import { setTimeout as delay } from "node:timers/promises";
import { database } from "@engbot/core/db";
import { dayKey } from "@engbot/core/learning";
import { TelegramDeliveryError } from "./api";
import { sendBotReply } from "./voice";
export async function runConversations(signal: AbortSignal) {
  while (!signal.aborted) {
    try {
      const db = await database();
      const now = new Date();
      const inactiveBefore = new Date(now.getTime() - 60 * 60 * 1000);
      const eligible = {
        "bot.enabled": true,
        "bot.chatId": { $exists: true },
        settings: { $ne: null },
        "bot.lastContactAt": { $lte: inactiveBefore },
        $or: [
          { "bot.leaseUntil": { $exists: false } },
          { "bot.leaseUntil": { $lte: now } },
        ],
      };
      const cursor = db.users.find(eligible);
      try {
        for await (const user of cursor) {
          if (signal.aborted) break;
          const settings = user.settings!;
          const day = dayKey(now, settings.timezone);
          const hour = Number(
            new Intl.DateTimeFormat("en-GB", {
              timeZone: settings.timezone,
              hour: "2-digit",
              hourCycle: "h23",
            }).format(now),
          );
          if (
            hour !== (user.bot?.hour ?? 19) ||
            user.bot?.lastPromptDay === day
          )
            continue;
          const leaseUntil = new Date(Date.now() + 120000);
          const claim = await db.users.updateOne(
            { ...eligible, _id: user._id, "bot.lastPromptDay": { $ne: day } },
            { $set: { "bot.leaseUntil": leaseUntil } },
          );
          if (!claim.modifiedCount) continue;
          try {
            const id = `daily:${user._id}:${day}`;
            const text =
              user.lesson && !user.lesson.completedAt
                ? `Your lesson “${user.lesson.plan.title}” is saved. Have a moment to finish the next exercise? Send /start to continue.\n\n/pause turns reminders off.`
                : `Ready for a short English lesson? We’ll look at one useful idea, then practice it together. Send /start to pick up where you left off.\n\n/pause turns reminders off.`;
            if (signal.aborted) break;
            // Recheck activity and preferences before delivery. Reserve the day before
            // delivery: an ambiguous network timeout must not trigger duplicate nudges.
            const reserved = await db.users.updateOne(
              {
                _id: user._id,
                "bot.enabled": true,
                "bot.lastContactAt": { $lte: inactiveBefore },
                "bot.leaseUntil": leaseUntil,
                "bot.hour": user.bot?.hour ?? 19,
                "settings.timezone": settings.timezone,
              },
              { $set: { "bot.lastPromptDay": day } },
            );
            if (!reserved.modifiedCount) continue;
            await sendBotReply(
              user.bot!.chatId,
              {
                text,
                voice: false,
                reply_markup: {
                  inline_keyboard: [
                    [
                      {
                        text: "Continue lesson",
                        callback_data: "lesson:continue",
                      },
                    ],
                  ],
                },
              },
              id,
            );
            await db.starters.updateOne(
              { _id: id },
              {
                $set: { sentAt: new Date() },
                $setOnInsert: { userId: user._id, text, createdAt: new Date() },
              },
              { upsert: true },
            );
          } catch (error) {
            if (error instanceof TelegramDeliveryError && error.code === 403) {
              await db.users.updateOne(
                { _id: user._id },
                { $set: { "bot.enabled": false } },
              );
            } else if (
              error instanceof TelegramDeliveryError &&
              error.code === 429
            ) {
              await db.users.updateOne(
                { _id: user._id },
                { $unset: { "bot.lastPromptDay": "" } },
              );
              await delay(error.retryAfter * 1000, undefined, { signal }).catch(
                () => {},
              );
            }
            console.error("Scheduled conversation failed", {
              code:
                error instanceof TelegramDeliveryError
                  ? error.code
                  : "generation_or_network",
            });
          } finally {
            // Keep the lease briefly after failures to avoid rapid AI retries.
            await db.users.updateOne(
              { _id: user._id, "bot.leaseUntil": leaseUntil },
              { $set: { "bot.leaseUntil": new Date(Date.now() + 5 * 60000) } },
            );
          }
          await delay(1000, undefined, { signal }).catch(() => {});
        }
      } finally {
        await cursor.close();
      }
    } catch {
      console.error("Scheduled conversations unavailable; retrying later");
    }
    await delay(60000, undefined, { signal }).catch(() => {});
  }
}
