import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  Alert,
} from "react-native";
import {
  databases,
  DATABASE_ID,
  PROFILES_COLLECTION_ID,
} from "../lib/appwrite";
import { Query } from "react-native-appwrite";
import { normalizeMemberType, splitMemberTypeAndTags } from "../lib/memberType";

const ONBOARDING_FLOWS_COLLECTION_ID =
  process.env.EXPO_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID || "onboarding_flows";

interface QuestionOption {
  label: string;
  value: string;
  next_question_id: string | null;
}

interface Question {
  id: string;
  text: string;
  type: "single_select" | "multi_select";
  options: QuestionOption[];
}

interface QuestionTree {
  root_question_id: string;
  questions: Record<string, Question>;
}

/** Check whether a value is a plain object record. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Check whether a value is a non-empty string after trimming. */
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

/** Validate a possible onboarding tree object shape. */
const parseQuestionTreeCandidate = (value: unknown): QuestionTree | null => {
  if (!isRecord(value)) return null;

  const rootQuestionId = value.root_question_id;
  const questions = value.questions;

  if (!isNonEmptyString(rootQuestionId) || !isRecord(questions)) return null;
  if (!Object.prototype.hasOwnProperty.call(questions, rootQuestionId))
    return null;

  return {
    root_question_id: rootQuestionId,
    questions: questions as Record<string, Question>,
  };
};

/** Parse the onboarding question tree from a flow document or its serialized structure. */
const parseOnboardingQuestionTree = (flowDoc: any): QuestionTree | null => {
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

type HistoryFrame = {
  questionId: string;
  answerMap: OnboardingAnswerMap;
  tags: string[];
};

/** Deep-clone the onboarding answer map for history snapshots. */
const cloneAnswerMap = (m: OnboardingAnswerMap): OnboardingAnswerMap =>
  JSON.parse(JSON.stringify(m));

type OnboardingAnswerEntry = {
  values: string[];
  fp: string;
};

type OnboardingAnswerMap = Record<string, OnboardingAnswerEntry>;

/** Build a stable fingerprint for a question so changes can invalidate old answers. */
const questionFingerprint = (q: Question): string => {
  const sortedOpts = [...q.options].sort((a, b) =>
    a.value.localeCompare(b.value)
  );
  return JSON.stringify({
    t: q.text,
    y: q.type,
    o: sortedOpts.map((o) => [o.label, o.value]),
  });
};

/** Parse persisted onboarding answers from a stored JSON string. */
const parseOnboardingAnswers = (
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

/** Recover the member type encoded in a set of onboarding answers. */
const getMemberTypeFromAnswers = (
  answers: OnboardingAnswerMap
): "student" | "alumni" | null => {
  for (const entry of Object.values(answers)) {
    for (const value of entry.values) {
      const memberType = normalizeMemberType(value);
      if (memberType) return memberType;
    }
  }
  return null;
};

/** Resolve the next question after a single-select answer. */
const getNextQuestionIdForSingle = (
  question: Question,
  selectedValue: string
): string | null => {
  const option = question.options.find((item) => item.value === selectedValue);
  return option?.next_question_id || null;
};

/** Resolve the next question after a multi-select answer set. */
const getNextQuestionIdForMulti = (
  question: Question,
  selectedValues: string[]
): string | null => {
  const selectedSet = new Set(selectedValues);
  const nextIds = question.options
    .filter((option) => selectedSet.has(option.value))
    .map((option) => option.next_question_id)
    .filter((id): id is string => Boolean(id));
  return nextIds.length > 0 ? nextIds[0] : null;
};

type IncrementalWalkResult = {
  autoSkipped: { questionId: string; values: string[] }[];
  firstUnansweredId: string | null;
  collectedTags: Set<string>;
};

/** Walk unchanged onboarding answers to find the first question that needs updating. */
const walkTreeForIncrementalUpdate = (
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
    const nextTags = splitMemberTypeAndTags(prev.values).tags;
    for (const tag of nextTags) collectedTags.add(tag);

    if (question.type === "single_select") {
      currentId = getNextQuestionIdForSingle(question, prev.values[0]);
    } else {
      currentId = getNextQuestionIdForMulti(question, prev.values);
    }
  }

  return { autoSkipped, firstUnansweredId: null, collectedTags };
};

/** Auto-skip later unchanged questions after the current answer is recorded. */
const skipAhead = (
  tree: QuestionTree,
  startId: string | null,
  previousAnswers: OnboardingAnswerMap | null | undefined,
  tags: Set<string>,
  answerMap: OnboardingAnswerMap
): { nextId: string | null; tags: Set<string> } => {
  let currentId = startId;
  const visited = new Set<string>();
  while (currentId && previousAnswers) {
    if (visited.has(currentId)) break;
    visited.add(currentId);
    const q = tree.questions[currentId];
    if (!q) break;
    const prev = previousAnswers[currentId];
    if (!prev || prev.fp !== questionFingerprint(q)) break;
    const nextTags = splitMemberTypeAndTags(prev.values).tags;
    for (const tag of nextTags) tags.add(tag);
    answerMap[currentId] = { values: prev.values, fp: prev.fp };
    if (q.type === "single_select") {
      currentId = getNextQuestionIdForSingle(q, prev.values[0]);
    } else {
      currentId = getNextQuestionIdForMulti(q, prev.values);
    }
  }
  return { nextId: currentId, tags };
};

export { parseOnboardingAnswers };
export type { OnboardingAnswerMap };

interface OnboardingModalProps {
  visible: boolean;
  communityId: string;
  userId: string;
  onComplete: (options?: { skipped?: boolean }) => void;
  flowVersion?: number;
  previousAnswers?: OnboardingAnswerMap | null;
  existingMemberType?: string | null;
}

/** Render and save the onboarding questionnaire for new or updated flows. */
export default function OnboardingModal({
  visible,
  communityId,
  userId,
  onComplete,
  flowVersion,
  previousAnswers,
  existingMemberType,
}: OnboardingModalProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [questionTree, setQuestionTree] = useState<QuestionTree | null>(null);
  const [currentQuestionId, setCurrentQuestionId] = useState<string | null>(null);
  const [collectedTags, setCollectedTags] = useState<Set<string>>(new Set());
  const [multiSelectAnswers, setMultiSelectAnswers] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [currentFlowVersion, setCurrentFlowVersion] = useState<number>(flowVersion || 0);
  const [answerMap, setAnswerMap] = useState<OnboardingAnswerMap>({});
  const answerMapRef = useRef<OnboardingAnswerMap>({});
  const [historyStack, setHistoryStack] = useState<HistoryFrame[]>([]);
  const historyRef = useRef<HistoryFrame[]>([]);
  const hasCapturedMemberType =
    normalizeMemberType(existingMemberType) !== null ||
    getMemberTypeFromAnswers(answerMap) !== null;

  /** Push a question snapshot onto the back-navigation history stack. */
  const pushHistory = (frame: HistoryFrame) => {
    const next = [...historyRef.current, frame];
    historyRef.current = next;
    setHistoryStack(next);
  };

  /** Pop the most recent history frame for back navigation. */
  const popHistory = (): HistoryFrame | null => {
    const curr = historyRef.current;
    if (curr.length === 0) return null;
    const last = curr[curr.length - 1];
    const next = curr.slice(0, -1);
    historyRef.current = next;
    setHistoryStack(next);
    return last;
  };

  /** Restore the previous onboarding question and answer snapshot. */
  const handleBack = () => {
    const prev = popHistory();
    if (!prev) return;

    // Restore
    answerMapRef.current = prev.answerMap;
    setAnswerMap(prev.answerMap);

    setCollectedTags(new Set(prev.tags));
    setCurrentQuestionId(prev.questionId);
    // multiSelect state will be restored by the effect in step #4
  };

  useEffect(() => {
    if (visible && communityId) {
      fetchOnboardingFlow();
    }
  }, [visible, communityId, previousAnswers]);

  useEffect(() => {
  if (!questionTree || !currentQuestionId) return;
  const q = questionTree.questions[currentQuestionId];
  if (!q) return;

  if (q.type === "multi_select") {
    const existing = answerMapRef.current[currentQuestionId]?.values ?? [];
    setMultiSelectAnswers(new Set(existing));
  } else {
    setMultiSelectAnswers(new Set());
  }
}, [questionTree, currentQuestionId]);

  /** Load the latest onboarding flow and prefill unchanged answers when possible. */
  const fetchOnboardingFlow = async () => {
    setLoading(true);
    setError(null);
    setAnswerMap({});
    setHistoryStack([]);
    historyRef.current = [];
    answerMapRef.current = {};

    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        ONBOARDING_FLOWS_COLLECTION_ID,
        [
          Query.equal("communityId", communityId),
          Query.orderDesc("version"),
          Query.limit(1),
        ]
      );

      if (response.documents.length > 0) {
        const flowDoc = response.documents[0];
        const structure = parseOnboardingQuestionTree(flowDoc);
        if (!structure) {
          setQuestionTree(null);
          setCurrentQuestionId(null);
          setError(
            "Invalid onboarding flow format. Please ask your admin to fix the flow."
          );
          return;
        }
        setQuestionTree(structure);
        setCollectedTags(new Set());
        setMultiSelectAnswers(new Set());
        const versionValue = Number(flowDoc.version);
        setCurrentFlowVersion(
          Number.isFinite(versionValue) && versionValue > 0
            ? versionValue
            : flowVersion || 1
        );

        // Incremental update: auto-skip unchanged questions
        if (previousAnswers && Object.keys(previousAnswers).length > 0) {
          const walkResult = walkTreeForIncrementalUpdate(structure, previousAnswers);
          // Build prefilled map + history frames in order
          let runningMap: OnboardingAnswerMap = {};
          let runningTags = new Set<string>();
          const frames: HistoryFrame[] = [];

          for (const skipped of walkResult.autoSkipped) {
            const q = structure.questions[skipped.questionId];
            if (!q) continue;

            // add this answer into running state
            runningMap = {
              ...runningMap,
              [skipped.questionId]: {
                values: skipped.values,
                fp: questionFingerprint(q),
              },
            };
            const nextTags = splitMemberTypeAndTags(skipped.values).tags;
            for (const tag of nextTags) {
              runningTags.add(tag);
            }

            // snapshot AFTER this question is answered (so Back shows it filled)
            frames.push({
              questionId: skipped.questionId,
              answerMap: cloneAnswerMap(runningMap),
              tags: Array.from(runningTags),
            });
          }

          // Apply state
          setAnswerMap(runningMap);
          answerMapRef.current = runningMap;
          setCollectedTags(runningTags);

          // Seed history stack so user can back into auto-skipped questions
          setHistoryStack(frames);
          historyRef.current = frames;

          if (walkResult.firstUnansweredId) {
            setCurrentQuestionId(walkResult.firstUnansweredId);
          } else {
            setSaving(true);
            await doSave(runningTags, runningMap);
            return;
          }
          

        }
         else {
          setCurrentQuestionId(structure.root_question_id);
        }
      } else {
        setError(
          `No onboarding questionnaire found for this community. Please ask your admin to create one.`
        );
      }
    } catch (err: any) {
      console.error("[Onboarding] Failed to fetch onboarding flow:", err);
      const errorMsg = err?.message || "Unknown error";
      setError(`Failed to load questions.\n\nError: ${errorMsg}`);
    } finally {
      setLoading(false);
    }
  };

  const isUnknownAttr = (err: any, attr: string): boolean => {
    const msg = String(err?.message || "");
    return (
      msg.includes(`Unknown attribute: "${attr}"`) ||
      msg.includes(`Unknown attribute: '${attr}'`)
    );
  };

  const doSave = async (
    tags: Set<string>,
    answers: OnboardingAnswerMap,
    version?: number
  ) => {
    setSaving(true);
    setError(null);
    const finalVersion = version || currentFlowVersion;

    try {
      const tagsArray = Array.from(tags);
      const answersJson = JSON.stringify(answers);
      const memberType = getMemberTypeFromAnswers(answers);

      try {
        await databases.updateDocument(DATABASE_ID, PROFILES_COLLECTION_ID, userId, {
          tags: tagsArray,
          memberType,
          onboardingStatus: "done",
          onboardingVersion: finalVersion,
          onboardingAnswers: answersJson,
        });
      } catch (saveErr: any) {
        if (isUnknownAttr(saveErr, "onboardingAnswers")) {
          // onboardingAnswers attribute not yet created — save without it
          try {
            await databases.updateDocument(DATABASE_ID, PROFILES_COLLECTION_ID, userId, {
              tags: tagsArray,
              memberType,
              onboardingStatus: "done",
              onboardingVersion: finalVersion,
            });
          } catch (versionErr: any) {
            if (isUnknownAttr(versionErr, "onboardingVersion")) {
              await databases.updateDocument(DATABASE_ID, PROFILES_COLLECTION_ID, userId, {
                tags: tagsArray,
                memberType,
                onboardingStatus: "done",
              });
            } else {
              throw versionErr;
            }
          }
        } else if (isUnknownAttr(saveErr, "onboardingVersion")) {
          // onboardingVersion missing — try without it but keep onboardingAnswers
          try {
            await databases.updateDocument(DATABASE_ID, PROFILES_COLLECTION_ID, userId, {
              tags: tagsArray,
              memberType,
              onboardingStatus: "done",
              onboardingAnswers: answersJson,
            });
          } catch (answersErr: any) {
            if (isUnknownAttr(answersErr, "onboardingAnswers")) {
              await databases.updateDocument(DATABASE_ID, PROFILES_COLLECTION_ID, userId, {
                tags: tagsArray,
                memberType,
                onboardingStatus: "done",
              });
            } else {
              throw answersErr;
            }
          }
        } else {
          throw saveErr;
        }
      }

      onComplete();
    } catch (err: any) {
      console.error("Failed to save tags:", err);
      setError("Failed to save your answers. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const recordAnswer = (question: Question, values: string[]) => {
    const entry = { values, fp: questionFingerprint(question) };
    const next = { ...answerMapRef.current, [question.id]: entry };
    answerMapRef.current = next;
    setAnswerMap(next);
  };

  const advanceOrComplete = async (
    nextQuestionId: string | null,
    tags: Set<string>
  ) => {
    if (!questionTree) return;

    const currentMap = { ...answerMapRef.current };
    const { nextId, tags: updatedTags } = skipAhead(
      questionTree,
      nextQuestionId,
      previousAnswers ?? null,
      new Set(tags),
      currentMap
    );
    setAnswerMap(currentMap);
    answerMapRef.current = currentMap;

    if (!nextId) {
      await doSave(updatedTags, currentMap);
      return;
    }

    setCollectedTags(updatedTags);
    setCurrentQuestionId(nextId);
    setMultiSelectAnswers(new Set());
  };

  const handleSingleSelect = async (option: QuestionOption) => {
    if (saving) return;
    if (!questionTree || !currentQuestionId) return;
    const question = questionTree.questions[currentQuestionId];
    if (!question) return;

    recordAnswer(question, [option.value]);

    const newTags = new Set(collectedTags);
    for (const tag of splitMemberTypeAndTags([option.value]).tags) {
      newTags.add(tag);
    }

    pushHistory({
      questionId: question.id,
      answerMap: cloneAnswerMap(answerMapRef.current),
      tags: Array.from(newTags),
    });

    const nextQuestionId = getNextQuestionIdForSingle(question, option.value);
    await advanceOrComplete(nextQuestionId, newTags);
  };

  const toggleMultiSelectOption = (value: string) => {
    const newAnswers = new Set(multiSelectAnswers);
    if (newAnswers.has(value)) {
      newAnswers.delete(value);
    } else {
      newAnswers.add(value);
    }
    setMultiSelectAnswers(newAnswers);
  };

  const handleMultiSelectContinue = async (question: Question) => {
    if (saving || multiSelectAnswers.size === 0) return;
    const selectedValues = Array.from(multiSelectAnswers);
    recordAnswer(question, selectedValues);

    const newTags = new Set(collectedTags);
    for (const tag of splitMemberTypeAndTags(multiSelectAnswers).tags) {
      newTags.add(tag);
    }

    pushHistory({
      questionId: question.id,
      answerMap: cloneAnswerMap(answerMapRef.current),
      tags: Array.from(newTags),
    });

    const nextQuestionId = getNextQuestionIdForMulti(question, selectedValues);
    await advanceOrComplete(nextQuestionId, newTags);
  };

  const handleSkip = () => {
    if (!hasCapturedMemberType) {
      Alert.alert(
        "Role Required",
        "Please answer whether you are a student or alumni before skipping the rest of onboarding."
      );
      return;
    }

    Alert.alert(
      "Skip Onboarding?",
      "If you skip, you will be matched randomly with other members. You can start onboarding again in Settings.",
      [
        {
          text: "Cancel",
          style: "cancel",
        },
        {
          text: "Skip for Now",
          style: "destructive",
          onPress: () => {
            onComplete({ skipped: true });
          },
        },
      ]
    );
  };

  const renderCurrentQuestion = () => {
    if (!questionTree || !currentQuestionId) return null;

    const question = questionTree.questions[currentQuestionId];
    if (!question) {
      return (
        <View className="flex-1 items-center justify-center px-6">
          <Text className="text-red-400 text-center">
            Question not found in flow.
          </Text>
        </View>
      );
    }

    return (
      <View className="flex-1">
        {/* Question Text */}
        <Text className="text-white text-xl font-bold text-center mb-8 px-4">
          {question.text}
        </Text>

        {/* Options */}
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingHorizontal: 16 }}
          showsVerticalScrollIndicator={false}
        >
          {question.type === "single_select" ? (
            // Single Select - each option is a button that advances
            <View className="space-y-3">
              {question.options.map((option) => (
                <TouchableOpacity
                  key={option.value}
                  onPress={() => void handleSingleSelect(option)}
                  disabled={saving}
                  className="bg-[#0a1628] border border-white/10 rounded-xl p-4 active:bg-[#01294D]"
                >
                  <Text className="text-white text-center text-lg font-medium">
                    {option.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            // Multi Select - checkboxes with continue button
            <View>
              <View className="space-y-3 mb-6">
                {question.options.map((option) => {
                  const isSelected = multiSelectAnswers.has(option.value);
                  return (
                    <TouchableOpacity
                      key={option.value}
                      onPress={() => toggleMultiSelectOption(option.value)}
                      disabled={saving}
                      className={`flex-row items-center border rounded-xl p-4 ${
                        isSelected
                          ? "bg-[#01294D] border-[#5eb3f8]"
                          : "bg-[#0a1628] border-white/10"
                      }`}
                    >
                      {/* Checkbox indicator */}
                      <View
                        className={`w-6 h-6 rounded border-2 mr-3 items-center justify-center ${
                          isSelected ? "bg-[#5eb3f8] border-[#5eb3f8]" : "border-slate-400"
                        }`}
                      >
                        {isSelected && <Text className="text-white text-sm">✓</Text>}
                      </View>
                      <Text className="text-white text-lg font-medium flex-1">
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Continue Button for Multi-Select */}
              <TouchableOpacity
                onPress={() => void handleMultiSelectContinue(question)}
                disabled={saving || multiSelectAnswers.size === 0}
                className={`rounded-xl p-4 ${
                  multiSelectAnswers.size > 0
                    ? "bg-[#5eb3f8]"
                    : "bg-slate-600 opacity-50"
                }`}
              >
                <Text className="text-white text-center text-lg font-semibold">
                  Continue ({multiSelectAnswers.size} selected)
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
    >
      <View className="flex-1 bg-[#000814]">
        {/* Header */}
        <View className="bg-[#050C19] border-b border-white/10 px-4 pt-14 pb-4">
          <View className="flex-row items-center justify-between">
            <TouchableOpacity
              onPress={handleBack}
              disabled={historyStack.length === 0}
            >
              <Text
                className={`text-base ${
                  historyStack.length === 0 ? "text-slate-600" : "text-slate-400"
                }`}
              >
                Back
              </Text>
            </TouchableOpacity>

            <Text className="text-white font-bold text-xl">Tell Us About You</Text>

            <TouchableOpacity onPress={handleSkip}>
              <Text
                className={`text-base ${
                  hasCapturedMemberType ? "text-slate-400" : "text-slate-500"
                }`}
              >
                Skip
              </Text>
            </TouchableOpacity>
          </View>
          <Text className="text-slate-400 text-sm mt-1">
            Help us match you with the right people
          </Text>
        </View>

        {/* Content */}
        <View className="flex-1 py-6">
          {loading ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator size="large" color="#5eb3f8" />
              <Text className="text-slate-400 mt-4">Loading questions...</Text>
            </View>
          ) : error ? (
            <View className="flex-1 items-center justify-center px-6">
              <Text className="text-red-400 text-center mb-4">{error}</Text>
              <TouchableOpacity
                onPress={fetchOnboardingFlow}
                className="bg-[#01294D] px-6 py-3 rounded-lg"
              >
                <Text className="text-white font-medium">Try Again</Text>
              </TouchableOpacity>
            </View>
          ) : saving ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator size="large" color="#5eb3f8" />
              <Text className="text-slate-400 mt-4">Saving your answers...</Text>
            </View>
          ) : (
            renderCurrentQuestion()
          )}
        </View>

        {/* Progress indicator - show collected tags */}
        {collectedTags.size > 0 && !loading && !saving && (
          <View className="bg-[#050C19] border-t border-white/10 px-4 py-3">
            <Text className="text-slate-400 text-xs mb-2">Your tags:</Text>
            <View className="flex-row flex-wrap gap-2">
              {Array.from(collectedTags).map((tag) => (
                <View
                  key={tag}
                  className="bg-[#01294D] px-3 py-1 rounded-full"
                >
                  <Text className="text-[#5eb3f8] text-sm">{tag}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}
