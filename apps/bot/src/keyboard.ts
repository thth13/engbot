import { database } from "@engbot/core/db";
import type { BotReply } from "@engbot/core/schema";
import { telegramCall } from "./api";

const keyboardVersion = 6;

function navigationKeyboard() {
  return {
    keyboard: [
      [{ text: "Start new lesson" }, { text: "Lessons plan" }],
      [{ text: "Balance" }, { text: "Settings" }],
    ],
    resize_keyboard: true,
    is_persistent: true,
    one_time_keyboard: false,
  };
}

export function keyboardCommand(text?: string) {
  switch (text?.trim()) {
    case "Balance":
      return "/balance";
    case "Settings":
      return "/settings";
    case "Lessons plan":
      return "/lessons_plan";
    case "Start new lesson":
    case "Start lesson":
    case "Lesson":
      return "/lesson";
    default:
      return undefined;
  }
}

export async function sendTextWithNavigation(
  chatId: number,
  chunks: string[],
  markup?: BotReply["reply_markup"],
  replyToMessageId?: number,
) {
  const db = await database();
  const user = await db.users.findOne(
    { "bot.chatId": chatId },
    { projection: { "bot.navigationKeyboardVersion": 1 } },
  );
  let needsKeyboard =
    !!user && user.bot?.navigationKeyboardVersion !== keyboardVersion;
  const messages = [...chunks];
  // A message accepts either a reply keyboard or inline controls. On first
  // delivery, separate existing text at a natural boundary; add no service copy.
  // For the introduction, keep the explanation and native-language question
  // together, with the existing answer guidance in the next message.
  if (needsKeyboard && markup && messages.length === 1) {
    const text = messages[0];
    const question = /\?\s+(?=\S)/.exec(text);
    const paragraph = text.lastIndexOf("\n\n");
    const boundary = question ? question.index + 1 : paragraph;
    if (boundary > 0 && text.slice(boundary).trim())
      messages.splice(
        0,
        1,
        text.slice(0, boundary).trimEnd(),
        text.slice(boundary).trimStart(),
      );
    // A short, indivisible reply keeps its inline actions. The next suitable
    // text reply (including /start) can install the navigation keyboard.
  }
  for (const [index, text] of messages.entries()) {
    const inline = index === messages.length - 1 ? markup : undefined;
    const installKeyboard = needsKeyboard && !inline;
    await telegramCall("sendMessage", {
      chat_id: chatId,
      text,
      ...(inline
        ? { reply_markup: inline }
        : installKeyboard
          ? { reply_markup: navigationKeyboard() }
          : {}),
      ...(replyToMessageId
        ? {
            reply_parameters: {
              message_id: replyToMessageId,
              allow_sending_without_reply: true,
            },
          }
        : {}),
    });
    if (installKeyboard) {
      await db.users.updateOne(
        { _id: user!._id, "bot.chatId": chatId },
        { $set: { "bot.navigationKeyboardVersion": keyboardVersion } },
      );
      needsKeyboard = false;
    }
  }
}
