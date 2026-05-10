import type { OnboardingStatus } from "@/lib/auth/authTypes";
import { normalizeMemberType, splitMemberTypeAndTags, type MemberType } from "@/lib/memberType";

export type QuestionOption = {
  label: string;
  value: string;
  next_question_id: string | null;
};

export type Question = {
  id: string;
  text: string;
  type: "single_select" | "multi_select";
  options: QuestionOption[];
};

export type QuestionTree = {
  root_question_id: string;
  questions: Record<string, Question>;
};

export type OnboardingFlowDocument = {
  root_question_id?: unknown;
  questions?: unknown;
  structure?: unknown;
  version?: unknown;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const parseQuestionTreeCandidate = (value: unknown): QuestionTree | null => {
  if (!isRecord(value)) return null;

  const rootQuestionId = value.root_question_id;
  const questions = value.questions;

  if (!isNonEmptyString(rootQuestionId) || !isRecord(questions)) {
    return null;
  }

  if (!Object.prototype.hasOwnProperty.call(questions, rootQuestionId)) {
    return null;
  }

  return {
    root_question_id: rootQuestionId,
    questions: questions as Record<string, Question>,
  };
};

export const parseOnboardingQuestionTree = (
  flowDoc: OnboardingFlowDocument | null | undefined
): QuestionTree | null => {
  if (!flowDoc) return null;

  const directTree = parseQuestionTreeCandidate(flowDoc);
  if (directTree) return directTree;

  if (typeof flowDoc.structure === "string") {
    try {
      return parseQuestionTreeCandidate(JSON.parse(flowDoc.structure));
    } catch {
      return null;
    }
  }

  return parseQuestionTreeCandidate(flowDoc.structure);
};

export const mergeTagValues = (
  existingValues: Iterable<string>,
  incomingValues: string[]
): Set<string> => {
  const next = new Set<string>(existingValues);
  const { tags } = splitMemberTypeAndTags(incomingValues);
  for (const tag of tags) {
    next.add(tag);
  }
  return next;
};

export const getMemberTypeFromAnswers = (
  answers: OnboardingAnswerMap
): MemberType | null => {
  for (const entry of Object.values(answers)) {
    for (const value of entry.values) {
      const memberType = normalizeMemberType(value);
      if (memberType) return memberType;
    }
  }
  return null;
};

export const getNextQuestionIdForSingle = (
  question: Question,
  selectedValue: string
): string | null => {
  const option = question.options.find((item) => item.value === selectedValue);
  return option?.next_question_id || null;
};

export const getNextQuestionIdForMulti = (
  question: Question,
  selectedValues: string[]
): string | null => {
  const selectedSet = new Set(selectedValues);
  const nextIds = question.options
    .filter((option) => selectedSet.has(option.value))
    .map((option) => option.next_question_id)
    .filter((id): id is string => Boolean(id));

  if (nextIds.length === 0) {
    return null;
  }
  return nextIds[0];
};

// --- Incremental onboarding update support ---

export type OnboardingAnswerEntry = {
  values: string[];
  fp: string;
};

export type OnboardingAnswerMap = Record<string, OnboardingAnswerEntry>;

export const questionFingerprint = (q: Question): string => {
  const sortedOpts = [...q.options].sort((a, b) =>
    a.value.localeCompare(b.value)
  );
  return JSON.stringify({
    t: q.text,
    y: q.type,
    o: sortedOpts.map((o) => [o.label, o.value]),
  });
};

export const parseOnboardingAnswers = (
  raw: string | null | undefined
): OnboardingAnswerMap | null => {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return null;
    return parsed as OnboardingAnswerMap;
  } catch {
    return null;
  }
};

export type IncrementalWalkResult = {
  autoSkipped: { questionId: string; values: string[] }[];
  firstUnansweredId: string | null;
  collectedTags: Set<string>;
};

export const walkTreeForIncrementalUpdate = (
  tree: QuestionTree,
  previousAnswers: OnboardingAnswerMap
): IncrementalWalkResult => {
  const autoSkipped: { questionId: string; values: string[] }[] = [];
  const collectedTags = new Set<string>();
  let currentId: string | null = tree.root_question_id;
  const visited = new Set<string>();

  while (currentId) {
    if (visited.has(currentId)) break;
    visited.add(currentId);

    const question = tree.questions[currentId];
    if (!question) break;

    const prev = previousAnswers[currentId];
    const currentFp = questionFingerprint(question);

    if (!prev || prev.fp !== currentFp) {
      return { autoSkipped, firstUnansweredId: currentId, collectedTags };
    }

    autoSkipped.push({ questionId: currentId, values: prev.values });
    const nextTags = mergeTagValues(collectedTags, prev.values);
    collectedTags.clear();
    for (const tag of nextTags) collectedTags.add(tag);

    if (question.type === "single_select") {
      currentId = getNextQuestionIdForSingle(question, prev.values[0]);
    } else {
      currentId = getNextQuestionIdForMulti(question, prev.values);
    }
  }

  return { autoSkipped, firstUnansweredId: null, collectedTags };
};

export const deriveOnboardingVisibility = (input: {
  status?: OnboardingStatus | null;
  userVersion?: number | null;
  latestFlowVersion: number;
  bannerDismissed: boolean;
}): { showModal: boolean; showBanner: boolean } => {
  const status = input.status || "not_answered";
  const userVersion = input.userVersion || 0;
  const hasNewerVersion = input.latestFlowVersion > userVersion;

  if (input.latestFlowVersion <= 0) {
    return { showModal: false, showBanner: false };
  }

  if (status === "not_answered") {
    return { showModal: true, showBanner: false };
  }

  if (status === "needs_update") {
    return { showModal: true, showBanner: false };
  }

  if (status === "done" && hasNewerVersion && !input.bannerDismissed) {
    return { showModal: false, showBanner: true };
  }

  return { showModal: false, showBanner: false };
};
