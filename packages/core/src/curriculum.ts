import type {
  CurriculumProposal,
  LearningPath,
  LessonPlan,
  LessonState,
  Settings,
} from "./schema";
import { lessonText } from "./lessons";

export const assessmentIntroduction =
  "Let’s find your starting point with six quick English questions. Tap an answer when choices appear, or reply in your own words. Then I’ll make your lesson plan.\n\n" +
  "Which language should I use for explanations? Tap below or type a language name.";

export const isLegacyWelcome = (text: string) =>
  text.startsWith("Hey! 👋 I'm Alex, your English practice buddy.") ||
  text.startsWith("We’ll start with a short introductory conversation.") ||
  text.startsWith("☕ Step into an English café!");

export const isCafeAssessment = (lesson: LessonState) =>
  lesson.kind === "assessment" && lesson.plan.title === "At the café";

export function introductoryLesson(): LessonPlan {
  return {
    title: "Getting to know your English",
    explanation:
      "Six quick questions to find a useful starting point for your lessons.",
    example: "",
    exercises: [
      {
        type: "choice",
        prompt: "Which sentence tells me what you did yesterday?",
        options: [
          "Yesterday I go to the park.",
          "Yesterday I went to the park.",
          "Yesterday I’ll go to the park.",
        ],
        answer: "Yesterday I went to the park.",
        explanation: "Recognising the past simple for a recent event",
      },
      {
        type: "free",
        prompt: "What do you usually do on a day off? Tell me two things.",
        options: [],
        answer:
          "Assess present simple, basic word order and joining simple ideas. Accept the learner’s own facts.",
        explanation: "Present simple and routines",
      },
      {
        type: "free",
        prompt:
          "Tell me about something you enjoyed recently. What happened, and why did you like it?",
        options: [],
        answer:
          "Assess expressing past events and giving a reason. Use evidence of tense control and connected ideas.",
        explanation: "Past tense and connected sentences",
      },
      {
        type: "choice",
        prompt: "You already have plans for tomorrow. Which reply fits?",
        options: [
          "I usually visit my friend.",
          "I visited my friend.",
          "I’m going to visit my friend.",
        ],
        answer: "I’m going to visit my friend.",
        explanation: "Recognising language for future plans",
      },
      {
        type: "choice",
        prompt:
          "A friend wants to learn English but has very little time. Which reply gives them advice?",
        options: [
          "You could practise for five minutes a day.",
          "I practised for five minutes yesterday.",
          "Do you practise for five minutes a day?",
        ],
        answer: "You could practise for five minutes a day.",
        explanation: "Recognising advice with could",
      },
      {
        type: "free",
        prompt:
          "If you could learn any new skill, what would you choose? Tell me what would change for you.",
        options: [],
        answer:
          "Assess hypothetical language and connecting ideas. Accept natural equivalents and simpler wording that communicates the idea.",
        explanation: "Hypothetical ideas and extended answers",
      },
    ],
    nextTopic: "Your personal lesson plan",
  };
}

const questionMarker = "❓ ";

export function renderAssessmentQuestion(lesson: LessonState, settings: Settings) {
  const { step, plan } = lesson;
  const heading = `${questionMarker}${lessonText(settings, "assessmentQuestion")} ${step + 1}/${plan.exercises.length}`;
  return `${heading}\n${plan.exercises[step].prompt}`;
}

export function renderAssessmentStart(lesson: LessonState, settings: Settings) {
  return [
    `📝 ${lessonText(settings, "assessmentIntro")}`,
    renderAssessmentQuestion(lesson, settings),
  ].join("\n\n");
}

export function renderAssessmentReply(lesson: LessonState, text: string) {
  if (lesson.kind !== "assessment" || lesson.awaitingNativeLanguage || lesson.awaitingGoal)
    return text;
  if (
    !lesson.completedAt &&
    (text.startsWith(questionMarker) || text.includes(`\n\n${questionMarker}`))
  )
    return text;
  const total = lesson.plan.exercises.length;
  const current = Math.min(lesson.step + 1, total);
  if (isCafeAssessment(lesson)) {
    const heading = lesson.completedAt
      ? "☕ Café visit complete!"
      : `Café · ${current}/${total}`;
    return text.startsWith(heading) ? text : `${heading}\n\n${text}`;
  }
  const remaining = total - current;
  const progress = lesson.completedAt
    ? `Introductory lesson complete · ${total} of ${total} questions finished.\nNo questions left. Your personal lesson plan is ready!`
    : `Question ${current} of ${total} · ${
        remaining === 0
          ? "This is the final question. Your lesson plan comes next!"
          : `${remaining} more ${remaining === 1 ? "question" : "questions"} after this one.`
      }`;
  // Saved replies already include their progress. Resuming an older lesson
  // adds it without changing the question, revision or completed-step count.
  return text.startsWith(progress) ? text : `${progress}\n\n${text}`;
}

export function buildLearningPath(
  proposal: CurriculumProposal,
  lesson: LessonState,
): LearningPath {
  const independent = (lesson.assessmentAnswers || []).filter(
    (item) =>
      item.type !== "choice" &&
      !item.assisted &&
      !item.skipped &&
      item.answer.trim().split(/\s+/).length >= 8,
  );
  const enoughEvidence =
    independent.length >= 3 &&
    independent.reduce(
      (sum, item) => sum + item.answer.trim().split(/\s+/).length,
      0,
    ) >= 80;
  return {
    assessmentId: lesson.id,
    createdAt: new Date(),
    englishLevel: enoughEvidence ? proposal.englishLevel : "unknown",
    summary: proposal.summary,
    strengths: proposal.strengths,
    lessons: proposal.lessons.map((item, index) => ({
      ...item,
      id: `${lesson.id}:${index + 1}`,
      status: "upcoming",
    })),
  };
}

export function renderLearningPath(path: LearningPath) {
  const completed = path.lessons.filter(
    (lesson) => lesson.status === "completed",
  ).length;
  const waiting = path.lessons.filter(
    (lesson) => lesson.status !== "completed",
  );
  const visible = waiting.length ? waiting.slice(0, 8) : path.lessons.slice(-8);
  const level =
    path.englishLevel === "unknown"
      ? "We’ll keep adjusting the level as you write more."
      : `Starting writing-level estimate: ${path.englishLevel}.`;
  return [
    "Your personal lesson plan",
    path.summary,
    level,
    path.strengths.length
      ? `What is already working: ${path.strengths.join("; ")}`
      : "",
    `${completed}/${path.lessons.length} lessons discussed. The full plan is in the app.`,
    visible
      .map(
        (lesson) =>
          `${path.lessons.indexOf(lesson) + 1}. ${lesson.title}${lesson.status === "completed" ? " ✓" : lesson.status === "in_progress" ? " · in progress" : ""}`,
      )
      .join("\n"),
    "We’ll discuss each topic here. I’ll add focused exercises to Practice in the app as we go.",
    "Send /lesson to continue your lesson or start the next topic. /plan shows this list again.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function updateLearningPath(
  path: LearningPath | undefined,
  lesson: LessonState,
) {
  if (!path || !lesson.curriculumLessonId) return path;
  return {
    ...path,
    lessons: path.lessons.map((item) =>
      item.id === lesson.curriculumLessonId
        ? {
            ...item,
            status: lesson.completedAt
              ? ("completed" as const)
              : ("in_progress" as const),
            ...(lesson.completedAt ? { completedAt: lesson.completedAt } : {}),
          }
        : item,
    ),
  };
}
