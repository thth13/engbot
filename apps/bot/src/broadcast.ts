import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { closeDatabase, database } from "@engbot/core/db";
import { telegramCall, TelegramDeliveryError } from "./api";

const campaign = "lessons-practice-pay-as-you-go";
const announcement = `✨ English Coach just got an update!

📚 Learn with short lessons in Telegram and follow a personal plan based on your answers.

✍️ Practise what you learn with exercises and feedback in the Mini App.

⭐ With pay as you go, you can top up credits with Telegram Stars and use them whenever you practise. There’s no subscription, and your credits don’t expire. Use /balance to see your credits.

Tap below to start or pick up where you left off.`;
const button = { text: "Continue learning", callback_data: "lesson:continue" };

async function deliver(chatId: number) {
  for (let attempt = 1; ; attempt++) {
    try {
      await telegramCall("sendMessage", {
        chat_id: chatId,
        text: announcement,
        reply_markup: { inline_keyboard: [[button]] },
      });
      return "sent" as const;
    } catch (error) {
      if (!(error instanceof TelegramDeliveryError)) throw error;
      if (
        error.code === 403 ||
        (error.code === 400 && /chat not found/i.test(error.description ?? ""))
      )
        return "unreachable" as const;
      if (error.code !== 429 || attempt === 3) throw error;
      await delay(Math.max(1, error.retryAfter) * 1000);
    }
  }
}

async function broadcast() {
  const { values } = parseArgs({
    options: {
      send: { type: "boolean" },
      "chat-id": { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log("npm run telegram:broadcast [-- [--send] [--chat-id ID]]");
    return;
  }
  const chatId =
    values["chat-id"] === undefined ? undefined : Number(values["chat-id"]);
  if (chatId !== undefined && (!Number.isSafeInteger(chatId) || chatId <= 0))
    throw new Error("--chat-id must be a positive Telegram private chat ID.");
  if (!process.env.TELEGRAM_BOT_TOKEN)
    throw new Error(
      "Set TELEGRAM_BOT_TOKEN to the bot that will send the update.",
    );

  const bot: { id: number; username: string } = await telegramCall("getMe", {});
  const { users, broadcastDeliveries } = await database();
  const audience = { "bot.chatId": chatId ?? { $gt: 0 } };
  const count = await users.countDocuments(audience);

  console.log(`${values.send ? "Sending" : "Preview"} via @${bot.username}`);
  console.log(`Campaign ${campaign} · ${count} matching chats\n`);
  console.log(`${announcement}\n\n[${button.text}]\n`);
  if (chatId !== undefined && count === 0)
    throw new Error(
      "This chat is absent from the bot's user database. Open /start first.",
    );
  if (!values.send) return;

  const totals = { sent: 0, unreachable: 0, alreadyHandled: 0, pending: 0 };
  const recipients = users.find(audience, { projection: { "bot.chatId": 1 } });
  try {
    for await (const user of recipients) {
      const recipient = user.bot?.chatId;
      if (recipient === undefined) continue;
      const id = `${bot.id}:${campaign}:${recipient}`;
      try {
        await broadcastDeliveries.insertOne({
          _id: id,
          status: "pending",
          updatedAt: new Date(),
        });
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
        const previous = await broadcastDeliveries.findOne({ _id: id });
        if (previous?.status === "pending") totals.pending++;
        else totals.alreadyHandled++;
        continue;
      }
      totals.pending++;

      let status: Awaited<ReturnType<typeof deliver>>;
      try {
        status = await deliver(recipient);
      } catch (error) {
        // Only an explicit rejection confirms Telegram did not deliver it.
        if (
          error instanceof TelegramDeliveryError &&
          error.code >= 400 &&
          error.code < 500
        ) {
          await broadcastDeliveries.deleteOne({ _id: id });
          totals.pending--;
        }
        throw error;
      }
      await broadcastDeliveries.updateOne(
        { _id: id },
        { $set: { status, updatedAt: new Date() } },
      );
      totals.pending--;
      totals[status]++;
      await delay(100);
    }
  } finally {
    console.log(
      `Sent ${totals.sent} · unreachable ${totals.unreachable} · already handled ${totals.alreadyHandled} · unconfirmed ${totals.pending}`,
    );
    await recipients.close();
  }
}

try {
  await broadcast();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Broadcast failed.");
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
