import "server-only";
import { createHmac } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { z } from "zod";
import { equal, HttpError } from "@engbot/core/errors";
import { ensureUser, initializeUserSettings } from "@engbot/core/users";
function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32)
    throw new HttpError(503, "Sign-in is not configured yet.");
  return new TextEncoder().encode(value);
}
export async function telegramLogin(initData: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token)
    throw new HttpError(503, "Telegram sign-in is not configured yet.");
  const data = new URLSearchParams(initData);
  const hash = data.get("hash") || "";
  data.delete("hash");
  if (new Set([...data.keys()]).size !== [...data.keys()].length)
    throw new HttpError(401, "Invalid sign-in data.");
  const check = [...data.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const key = createHmac("sha256", "WebAppData").update(token).digest();
  const expected = createHmac("sha256", key).update(check).digest("hex");
  const age = Date.now() / 1000 - Number(data.get("auth_date"));
  if (
    !equal(expected, hash) ||
    !Number.isFinite(age) ||
    age < -30 ||
    age > 3600
  )
    throw new HttpError(401, "Reopen the app through Telegram.");
  const user = z
    .object({
      id: z.number().int().positive(),
      first_name: z.string().max(200),
      username: z.string().max(200).optional(),
      language_code: z.string().max(40).optional(),
    })
    .parse(JSON.parse(data.get("user") || "{}"));
  const id = await ensureUser(
    String(user.id),
    user.first_name,
    user.username,
    user.language_code,
  );
  const jwt = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(id)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret());
  (await cookies()).set("engbot_session", jwt, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 604800,
  });
}
export async function currentUser() {
  const token = (await cookies()).get("engbot_session")?.value;
  if (!token) throw new HttpError(401, "Open the app through Telegram.");
  let id: string | undefined;
  try {
    id = (await jwtVerify(token, secret(), { algorithms: ["HS256"] })).payload
      .sub;
  } catch {
    throw new HttpError(401, "Sign in again through Telegram.");
  }
  if (!id) throw new HttpError(401, "Sign in again through Telegram.");
  const user = await initializeUserSettings(id);
  if (!user) throw new HttpError(401, "User not found.");
  return user;
}
