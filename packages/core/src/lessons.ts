import type { LessonPlan, LessonState, Settings } from "./schema";

type LessonLanguage =
  "English" | "Hindi" | "Hinglish" | "Russian" | "Ukrainian";

const english = {
  lesson: "Lesson",
  example: "Example",
  completed: "Our lesson conversation is complete!",
  practised: "Today we worked on",
  nextTopicLabel: "Next topic",
  nextLesson:
    "Practise the assigned exercises in the app with /practice. Send /lesson for the next topic.",
};

type LessonTextKey = keyof typeof english;
type LessonCopy = Record<LessonTextKey, string>;

const copy: Record<LessonLanguage, LessonCopy> = {
  English: english,
  Hindi: {
    ...english,
    lesson: "पाठ",
    example: "उदाहरण",
    completed: "आज की बातचीत पूरी हुई!",
    practised: "आज हमने इसका अभ्यास किया",
    nextTopicLabel: "अगला विषय",
  },
  Hinglish: {
    ...english,
    lesson: "Lesson",
    completed: "Aaj ka lesson poora hua!",
    practised: "Aaj humne yeh seekha",
    nextTopicLabel: "Agla topic",
  },
  Russian: {
    ...english,
    lesson: "Урок",
    example: "Пример",
    completed: "Обсуждение темы завершено!",
    practised: "Сегодня разобрали",
    nextTopicLabel: "Следующая тема",
  },
  Ukrainian: {
    ...english,
    lesson: "Урок",
    example: "Приклад",
    completed: "Обговорення теми завершено!",
    practised: "Сьогодні розібрали",
    nextTopicLabel: "Наступна тема",
  },
};

function language(settings: Settings): LessonLanguage {
  const value = settings.nativeLanguage.trim().toLowerCase();
  if (["hinglish", "hi-latn", "hindi + english"].includes(value))
    return "Hinglish";
  if (["hindi", "hi", "हिंदी", "हिन्दी", "гінді", "хинди"].includes(value)) {
    return "Hindi";
  }
  if (
    ["russian", "ru", "русский", "русский язык", "російська"].includes(value)
  ) {
    return "Russian";
  }
  if (["ukrainian", "uk", "українська", "украинский"].includes(value)) {
    return "Ukrainian";
  }
  return "English";
}

export function lessonText(settings: Settings, key: LessonTextKey): string {
  return copy[language(settings)][key];
}

export function renderLessonExercise(plan: LessonPlan, index: number): string {
  const exercise = plan.exercises[index];
  if (!exercise) throw new RangeError("Lesson exercise index is out of range");
  const options = exercise.options.map(
    (option, optionIndex) =>
      `${String.fromCharCode(65 + optionIndex)}. ${option}`,
  );
  return [exercise.prompt, ...options].join("\n");
}

export function renderLessonStart(
  plan: LessonPlan,
  settings: Settings,
): string {
  return [
    `${lessonText(settings, "lesson")}: ${plan.title}`,
    plan.explanation,
    `${lessonText(settings, "example")}: ${plan.example}`,
    renderLessonExercise(plan, 0),
  ].join("\n\n");
}

export function renderLessonCompletion(
  state: LessonState,
  settings: Settings,
): string {
  return [
    lessonText(settings, "completed"),
    `${lessonText(settings, "practised")}: ${state.plan.title}.`,
    `${lessonText(settings, "nextTopicLabel")}: ${state.plan.nextTopic}.`,
    lessonText(settings, "nextLesson"),
  ].join("\n\n");
}
