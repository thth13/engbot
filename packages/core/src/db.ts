import { MongoClient } from "mongodb";
import type {
  User,
  Mistake,
  Word,
  Message,
  Exercise,
  Activity,
  EventLog,
} from "./schema";
const globalDb = globalThis as typeof globalThis & {
  mongo?: Promise<MongoClient>;
};
export async function closeDatabase() {
  const connection = globalDb.mongo;
  globalDb.mongo = undefined;
  if (connection) await (await connection).close();
}
export async function database() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Database is not configured");
  if (!globalDb.mongo)
    globalDb.mongo = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 })
      .connect()
      .catch((error) => {
        globalDb.mongo = undefined;
        throw error;
      });
  const client = await globalDb.mongo;
  const db = client.db(process.env.MONGODB_DB || "engbot");
  return {
    client,
    users: db.collection<User>("users"),
    events: db.collection<EventLog>("eventLogs"),
    eventLimits: db.collection<{ _id: string; count: number; expiresAt: Date }>(
      "eventLogLimits",
    ),
    mistakes: db.collection<Mistake>("mistakes"),
    words: db.collection<Word>("words"),
    messages: db.collection<Message>("messages"),
    exercises: db.collection<Exercise>("exercises"),
    activity: db.collection<Activity>("activity"),
    limits: db.collection<{ _id: string; count: number }>("limits"),
    trialUsage: db.collection<{
      _id: string;
      requests: string[];
      lastMessageAt?: Date;
    }>("trialUsage"),
    voiceUsage: db.collection<{
      _id: string;
      seconds: number;
      requests: { id: string; seconds: number }[];
    }>("voiceUsage"),
    payments: db.collection<{
      _id: string;
      userId: string;
      amount: number;
      currency: string;
      createdAt: Date;
      premiumUntil?: Date;
      points?: number;
      invoicePayload?: string;
      refundedAt?: Date;
    }>("payments"),
    walletOperations: db.collection<{
      _id: string;
      userId: string;
      kind: string;
      status: "reserved" | "settled" | "released";
      amountUnits: number;
      deltaUnits: number;
      createdAt: Date;
      updatedAt: Date;
      leaseUntil?: Date;
      owner?: string;
      result?: unknown;
    }>("walletOperations"),
    aiUsage: db.collection<{
      _id: string;
      userId?: string;
      operationId?: string;
      model: string;
      kind: "text" | "transcription" | "speech";
      inputTokens?: number;
      outputTokens?: number;
      cachedTokens?: number;
      reasoningTokens?: number;
      seconds?: number;
      estimatedCostUsd?: number;
      estimated: boolean;
      createdAt: Date;
    }>("aiUsage"),
    telegramInbox: db.collection<{
      _id: string;
      updateId: number;
      body: unknown;
      retryAt?: Date;
    }>("telegramInbox"),
    broadcastDeliveries: db.collection<{
      _id: string;
      status: "pending" | "sent" | "unreachable";
      updatedAt: Date;
    }>("telegramBroadcastDeliveries", { writeConcern: { w: "majority" } }),
    notifications: db.collection<{ _id: string; createdAt: Date }>(
      "adminNotifications",
    ),
    notificationLimits: db.collection<{
      _id: string;
      count: number;
      expiresAt: Date;
    }>("adminNotificationLimits"),
    starters: db.collection<{
      _id: string;
      userId: string;
      text: string;
      createdAt: Date;
      sentAt?: Date;
    }>("conversationStarters"),
    voiceReplies: db.collection<{
      _id: string;
      chatId: number;
      text: string;
      fileId?: string;
      duration?: number;
      audio?: import("mongodb").Binary;
      createdAt: Date;
    }>("voiceReplies"),
    translationSources: db.collection<{
      _id: string;
      userId: string;
      text: string;
      createdAt: Date;
    }>("translationSources"),
    translations: db.collection<{
      _id: string;
      userId: string;
      language: string;
      translation?: string;
      owner?: string;
      leaseUntil?: Date;
      createdAt: Date;
    }>("messageTranslations"),
    updates: db.collection<{
      _id: string;
      status: string;
      reply?: string;
      transcription?: string;
      startConversation?: boolean;
      introSent?: boolean;
      payload?: import("./schema").BotReply;
      leaseUntil?: Date;
    }>("telegramUpdates"),
  };
}
