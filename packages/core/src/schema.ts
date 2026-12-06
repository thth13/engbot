import { z } from "zod";
export const settingsSchema = z.object({
  replyMode: z.enum(["text", "voice"]).optional(),
  voicePricingVersion: z.literal(1).optional(),
  nativeLanguage: z.string().trim().min(2).max(40),
  englishLevel: z.enum(["A1", "A2", "B1", "B2", "C1", "unknown"]),
  goal: z.enum([
    "Speak confidently",
    "Travel",
    "Work",
    "Job interviews",
    "Move abroad",
    "Understand content",
    "Improve grammar",
    "Expand vocabulary",
  ]),
  practiceSituation: z.string().trim().max(200).optional(),
  interests: z.string().trim().max(300),
  dailyGoal: z.number().int().min(5).max(60),
  timezone: z.string().refine((v) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: v });
      return true;
    } catch {
      return false;
    }
  }, "Invalid time zone"),
});
export type Settings = z.infer<typeof settingsSchema>;
export const learnerProfileSchema = z.object({
  englishLevel: z.enum(["A1", "A2", "B1", "B2", "C1", "unknown"]),
  interests: z.string().max(300),
});
export const botScheduleSchema = z.object({
  hour: z.number().int().min(0).max(23).nullable(),
});
export const correctionSchema = z.object({
  learnerProfile: learnerProfileSchema.optional(),
  reply: z.string().min(1).max(4000),
  lesson: z
    .object({
      id: z.string(),
      title: z.string(),
      step: z.number().int().min(0).max(6),
      totalSteps: z.number().int().min(1).max(6),
      kind: z.enum(["assessment", "lesson"]).optional(),
      completed: z.boolean(),
      correct: z.boolean(),
    })
    .optional(),
  practiceAssigned: z
    .object({ id: z.string().uuid(), topic: z.string() })
    .optional(),
  corrected: z.string().max(3000),
  naturalVersion: z.string().max(3000),
  mistakes: z
    .array(
      z.object({
        type: z.enum([
          "Grammar",
          "Vocabulary",
          "Articles",
          "Tenses",
          "Prepositions",
          "Word order",
        ]),
        category: z.string().min(1).max(80),
        wrong: z.string().min(1).max(300),
        correct: z.string().min(1).max(300),
        explanation: z.string().min(1).max(1000),
      }),
    )
    .max(12),
  words: z
    .array(
      z.object({
        word: z.string().min(1).max(80),
        translation: z.string().max(200),
        definition: z.string().max(500),
        example: z.string().max(500),
      }),
    )
    .max(3),
});
export type Correction = z.infer<typeof correctionSchema>;
export const exerciseSchema = z.object({
  type: z.enum(["translation", "gap", "fix", "choice", "free"]),
  prompt: z.string().min(1).max(1000),
  options: z.array(z.string().max(200)).max(4),
  answer: z.string().min(1).max(1000),
  explanation: z.string().min(1).max(1000),
});
export type ExerciseContent = z.infer<typeof exerciseSchema>;
export const lessonPlanSchema = z.object({
  title: z.string().min(1).max(100),
  explanation: z.string().min(1).max(500),
  example: z.string().min(1).max(200),
  exercises: z
    .array(
      exerciseSchema.extend({
        type: z.literal("free"),
        prompt: z.string().min(1).max(400),
        options: z.array(z.string().min(1).max(100)).max(0),
        answer: z.string().min(1).max(200),
        explanation: z.string().min(1).max(300),
      }),
    )
    .length(3),
  nextTopic: z.string().min(1).max(100),
});
export type LessonPlan = Omit<z.infer<typeof lessonPlanSchema>, "exercises"> & {
  exercises: ExerciseContent[];
};
export const curriculumSchema = z.object({
  englishLevel: learnerProfileSchema.shape.englishLevel,
  summary: z.string().min(1).max(400),
  strengths: z.array(z.string().min(1).max(160)).max(3),
  lessons: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        objective: z.string().min(1).max(180),
        reason: z.string().min(1).max(180),
      }),
    )
    .min(4)
    .max(8),
});
export type CurriculumProposal = z.infer<typeof curriculumSchema>;
export interface LearningPath {
  assessmentId: string;
  createdAt: Date;
  englishLevel: CurriculumProposal["englishLevel"];
  summary: string;
  strengths: string[];
  lessons: (CurriculumProposal["lessons"][number] & {
    id: string;
    status: "upcoming" | "in_progress" | "completed";
    completedAt?: Date;
  })[];
}
export interface AssessmentAnswer {
  type?: ExerciseContent["type"];
  prompt: string;
  skill: string;
  answer: string;
  correct: boolean;
  assisted: boolean;
  skipped: boolean;
}
export interface LessonState {
  id: string;
  revision: number;
  kind?: "assessment" | "lesson";
  curriculumLessonId?: string;
  assessmentAnswers?: AssessmentAnswer[];
  awaitingNativeLanguage?: boolean;
  awaitingGoal?: boolean;
  helped?: boolean;
  plan: LessonPlan;
  step: number;
  correctAnswers: number;
  attempts: number;
  lastReply: string;
  startedAt: Date;
  completedAt?: Date;
}
export interface LessonContext {
  title: string;
  explanation: string;
  exercise: ExerciseContent;
  step: number;
  attempts: number;
  kind: "assessment" | "lesson";
  assessmentAnswers: AssessmentAnswer[];
  finalQuestion: boolean;
  nextDiagnostic: ExerciseContent | null;
  assisted: boolean;
  recentPractice: { topic: string; correct: boolean; feedback: string }[];
}
export const gradeSchema = z.object({
  correct: z.boolean(),
  feedback: z.string().min(1).max(1000),
});
export interface OnboardingProgress {
  status: "in_progress" | "completed";
  step: number;
  stepName: string;
  maxStep: number;
  totalSteps: number;
  updatedAt: Date;
  completedAt?: Date;
}
export interface EventLog {
  _id: string;
  event: string;
  source: "Telegram Bot" | "Telegram Mini App" | "Browser" | "Web App";
  userId?: string;
  visitorId?: string;
  visitId?: string;
  path?: string;
  details?: Record<string, string | number | boolean>;
  createdAt: Date;
}
export interface BotDraft {
  version?: number;
  revision: string;
  step: number;
  settings: Partial<Settings>;
  hour?: number | null;
}
export interface BotReply {
  text: string;
  translatable?: boolean;
  replyToMessageId?: number;
  feedbackText?: string;
  introText?: string;
  voice?: boolean;
  reply_markup?: {
    inline_keyboard: {
      text: string;
      callback_data?: string;
      web_app?: { url: string };
    }[][];
  };
}
export interface User {
  _id: string;
  name: string;
  username?: string | null;
  telegramLanguage?: string;
  settings: Settings | null;
  profileAutoInitialized?: boolean;
  learnerProfile?: z.infer<typeof learnerProfileSchema> & { updatedAt: Date };
  lesson?: LessonState;
  learningPath?: LearningPath;
  xp: number;
  streak: number;
  longestStreak: number;
  lastActiveDay: string | null;
  createdAt: Date;
  onboardingProgress?: {
    bot?: OnboardingProgress;
    web?: OnboardingProgress;
  };
  premiumUntil?: Date;
  balanceUnits?: number;
  walletVersion?: number;
  trialExpiredNoticeAt?: Date;
  trialNoticeLeaseUntil?: Date;
  bot?: {
    chatId: number;
    navigationKeyboardVersion?: number;
    draft?: BotDraft;
    enabled?: boolean;
    hour?: number;
    lastContactAt?: Date;
    lastPromptDay?: string;
    leaseUntil?: Date;
  };
}
export interface MessageTranslation {
  text: string;
  language: string;
}
export interface Review {
  stage: number;
  mastery: number;
  nextReview: Date;
  lastPracticed: Date | null;
}
export interface Mistake extends Review {
  _id: string;
  userId: string;
  original: string;
  corrected: string;
  type: string;
  category: string;
  wrong: string;
  correct: string;
  explanation: string;
  occurrences: number;
  createdAt: Date;
}
export interface Word extends Review {
  _id: string;
  userId: string;
  word: string;
  translation: string;
  definition: string;
  example: string;
  createdAt: Date;
}
export interface Message {
  _id: string;
  userId: string;
  text: string;
  analysis: Correction;
  createdAt: Date;
}
export interface Exercise extends ExerciseContent {
  billingVersion?: number;
  _id: string;
  userId: string;
  sourceId: string;
  sourceType: "mistake" | "word" | "lesson";
  lessonTitle?: string;
  createdAt: Date;
  result?: { correct: boolean; feedback: string; answer: string };
  attemptedAt?: Date;
}
export interface Activity {
  _id: string;
  userId: string;
  day: string;
  xp: number;
  messages: number;
  accurate: number;
  exercises: number;
  correct: number;
}
export type Serialized<T> = {
  [K in keyof T]: T[K] extends Date
    ? string
    : T[K] extends Date | null
      ? string | null
      : T[K];
};
export interface AppData {
  wallet: {
    balanceUnits: number;
    legacyPremiumUntil: string | null;
    transactions: {
      id: string;
      kind: string;
      deltaUnits: number;
      createdAt: string;
    }[];
  };
  user: Omit<Serialized<User>, "lesson" | "learningPath"> & {
    learningPath?: Omit<LearningPath, "createdAt" | "lessons"> & {
      createdAt: string;
      lessons: (Omit<LearningPath["lessons"][number], "completedAt"> & {
        completedAt?: string;
      })[];
    };
    lesson?: {
      id: string;
      title: string;
      step: number;
      completed: boolean;
      kind: "assessment" | "lesson";
      totalSteps: number;
      awaitingNativeLanguage?: boolean;
      awaitingGoal?: boolean;
    };
  };
  mistakes: Serialized<Mistake>[];
  words: Serialized<Word>[];
  wordSuggestions: (Correction["words"][number] & {
    messageId: string;
    index: number;
    saved: boolean;
  })[];
  activity: Activity[];
  counts: { mistakes: number; words: number; due: number };
  assignedPractice: {
    id: string;
    topic: string;
    type: ExerciseContent["type"];
    createdAt: string;
  }[];
  assignedPracticeCount: number;
  today: string;
}
