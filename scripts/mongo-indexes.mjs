import { MongoClient } from "mongodb";
if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI");
const client = new MongoClient(process.env.MONGODB_URI);
try {
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || "engbot");
  for (const name of ["messages", "words", "conversationStarters"])
    await db.collection(name).createIndex({ userId: 1, createdAt: -1 });
  await db.collection("mistakes").createIndex({ userId: 1, occurrences: -1 });
  for (const name of ["mistakes", "words"])
    await db
      .collection(name)
      .createIndex({ userId: 1, nextReview: 1, mastery: 1 });
  await db.collection("activity").createIndex({ userId: 1, day: -1 });
  await db.collection("payments").createIndex({ userId: 1, createdAt: -1 });
  await db
    .collection("walletOperations")
    .createIndex({ userId: 1, createdAt: -1 });
  await db
    .collection("walletOperations")
    .createIndex({ userId: 1, status: 1, leaseUntil: 1 });
  await db.collection("aiUsage").createIndex({ userId: 1, createdAt: -1 });
  await db.collection("aiUsage").createIndex({ operationId: 1 });
  await db.collection("telegramInbox").createIndex({ updateId: 1 });
  await db
    .collection("users")
    .createIndex({ trialExpiredNoticeAt: 1, createdAt: 1 });
  await db
    .collection("exercises")
    .createIndex({ userId: 1, sourceId: 1, attemptedAt: 1 });
  await db
    .collection("exercises")
    .createIndex({ userId: 1, sourceType: 1, attemptedAt: 1, createdAt: 1 });
  await db
    .collection("users")
    .createIndex({ "bot.enabled": 1, "bot.lastContactAt": 1 });
  await db
    .collection("adminNotifications")
    .createIndex({ createdAt: 1 }, { expireAfterSeconds: 30 * 86400 });
  await db
    .collection("adminNotificationLimits")
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await db.collection("eventLogs").createIndex({ userId: 1, createdAt: -1 });
  await db.collection("eventLogs").createIndex({ event: 1, createdAt: -1 });
  await db
    .collection("eventLogLimits")
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  console.log("Indexes created.");
} finally {
  await client.close();
}
