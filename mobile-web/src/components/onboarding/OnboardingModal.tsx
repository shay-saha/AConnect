"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { databases, Query } from "@/lib/appwrite";
import {
  DATABASE_ID,
  ONBOARDING_FLOWS_COLLECTION_ID,
  PROFILES_COLLECTION_ID,
} from "@/lib/collections";
import {
  getNextQuestionIdForMulti,
  getNextQuestionIdForSingle,
  getMemberTypeFromAnswers,
  mergeTagValues,
  parseOnboardingQuestionTree,
  questionFingerprint,
  walkTreeForIncrementalUpdate,
  type OnboardingAnswerMap,
  type OnboardingFlowDocument,
  type Question,
  type QuestionTree,
} from "@/components/onboarding/onboardingFlowLogic";

type OnboardingModalProps = {
  visible: boolean;
  communityId: string;
  userId: string;
  flowVersion: number;
  previousAnswers?: OnboardingAnswerMap | null;
  onComplete: () => Promise<void> | void;
};

const isUnknownAttributeError = (error: unknown, attribute: string): boolean => {
  const message = String((error as { message?: string })?.message || "");
  return (
    message.includes(`Unknown attribute: "${attribute}"`) ||
    message.includes(`Unknown attribute: '${attribute}'`)
  );
};

/** Try to auto-skip subsequent questions using previousAnswers. Returns the
 *  next question ID the user must answer (or null if the flow ends), and
 *  mutates tags/answerMap along the way. */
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
    // Auto-skip
    const nextTags = mergeTagValues(tags, prev.values);
    tags.clear();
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

export default function OnboardingModal({
  visible,
  communityId,
  userId,
  flowVersion,
  previousAnswers,
  onComplete,
}: OnboardingModalProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tree, setTree] = useState<QuestionTree | null>(null);
  const [currentQuestionId, setCurrentQuestionId] = useState<string | null>(null);
  const [selectedValues, setSelectedValues] = useState<string[]>([]);
  const [collectedTags, setCollectedTags] = useState<Set<string>>(new Set());
  const [resolvedFlowVersion, setResolvedFlowVersion] = useState(0);
  const [answerMap, setAnswerMap] = useState<OnboardingAnswerMap>({});
  const answerMapRef = useRef<OnboardingAnswerMap>({});

  useEffect(() => {
    if (!visible || !communityId) return;

    let cancelled = false;
    const loadFlow = async () => {
      setLoading(true);
      setError(null);
      setSelectedValues([]);
      setCollectedTags(new Set());
      setAnswerMap({});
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

        const flowDoc = response.documents?.[0] as OnboardingFlowDocument | undefined;
        const parsedTree = parseOnboardingQuestionTree(flowDoc);

        if (!parsedTree) {
          if (!cancelled) {
            setTree(null);
            setCurrentQuestionId(null);
            setError("No onboarding questionnaire found for this community.");
          }
          return;
        }

        if (!cancelled) {
          const versionValue = Number(flowDoc?.version);
          const version =
            Number.isFinite(versionValue) && versionValue > 0
              ? versionValue
              : flowVersion || 1;

          setTree(parsedTree);
          setResolvedFlowVersion(version);

          // Incremental update: auto-skip unchanged questions
          if (previousAnswers && Object.keys(previousAnswers).length > 0) {
            const walkResult = walkTreeForIncrementalUpdate(
              parsedTree,
              previousAnswers
            );

            const prefilledMap: OnboardingAnswerMap = {};
            for (const skipped of walkResult.autoSkipped) {
              const q = parsedTree.questions[skipped.questionId];
              if (q) {
                prefilledMap[skipped.questionId] = {
                  values: skipped.values,
                  fp: questionFingerprint(q),
                };
              }
            }

            setAnswerMap(prefilledMap);
            answerMapRef.current = prefilledMap;
            setCollectedTags(walkResult.collectedTags);

            if (walkResult.firstUnansweredId) {
              setCurrentQuestionId(walkResult.firstUnansweredId);
            } else {
              // All questions unchanged — auto-complete silently
              setSaving(true);
              await doSave(walkResult.collectedTags, prefilledMap, version);
              return;
            }
          } else {
            setCurrentQuestionId(parsedTree.root_question_id);
          }
        }
      } catch (loadError) {
        if (!cancelled) {
          setTree(null);
          setCurrentQuestionId(null);
          setError("Failed to load onboarding questions.");
          console.warn("[onboarding] failed to load flow:", loadError);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadFlow();
    return () => {
      cancelled = true;
    };
  }, [visible, communityId, flowVersion, previousAnswers]);

  const currentQuestion = useMemo(() => {
    if (!tree || !currentQuestionId) return null;
    return tree.questions[currentQuestionId] || null;
  }, [tree, currentQuestionId]);

  const doSave = async (
    tags: Set<string>,
    answers: OnboardingAnswerMap,
    version?: number
  ) => {
    setSaving(true);
    setError(null);
    const finalVersion = version || resolvedFlowVersion || flowVersion || 1;
    try {
      const memberType = getMemberTypeFromAnswers(answers);
      const payload: Record<string, unknown> = {
        tags: Array.from(tags),
        memberType,
        onboardingStatus: "done",
        onboardingVersion: finalVersion,
        onboardingAnswers: JSON.stringify(answers),
      };

      try {
        await databases.updateDocument(
          DATABASE_ID,
          PROFILES_COLLECTION_ID,
          userId,
          payload
        );
      } catch (saveErr) {
        if (isUnknownAttributeError(saveErr, "onboardingAnswers")) {
          // Attribute not added yet — save without it
          const { onboardingAnswers: _, ...withoutAnswers } = payload;
          try {
            await databases.updateDocument(
              DATABASE_ID,
              PROFILES_COLLECTION_ID,
              userId,
              withoutAnswers
            );
          } catch (versionErr) {
            if (isUnknownAttributeError(versionErr, "onboardingVersion")) {
                await databases.updateDocument(
                  DATABASE_ID,
                  PROFILES_COLLECTION_ID,
                  userId,
                  {
                    tags: payload.tags,
                    memberType: payload.memberType,
                    onboardingStatus: payload.onboardingStatus,
                  }
                );
              } else {
                throw versionErr;
            }
          }
        } else if (isUnknownAttributeError(saveErr, "onboardingVersion")) {
          const { onboardingVersion: _, ...withoutVersion } = payload;
          try {
            await databases.updateDocument(
              DATABASE_ID,
              PROFILES_COLLECTION_ID,
              userId,
              withoutVersion
            );
          } catch (answersErr) {
            if (isUnknownAttributeError(answersErr, "onboardingAnswers")) {
              await databases.updateDocument(
                DATABASE_ID,
                PROFILES_COLLECTION_ID,
                userId,
                {
                  tags: payload.tags,
                  memberType: payload.memberType,
                  onboardingStatus: payload.onboardingStatus,
                }
              );
            } else {
              throw answersErr;
            }
          }
        } else {
          throw saveErr;
        }
      }

      await onComplete();
    } catch (saveError) {
      setError("Failed to save onboarding answers. Please try again.");
      console.warn("[onboarding] failed to save answers:", saveError);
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
    if (!tree) return;

    // Try to auto-skip subsequent unchanged questions
    const currentMap = { ...answerMapRef.current };
    const { nextId, tags: updatedTags } = skipAhead(
      tree,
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
    setSelectedValues([]);
  };

  const handleSingleSelect = async (value: string) => {
    if (!currentQuestion) return;
    recordAnswer(currentQuestion, [value]);
    const nextTags = mergeTagValues(collectedTags, [value]);
    const nextQuestionId = getNextQuestionIdForSingle(currentQuestion, value);
    await advanceOrComplete(nextQuestionId, nextTags);
  };

  const toggleMultiValue = (value: string) => {
    setSelectedValues((prev) => {
      if (prev.includes(value)) {
        return prev.filter((item) => item !== value);
      }
      return [...prev, value];
    });
  };

  const handleMultiContinue = async () => {
    if (!currentQuestion || selectedValues.length === 0) return;
    recordAnswer(currentQuestion, [...selectedValues]);
    const nextTags = mergeTagValues(collectedTags, selectedValues);
    const nextQuestionId = getNextQuestionIdForMulti(
      currentQuestion,
      selectedValues
    );
    await advanceOrComplete(nextQuestionId, nextTags);
  };

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        background: "rgba(0,0,0,0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        style={{
          width: "min(560px, 100%)",
          background: "#050C19",
          border: "1px solid rgba(255,255,255,0.1)",
          borderRadius: 14,
          padding: 18,
        }}
      >
        <h2 style={{ marginTop: 0, color: "white", fontSize: 18 }}>
          Onboarding
        </h2>

        {loading ? (
          <p style={{ color: "#94a3b8" }}>Loading questions...</p>
        ) : null}

        {error ? (
          <p
            style={{
              color: "#fecaca",
              background: "rgba(239,68,68,0.1)",
              border: "1px solid rgba(239,68,68,0.35)",
              borderRadius: 10,
              padding: 10,
            }}
          >
            {error}
          </p>
        ) : null}

        {!loading && !error && currentQuestion ? (
          <div>
            <p style={{ color: "white", fontWeight: 600 }}>{currentQuestion.text}</p>
            <div style={{ display: "grid", gap: 8 }}>
              {currentQuestion.options.map((option) => {
                const active = selectedValues.includes(option.value);
                if (currentQuestion.type === "single_select") {
                  return (
                    <button
                      key={option.value}
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSingleSelect(option.value)}
                      style={{
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: 10,
                        border: "1px solid rgba(255,255,255,0.18)",
                        background: "#0a1628",
                        color: "white",
                        cursor: "pointer",
                      }}
                    >
                      {option.label}
                    </button>
                  );
                }

                return (
                  <label
                    key={option.value}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: "1px solid rgba(255,255,255,0.18)",
                      background: active ? "#01294D" : "#0a1628",
                      color: "white",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleMultiValue(option.value)}
                      disabled={saving}
                    />
                    <span>{option.label}</span>
                  </label>
                );
              })}
            </div>

            {currentQuestion.type === "multi_select" ? (
              <button
                type="button"
                disabled={saving || selectedValues.length === 0}
                onClick={() => void handleMultiContinue()}
                style={{
                  marginTop: 12,
                  border: "none",
                  borderRadius: 10,
                  background: selectedValues.length > 0 ? "#0ea5e9" : "#334155",
                  color: "white",
                  padding: "10px 14px",
                  cursor: selectedValues.length > 0 ? "pointer" : "not-allowed",
                }}
              >
                Continue
              </button>
            ) : null}
          </div>
        ) : null}

        {saving ? <p style={{ color: "#94a3b8" }}>Saving answers...</p> : null}
      </div>
    </div>
  );
}
