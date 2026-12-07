import { createHash, randomUUID } from "node:crypto";
import type { ClientSession } from "mongodb";
import { database } from "./db";
import { ai } from "./ai";
import { HttpError } from "./errors";
import { goalQuestion, personalizeIntroduction, readGoal } from "./goals";
import { defaultSettings, knownNativeLanguage, rateLimit } from "./users";
import { logEvent } from "./events";
import { paidOperation, walletSummary } from "./billing";
import { PRICES, pointsToUnits } from "./pricing";
import type {
  User,
  Review,
  Correction,
  LessonState,
  LessonPlan,
  LearningPath,
  Exercise,
} from "./schema";
import {
  lessonText,
  renderLessonStart,
  renderLessonExercise,
  renderLessonCompletion,
} from "./lessons";
import {
  introductoryLesson,
  isCafeAssessment,
  isLegacyWelcome,
  assessmentIntroduction,
  renderAssessmentQuestion,
  renderAssessmentStart,
  renderAssessmentReply,
  buildLearningPath,
  renderLearningPath,
  updateLearningPath,
} from "./curriculum";
export { isLegacyWelcome };
const DAY = 86400000;
export const dayKey = (date: Date, timezone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
export const identity = (...parts: string[]) =>
  createHash("sha256")
    .update(parts.map((p) => p.trim().toLowerCase()).join("\0"))
    .digest("hex");
export const newReview = (): Review => ({
  stage: 0,
  mastery: 0,
  nextReview: new Date(),
  lastPracticed: null,
});
export function review(item: Review, correct: boolean): Review {
  const stage = correct ? Math.min(item.stage + 1, 5) : 0;
  return {
    stage,
    mastery: stage * 20,
    lastPracticed: new Date(),
    nextReview: new Date(Date.now() + [0, 1, 3, 7, 14, 30][stage] * DAY),
  };
}
export function requireSettings(user: User) {
  const settings = user.settings || defaultSettings();
  return {
    ...settings,
    englishLevel:
      settings.englishLevel !== "unknown"
        ? settings.englishLevel
        : user.learnerProfile?.englishLevel || "unknown",
    interests: settings.interests || user.learnerProfile?.interests || "",
  };
}
async function reward(
  userId: string,
  xp: number,
  kind: "messages" | "exercises",
  correct: boolean,
  session: ClientSession,
) {
  const db = await database();
  const user = await db.users.findOne({ _id: userId }, { session });
  if (!user) return;
  const zone = user.settings?.timezone || "UTC";
  const day = dayKey(new Date(), zone);
  let streak = user.streak;
  if (user.lastActiveDay !== day) {
    const previous = user.lastActiveDay;
    const todayUtc = Date.parse(`${day}T00:00:00Z`);
    streak =
      previous && todayUtc - Date.parse(`${previous}T00:00:00Z`) === DAY
        ? streak + 1
        : 1;
  }
  await db.users.updateOne(
    { _id: userId },
    {
      $inc: { xp },
      $set: {
        streak,
        longestStreak: Math.max(streak, user.longestStreak),
        lastActiveDay: day,
      },
    },
    { session },
  );
  await db.activity.updateOne(
    { _id: `${userId}:${day}` },
    {
      $setOnInsert: { userId, day },
      $inc: {
        xp,
        messages: kind === "messages" ? 1 : 0,
        accurate: kind === "messages" && correct ? 1 : 0,
        exercises: kind === "exercises" ? 1 : 0,
        correct: kind === "exercises" && correct ? 1 : 0,
      },
    },
    { upsert: true, session },
  );
}
function newLessonState(
  plan: LessonPlan,
  user: User,
  kind: "assessment" | "lesson",
  curriculumLessonId?: string,
): LessonState {
  const state: LessonState = {
    id: randomUUID(),
    revision: 0,
    kind,
    ...(curriculumLessonId ? { curriculumLessonId } : {}),
    ...(kind === "assessment"
      ? { assessmentAnswers: [], awaitingNativeLanguage: true }
      : {}),
    plan,
    step: 0,
    correctAnswers: 0,
    attempts: 0,
    lastReply: "",
    startedAt: new Date(),
  };
  state.lastReply =
    kind === "assessment"
      ? assessmentIntroduction
      : renderLessonStart(plan, requireSettings(user));
  return state;
}
export const needsIntroductoryLesson = (user: User) =>
  !user.learningPath && user.lesson?.kind !== "assessment";
export const awaitingNativeLanguage = (user: User) =>
  user.lesson?.kind === "assessment" &&
  user.lesson.awaitingNativeLanguage === true;

async function prepareNextLesson(
  user: User,
  history: { text: string; reply: string }[],
) {
  if (needsIntroductoryLesson(user))
    return newLessonState(introductoryLesson(), user, "assessment");
  const db = await database();
  const target = user.learningPath?.lessons.find(
    (item) => item.status !== "completed",
  );
  const practice = await db.exercises
    .find({
      userId: user._id,
      sourceType: "lesson",
      attemptedAt: { $exists: true },
    })
    .sort({ attemptedAt: -1 })
    .limit(8)
    .toArray();
  await rateLimit(user._id);
  const plan = await ai.createLesson(
    requireSettings(user),
    history,
    target?.title || user.lesson?.plan.nextTopic,
    target?.objective,
    practice.map((item) => ({
      topic: item.lessonTitle || "Practice",
      correct: item.result?.correct === true,
      feedback: item.result?.feedback || "",
    })),
  );
  return newLessonState(plan, user, "lesson", target?.id || randomUUID());
}

function pathForLesson(user: User, lesson: LessonState) {
  let path = user.learningPath;
  if (
    path &&
    lesson.curriculumLessonId &&
    !path.lessons.some((item) => item.id === lesson.curriculumLessonId)
  ) {
    path = {
      ...path,
      lessons: [
        ...path.lessons,
        {
          id: lesson.curriculumLessonId,
          title: lesson.plan.title,
          objective: lesson.plan.explanation.slice(0, 180),
          reason: "A follow-up to your completed lessons and recent practice.",
          status: "upcoming",
        },
      ],
    };
  }
  return updateLearningPath(path, lesson);
}

function assignedExerciseId(lessonId: string, step: number) {
  const hash = identity("lesson-practice", lessonId, String(step));
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
function lessonVersion(userId: string, lesson?: LessonState) {
  return lesson
    ? {
        _id: userId,
        "lesson.id": lesson.id,
        "lesson.revision": lesson.revision,
      }
    : { _id: userId, lesson: { $exists: false } };
}
async function saveLesson(
  user: User,
  previous: LessonState | undefined,
  next: LessonState,
  requestId: string,
  session: ClientSession,
  learningPath?: LearningPath,
) {
  const db = await database();
  const changed = await db.users.updateOne(
    lessonVersion(user._id, previous),
    { $set: { lesson: next, ...(learningPath ? { learningPath } : {}) } },
    { session },
  );
  if (!changed.matchedCount)
    throw new HttpError(
      409,
      "Your lesson has moved on. Send /start to continue from your saved exercise. No credits were charged for this reply.",
    );
  const source = requestId.startsWith("telegram:")
    ? "Telegram Bot"
    : "Telegram Mini App";
  const details = {
    lessonId: next.id,
    title: next.plan.title,
    step: next.step,
    totalSteps: next.plan.exercises.length,
    kind: next.kind || "lesson",
    correctAnswers: next.correctAnswers,
  };
  if (!previous || previous.id !== next.id)
    await logEvent(
      {
        _id: `lesson:${next.id}:started`,
        event:
          next.kind === "assessment" ? "assessment_started" : "lesson_started",
        source,
        userId: user._id,
        details,
      },
      session,
    );
  else if (next.step > previous.step) {
    await logEvent(
      {
        _id: `lesson:${next.id}:step:${next.step}`,
        event:
          next.kind === "assessment"
            ? "assessment_step_completed"
            : "lesson_step_completed",
        source,
        userId: user._id,
        details,
      },
      session,
    );
    if (next.completedAt)
      await logEvent(
        {
          _id: `lesson:${next.id}:completed`,
          event:
            next.kind === "assessment"
              ? "assessment_completed"
              : "lesson_completed",
          source,
          userId: user._id,
          details,
        },
        session,
      );
  }
}
function lessonCorrection(lesson: LessonState, correct = false): Correction {
  return {
    reply: lesson.lastReply,
    corrected: "",
    naturalVersion: "",
    mistakes: [],
    words: [],
    lesson: {
      id: lesson.id,
      title: lesson.plan.title,
      step: lesson.step,
      totalSteps: lesson.plan.exercises.length,
      kind: lesson.kind || "lesson",
      completed: !!lesson.completedAt,
      correct,
    },
  };
}
export async function analyze(
  user: User,
  text: string,
  requestId: string,
  prepaid = false,
  expectedLesson?: Pick<LessonState, "id" | "revision">,
): Promise<Correction> {
  const db = await database();
  const id = `${user._id}:${requestId}`;
  const existing = await db.messages.findOne({ _id: id });
  if (existing) return existing.analysis;
  user = (await db.users.findOne({ _id: user._id })) || user;
  const settings = requireSettings(user);
  const previous = user.lesson;
  if (
    expectedLesson &&
    (previous?.id !== expectedLesson.id ||
      previous.revision !== expectedLesson.revision)
  )
    throw new HttpError(409, "That question has moved on.");
  const history = await conversationHistory(user._id);
  const samples = [...history.map((entry) => entry.text), text].filter(
    (entry) => entry.trim().split(/\s+/).length >= 8,
  );
  const enoughEvidence =
    samples.length >= 3 && samples.join(" ").split(/\s+/).length >= 80;
  const result = await paidOperation(
    user._id,
    `text:${requestId}`,
    "text",
    pointsToUnits(
      prepaid || needsIntroductoryLesson(user) ||
      awaitingNativeLanguage(user) || previous?.awaitingGoal
        ? 0
        : PRICES.text,
    ),
    async () => {
      if (needsIntroductoryLesson(user) || !previous || previous.completedAt) {
        const next = await prepareNextLesson(user, history);
        return {
          analysis: lessonCorrection(next),
          next,
          answered: false,
          path: pathForLesson(user, next),
          assigned: undefined as Exercise | undefined,
          nativeLanguage: undefined as string | undefined,
        };
      }
      if (awaitingNativeLanguage(user)) {
        let language = knownNativeLanguage(text);
        if (!language) {
          await rateLimit(user._id);
          language = (await ai.identifyNativeLanguage(text)).language;
        }
        const next: LessonState = {
          ...previous,
          revision: previous.revision + 1,
          awaitingNativeLanguage: !language,
          awaitingGoal:
            !!language &&
            settings.practiceSituation === undefined &&
            settings.goal === "Speak confidently",
          lastReply: "",
        };
        if (!language) {
          next.lastReply =
            "Which language should I use for explanations? You can type its name in your own language.";
        } else if (next.awaitingGoal) {
          next.lastReply = `Explanations in ${language}.\n\n${goalQuestion}`;
        } else {
          const selectedSettings = { ...settings, nativeLanguage: language };
          next.plan = personalizeIntroduction(previous.plan, selectedSettings);
          next.lastReply = renderAssessmentStart(next, selectedSettings);
        }
        return {
          analysis: lessonCorrection(next),
          next,
          answered: false,
          path: user.learningPath,
          assigned: undefined as Exercise | undefined,
          nativeLanguage: language || undefined,
        };
      }
      if (previous.awaitingGoal) {
        const preference = readGoal(text, settings.goal);
        const next = {
          ...previous,
          revision: previous.revision + 1,
          awaitingGoal: !preference,
        };
        if (preference) {
          next.plan = personalizeIntroduction(previous.plan, preference);
          next.lastReply = renderAssessmentStart(next, settings);
        } else {
          next.lastReply = goalQuestion;
        }
        return {
          analysis: lessonCorrection(next),
          next,
          answered: false,
          path: user.learningPath,
          assigned: undefined,
          preference,
        };
      }
      await rateLimit(user._id);
      const exercise = previous.plan.exercises[previous.step];
      const diagnostic = previous.kind === "assessment";
      const input = text.trim().toLowerCase();
      const selectedOption =
        diagnostic && exercise.type === "choice"
          ? exercise.options.find(
              (option, index) =>
                input === option.toLowerCase() ||
                input === String.fromCharCode(97 + index) ||
                input === String(index + 1),
            )
          : undefined;
      const cafeWarmup = isCafeAssessment(previous);
      const nextTarget =
        diagnostic && !cafeWarmup
          ? previous.plan.exercises[previous.step + 1]
          : undefined;
      const recentPractice =
        previous.kind === "assessment"
          ? []
          : await db.exercises
              .find({
                userId: user._id,
                sourceType: "lesson",
                sourceId: previous.id,
                attemptedAt: { $exists: true },
              })
              .sort({ attemptedAt: -1 })
              .limit(3)
              .toArray();
      const {
        lessonAssessment,
        curriculum,
        nextDiagnostic,
        practiceExercise,
        ...analysis
      } = await ai.analyzeMessage(selectedOption ?? text, settings, history, {
        title: previous.plan.title,
        explanation: previous.plan.explanation,
        exercise,
        step: previous.step,
        attempts: previous.attempts,
        kind: previous.kind || "lesson",
        assessmentAnswers: previous.assessmentAnswers || [],
        finalQuestion: previous.step === previous.plan.exercises.length - 1,
        nextDiagnostic: nextTarget?.type === "free" ? nextTarget : null,
        assisted: previous.helped === true,
        recentPractice: recentPractice.map((item) => ({
          topic: item.lessonTitle || previous.plan.title,
          correct: item.result?.correct === true,
          feedback: item.result?.feedback || "",
        })),
      });
      const kind = selectedOption
        ? "answer"
        : diagnostic && input === "skip"
          ? "skip"
          : lessonAssessment.kind;
      const skip = kind === "skip";
      const answered = kind === "answer";
      const correct =
        answered &&
        (selectedOption
          ? selectedOption === exercise.answer
          : lessonAssessment.correct);
      const advance = diagnostic
        ? answered || skip
        : correct || skip || (answered && previous.attempts >= 1);
      const next: LessonState = {
        ...previous,
        revision: previous.revision + 1,
        step: previous.step + (advance ? 1 : 0),
        correctAnswers: previous.correctAnswers + (correct ? 1 : 0),
        attempts: advance ? 0 : previous.attempts + (answered ? 1 : 0),
        helped: advance ? false : previous.helped || kind === "help",
      };
      let path = user.learningPath;
      if (diagnostic && advance) {
        next.assessmentAnswers = [
          ...(previous.assessmentAnswers || []),
          {
            prompt: exercise.prompt,
            skill: exercise.explanation,
            answer: selectedOption ?? text,
            type: exercise.type,
            correct,
            assisted: previous.helped === true,
            skipped: skip,
          },
        ];
        if (nextTarget?.type === "free" && nextDiagnostic) {
          const exercises = [...next.plan.exercises];
          exercises[next.step] = {
            ...nextDiagnostic,
            type: "free",
            options: [],
          };
          next.plan = { ...next.plan, exercises };
        }
      }
      if (next.step === next.plan.exercises.length) {
        next.completedAt = new Date();
        if (diagnostic) {
          if (!curriculum)
            throw new HttpError(
              502,
              "Could not prepare your learning plan. Please send your last answer again; no credits were charged.",
            );
          path = buildLearningPath(curriculum, next);
        } else {
          path = updateLearningPath(path, next);
          next.plan = {
            ...next.plan,
            nextTopic:
              path?.lessons.find((item) => item.status !== "completed")
                ?.title || next.plan.nextTopic,
          };
        }
      }
      let assigned: Exercise | undefined;
      if (!diagnostic && (answered || skip)) {
        const assignmentId = assignedExerciseId(next.id, previous.step);
        if (
          !(await db.exercises.findOne({ _id: assignmentId, userId: user._id }))
        ) {
          if (!practiceExercise)
            throw new HttpError(
              502,
              "Could not prepare your practice exercise. Please retry your answer; no credits were charged.",
            );
          assigned = {
            ...practiceExercise,
            _id: assignmentId,
            userId: user._id,
            sourceId: next.id,
            sourceType: "lesson",
            lessonTitle: next.plan.title,
            billingVersion: 2,
            createdAt: new Date(),
          };
        }
      }
      const solution =
        !diagnostic && advance && !correct ? exercise.explanation : "";
      next.lastReply = renderAssessmentReply(
        next,
        [
          diagnostic && analysis.reply
            ? `💬 ${lessonText(settings, "assessmentFeedback")}\n${analysis.reply}`
            : analysis.reply,
          solution,
          next.completedAt
            ? diagnostic
              ? cafeWarmup
                ? `Your plan is ready. First up: ${path!.lessons[0].title}\n${path!.lessons[0].objective}\n\nSend /lesson to try it or /plan for the full list.`
                : renderLearningPath(path!)
              : renderLessonCompletion(next, settings)
            : diagnostic
              ? renderAssessmentQuestion(next, settings)
              : renderLessonExercise(next.plan, next.step),
          assigned
            ? `I added an exercise on ${next.plan.title} to Practice in the app. Open /practice when you are ready.`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      );
      return {
        analysis: {
          ...analysis,
          ...(selectedOption
            ? { corrected: "", naturalVersion: "", mistakes: [] }
            : {}),
          reply: next.lastReply,
          lesson: lessonCorrection(next, correct).lesson,
          ...(assigned
            ? { practiceAssigned: { id: assigned._id, topic: next.plan.title } }
            : {}),
        },
        next,
        answered,
        path,
        assigned,
        nativeLanguage: undefined as string | undefined,
      };
    },
    async (
      { analysis, next, answered, path, assigned, nativeLanguage, preference },
      session,
    ) => {
      if (await db.messages.findOne({ _id: id }, { session })) return;
      await saveLesson(user, previous, next, requestId, session, path);
      if (preference)
        await db.users.updateOne(
          { _id: user._id },
          {
            $set: {
              "settings.goal": preference.goal,
              "settings.practiceSituation": preference.practiceSituation,
            },
          },
          { session },
        );
      if (nativeLanguage)
        await db.users.updateOne(
          { _id: user._id },
          { $set: { "settings.nativeLanguage": nativeLanguage } },
          { session },
        );
      if (assigned) {
        await db.exercises.updateOne(
          { _id: assigned._id },
          { $setOnInsert: assigned },
          { upsert: true, session },
        );
        await logEvent(
          {
            _id: `practice:assigned:${assigned._id}`,
            event: "practice_assigned",
            source: requestId.startsWith("telegram:")
              ? "Telegram Bot"
              : "Telegram Mini App",
            userId: user._id,
            details: {
              lessonId: next.id,
              exerciseId: assigned._id,
              topic: next.plan.title,
            },
          },
          session,
        );
      }
      await db.messages.insertOne(
        { _id: id, userId: user._id, text, analysis, createdAt: new Date() },
        { session },
      );
      if (analysis.learnerProfile) {
        const current = await db.users.findOne({ _id: user._id }, { session });
        await db.users.updateOne(
          { _id: user._id },
          {
            $set: {
              learnerProfile: {
                englishLevel:
                  previous?.kind !== "assessment" &&
                  enoughEvidence &&
                  analysis.learnerProfile.englishLevel !== "unknown"
                    ? analysis.learnerProfile.englishLevel
                    : current?.learnerProfile?.englishLevel || "unknown",
                interests: analysis.learnerProfile.interests,
                updatedAt: new Date(),
              },
            },
          },
          { session },
        );
      }
      if (next.kind === "assessment" && next.completedAt && path) {
        await db.users.updateOne(
          { _id: user._id },
          {
            $set: {
              "learnerProfile.englishLevel": path.englishLevel,
              "learnerProfile.updatedAt": new Date(),
              "learnerProfile.interests":
                analysis.learnerProfile?.interests ??
                user.learnerProfile?.interests ??
                "",
            },
          },
          { session },
        );
        await logEvent(
          {
            _id: `plan:${next.id}`,
            event: "learning_plan_created",
            source: requestId.startsWith("telegram:")
              ? "Telegram Bot"
              : "Telegram Mini App",
            userId: user._id,
            details: {
              assessmentId: next.id,
              lessons: path.lessons.length,
              englishLevel: path.englishLevel,
            },
          },
          session,
        );
      }
      const seen = new Set<string>();
      for (const mistake of analysis.mistakes) {
        const key = identity(
          user._id,
          mistake.category,
          mistake.wrong,
          mistake.correct,
        );
        if (seen.has(key)) continue;
        seen.add(key);
        await db.mistakes.updateOne(
          { _id: key },
          {
            $setOnInsert: {
              userId: user._id,
              createdAt: new Date(),
              lastPracticed: null,
            },
            $set: {
              ...mistake,
              original: text,
              corrected: analysis.corrected,
              stage: 0,
              mastery: 0,
              nextReview: new Date(),
            },
            $inc: { occurrences: 1 },
          },
          { upsert: true, session },
        );
      }
      if (previous && !previous.completedAt && !previous.awaitingNativeLanguage && !previous.awaitingGoal)
        await reward(
          user._id,
          answered ? 10 : 0,
          "messages",
          analysis.lesson?.correct === true,
          session,
        );
    },
  );
  return result.analysis;
}

export async function makeExercise(
  user: User,
  sourceType: "mistake" | "word" | "lesson",
  sourceId: string | undefined,
  requestId: string,
) {
  if (sourceType === "lesson") {
    const exercise = await (
      await database()
    ).exercises.findOne(
      {
        userId: user._id,
        sourceType: "lesson",
        ...(sourceId ? { _id: sourceId } : { attemptedAt: { $exists: false } }),
      },
      { sort: { createdAt: 1, _id: 1 } },
    );
    if (!exercise)
      throw new HttpError(
        404,
        "No assigned exercises are waiting. Continue your lesson in the bot to get more practice.",
      );
    return publicExercise(exercise);
  }
  return paidOperation(
    user._id,
    `exercise-request:${requestId}`,
    "exercise_request",
    0,
    () => createExercise(user, sourceType, sourceId),
  );
}
async function createExercise(
  user: User,
  sourceType: "mistake" | "word",
  sourceId?: string,
) {
  const settings = requireSettings(user);
  const db = await database();
  const collection = sourceType === "mistake" ? db.mistakes : db.words;
  const source = await collection.findOne(
    { userId: user._id, ...(sourceId ? { _id: sourceId } : {}) },
    { sort: { nextReview: 1, mastery: 1 } },
  );
  if (!source)
    throw new HttpError(
      404,
      sourceType === "mistake"
        ? "No mistakes yet. Start with a conversation."
        : "Add a word from a conversation.",
    );
  const pending = await db.exercises.findOne({
    userId: user._id,
    sourceId: source._id,
    attemptedAt: { $exists: false },
  });
  if (pending) return publicExercise(pending);
  // One generation per source/review cycle, even from concurrent tabs.
  const previous = await db.exercises.findOne(
    { userId: user._id, sourceId: source._id },
    { sort: { createdAt: -1 } },
  );
  if (previous && !previous.attemptedAt) return publicExercise(previous);
  const exercise = await paidOperation(
    user._id,
    `exercise:${source._id}:${previous?._id || "first"}`,
    "exercise",
    pointsToUnits(PRICES.exercise),
    async () => {
      await rateLimit(user._id);
      const content = await ai.generateExercise(source, settings);
      return {
        ...content,
        _id: randomUUID(),
        userId: user._id,
        sourceId: source._id,
        sourceType,
        createdAt: new Date(),
        billingVersion: 1,
      };
    },
    async (result, session) => {
      await db.exercises.insertOne(result, { session });
    },
  );
  return publicExercise(exercise);
}

function publicExercise(exercise: import("./schema").Exercise) {
  return {
    id: exercise._id,
    type: exercise.type,
    prompt: exercise.prompt,
    options: exercise.options,
    sourceType: exercise.sourceType,
    topic: exercise.lessonTitle,
    checkCost:
      exercise.billingVersion === 2 && !exercise.result ? PRICES.exercise : 0,
    ...(exercise.result ? { result: exercise.result } : {}),
  };
}
export async function submitAnswer(user: User, id: string, answer: string) {
  const settings = requireSettings(user);
  const db = await database();
  const exercise = await db.exercises.findOne({ _id: id, userId: user._id });
  if (!exercise) throw new HttpError(404, "Exercise not found.");
  if (exercise.result) return exercise.result;
  return paidOperation(
    user._id,
    `answer:${id}`,
    "answer",
    pointsToUnits(exercise.billingVersion === 2 ? PRICES.exercise : 0),
    async () => {
      await rateLimit(user._id);
      const graded = await ai.gradeAnswer(exercise, answer, settings);
      return { ...graded, answer: exercise.answer };
    },
    async (result, session) => {
      const updated = await db.exercises.updateOne(
        { _id: id, userId: user._id, attemptedAt: { $exists: false } },
        { $set: { result, attemptedAt: new Date() } },
        { session },
      );
      if (!updated.modifiedCount) return;
      if (exercise.sourceType !== "lesson") {
        const collection =
          exercise.sourceType === "mistake" ? db.mistakes : db.words;
        const item = await collection.findOne(
          { _id: exercise.sourceId, userId: user._id },
          { session },
        );
        if (item)
          await collection.updateOne(
            { _id: item._id, userId: user._id },
            { $set: review(item, result.correct) },
            { session },
          );
      } else {
        await logEvent(
          {
            _id: `practice:completed:${id}`,
            event: "assigned_practice_completed",
            source: "Telegram Mini App",
            userId: user._id,
            details: {
              lessonId: exercise.sourceId,
              exerciseId: id,
              correct: result.correct,
            },
          },
          session,
        );
      }
      await reward(
        user._id,
        result.correct ? 20 : 5,
        "exercises",
        result.correct,
        session,
      );
    },
  );
}

export async function snapshot(user: User) {
  const wallet = await walletSummary(user._id);
  const db = await database();
  const filter = { userId: user._id };
  const today = dayKey(new Date(), user.settings?.timezone || "UTC");
  const [
    mistakes,
    words,
    messages,
    activity,
    mistakeCount,
    wordCount,
    dueMistakes,
    dueWords,
    assignments,
    assignedPracticeCount,
  ] = await Promise.all([
    db.mistakes.find(filter).sort({ occurrences: -1 }).limit(500).toArray(),
    db.words.find(filter).sort({ createdAt: -1 }).limit(500).toArray(),
    db.messages
      .find(filter, { projection: { _id: 1, "analysis.words": 1 } })
      .sort({ createdAt: -1 })
      .limit(30)
      .toArray(),
    db.activity.find(filter).sort({ day: -1 }).limit(30).toArray(),
    db.mistakes.countDocuments(filter),
    db.words.countDocuments(filter),
    db.mistakes.countDocuments({ ...filter, nextReview: { $lte: new Date() } }),
    db.words.countDocuments({ ...filter, nextReview: { $lte: new Date() } }),
    db.exercises
      .find({
        ...filter,
        sourceType: "lesson",
        attemptedAt: { $exists: false },
      })
      .sort({ createdAt: 1, _id: 1 })
      .limit(30)
      .toArray(),
    db.exercises.countDocuments({
      ...filter,
      sourceType: "lesson",
      attemptedAt: { $exists: false },
    }),
  ]);
  const suggestions = new Map<
    string,
    Correction["words"][number] & { messageId: string; index: number }
  >();
  for (const message of messages) {
    message.analysis.words.forEach((word, index) => {
      const id = identity(user._id, word.word);
      if (!suggestions.has(id))
        suggestions.set(id, { ...word, messageId: message._id, index });
    });
  }
  const savedSuggestions = suggestions.size
    ? await db.words
        .find(
          { ...filter, _id: { $in: [...suggestions.keys()] } },
          { projection: { _id: 1 } },
        )
        .toArray()
    : [];
  const savedIds = new Set(savedSuggestions.map((word) => word._id));
  const daysSince = user.lastActiveDay
    ? (Date.parse(`${today}T00:00:00Z`) -
        Date.parse(`${user.lastActiveDay}T00:00:00Z`)) /
      DAY
    : Infinity;
  return {
    wallet,
    user: {
      ...user,
      lesson: user.lesson
        ? {
            id: user.lesson.id,
            title: user.lesson.plan.title,
            step: user.lesson.step,
            completed: !!user.lesson.completedAt,
            kind: user.lesson.kind || "lesson",
            totalSteps: user.lesson.plan.exercises.length,
            awaitingNativeLanguage: user.lesson.awaitingNativeLanguage === true,
            awaitingGoal: user.lesson.awaitingGoal === true,
          }
        : undefined,
      balanceUnits: wallet.balanceUnits,
      streak: daysSince > 1 ? 0 : user.streak,
    },
    mistakes,
    words,
    wordSuggestions: [...suggestions].map(([id, word]) => ({
      ...word,
      saved: savedIds.has(id),
    })),
    activity,
    counts: {
      mistakes: mistakeCount,
      words: wordCount,
      due: dueMistakes + dueWords,
    },
    today,
    assignedPractice: assignments.map((item) => ({
      id: item._id,
      topic: item.lessonTitle || "Lesson practice",
      type: item.type,
      createdAt: item.createdAt.toISOString(),
    })),
    assignedPracticeCount,
  };
}

// Include bot-initiated questions without creating fake learner messages or XP.
export async function conversationHistory(userId: string) {
  const db = await database();
  const [messages, starters] = await Promise.all([
    db.messages.find({ userId }).sort({ createdAt: -1 }).limit(12).toArray(),
    db.starters
      .find({ userId, sentAt: { $exists: true } })
      .sort({ createdAt: -1 })
      .limit(12)
      .toArray(),
  ]);
  const history = [
    ...messages.map((m) => ({
      text: m.text,
      reply: m.analysis.reply,
      at: m.createdAt,
    })),
    ...starters.map((m) => ({ text: "", reply: m.text, at: m.sentAt! })),
  ]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(-16)
    .map(({ text, reply }) => ({ text, reply }));
  let remaining = 24000;
  return history
    .reverse()
    .filter((entry) => {
      remaining -= entry.text.length + entry.reply.length;
      return remaining >= 0;
    })
    .reverse();
}
export async function lessonStarter(
  user: User,
  id: string,
  options: { newLesson?: boolean } = {},
) {
  const db = await database();
  const existing = await db.starters.findOne({ _id: id, userId: user._id });
  if (existing) {
    if (!isLegacyWelcome(existing.text)) return existing.text;
    const current = await db.users.findOne({ _id: user._id });
    return current?.lesson
      ? renderAssessmentReply(current.lesson, current.lesson.lastReply)
      : assessmentIntroduction;
  }
  user = (await db.users.findOne({ _id: user._id })) || user;
  const previous = user.lesson;
  if (
    previous &&
    !needsIntroductoryLesson(user) &&
    (!options.newLesson || !previous.completedAt)
  ) {
    const reply = renderAssessmentReply(previous, previous.lastReply);
    await db.starters.updateOne(
      { _id: id },
      {
        $setOnInsert: {
          userId: user._id,
          text: reply,
          createdAt: new Date(),
        },
      },
      { upsert: true },
    );
    await logEvent({
      _id: `lesson:resume:${id}`,
      event: "lesson_resumed",
      source: id.startsWith("telegram:") ? "Telegram Bot" : "Telegram Mini App",
      userId: user._id,
      details: {
        lessonId: previous.id,
        step: previous.step,
        completed: !!previous.completedAt,
      },
    });
    return reply;
  }
  const next = await paidOperation(
    user._id,
    `topic:${id}`,
    "topic",
    pointsToUnits(needsIntroductoryLesson(user) ? 0 : PRICES.topic),
    async () => prepareNextLesson(user, await conversationHistory(user._id)),
    async (next, session) => {
      await saveLesson(
        user,
        previous,
        next,
        id,
        session,
        pathForLesson(user, next),
      );
      await db.starters.updateOne(
        { _id: id },
        {
          $setOnInsert: {
            userId: user._id,
            text: next.lastReply,
            createdAt: new Date(),
          },
        },
        { upsert: true, session },
      );
    },
  );
  return next.lastReply;
}
// Retain compatibility for callers that request a fresh topic.
export async function conversationStarter(user: User, id: string) {
  return lessonStarter(user, id, { newLesson: true });
}

export async function learningPlanReply(user: User) {
  const current = await (await database()).users.findOne({ _id: user._id });
  return current?.learningPath
    ? renderLearningPath(current.learningPath)
    : "We will make your personal lesson plan after the introductory conversation. Send /start to begin or continue it.";
}
