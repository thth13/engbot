import "../apps/bot/src/env.mjs";

const { APP_URL, TELEGRAM_BOT_TOKEN } = process.env;
if (!APP_URL?.startsWith("https://") || !TELEGRAM_BOT_TOKEN)
  throw new Error("Set HTTPS APP_URL and TELEGRAM_BOT_TOKEN");

async function call(method, body) {
  const response = await fetch(
    `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`,
    {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  const data = await response.json();
  if (!data.ok)
    throw new Error(`Telegram ${method} failed: ${data.description}`);
}
await call("setChatMenuButton", {
  menu_button: {
    type: "web_app",
    text: "English Coach",
    web_app: { url: APP_URL },
  },
});
await call("setMyCommands", {
  commands: [
    { command: "start", description: "Continue your lesson" },
    { command: "plan", description: "Your personal lesson plan" },
    { command: "goal", description: "Choose a learning goal or a situation to practise" },
    { command: "lessons_plan", description: "View your lesson plan" },
    { command: "lesson", description: "Start a new short English lesson" },
    { command: "topic", description: "Start a new short English lesson" },
    { command: "balance", description: "Credits balance and Stars top-ups" },
    {
      command: "speaking",
      description: "Reply format · Text or voice",
    },
    { command: "text", description: "Use text replies" },
    { command: "voice", description: "Choose spoken replies" },
    { command: "paysupport", description: "Payment help" },
    { command: "pause", description: "Turn off lesson reminders" },
    { command: "resume", description: "Choose a daily lesson reminder" },
    { command: "app", description: "Open the app" },
    { command: "practice", description: "Practice" },
    { command: "mistakes", description: "My mistakes" },
    { command: "words", description: "Vocabulary" },
    { command: "progress", description: "Progress" },
    {
      command: "settings",
      description: "Reply format, language and reminders",
    },
  ],
});
console.log("Menu button and commands configured.");
