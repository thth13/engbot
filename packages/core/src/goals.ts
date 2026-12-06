import { settingsSchema, type LessonPlan, type Settings } from "./schema";

export const learningGoals = settingsSchema.shape.goal.options;
export const goalQuestion =
  "Where would you like to use English? Choose a goal below, or write a situation or phrase you want to practise (up to 200 characters).";

export function readGoal(text: string, currentGoal: Settings["goal"]) {
  const value = text.trim();
  const goal = learningGoals.find(
    (option) => option.toLowerCase() === value.toLowerCase(),
  );
  if (goal) return { goal, practiceSituation: "" };
  const situation = settingsSchema.shape.practiceSituation.safeParse(value);
  if (situation.success && situation.data)
    return { goal: currentGoal, practiceSituation: situation.data };
  return null;
}

const openingQuestions: Record<Settings["goal"], string> = {
  "Speak confidently": "You meet someone new at a friend's party. How would you introduce yourself?",
  Travel: "You arrive at a hotel before check-in. How would you ask to leave your bags?",
  Work: "A teammate asks how your project is going. What short update would you give?",
  "Job interviews": "An interviewer asks what you did in your last job or project. How would you answer?",
  "Move abroad": "You have just moved into a flat. How would you ask your neighbour where to buy groceries?",
  "Understand content": 'In a video, someone says “I missed the bus, so I walked home.” How would you explain what happened?',
  "Improve grammar": "A friend asks what you did yesterday. How would you describe one thing you did?",
  "Expand vocabulary": "You are shopping and forget the English word for an umbrella. How would you describe what you need?",
};

export function personalizeIntroduction(
  plan: LessonPlan,
  settings: Pick<Settings, "goal" | "practiceSituation">,
): LessonPlan {
  const opening = {
    type: "free" as const,
    prompt: settings.practiceSituation
      ? `Think about your practice goal: “${settings.practiceSituation}”. What could you say in English in that context?`
      : openingQuestions[settings.goal],
    options: [],
    answer: "Accept any relevant English reply that communicates the learner's meaning, including a short phrase.",
    explanation: "Communicating in the learner's chosen context",
  };
  return { ...plan, exercises: [opening, ...plan.exercises.slice(1)] };
}
