import {
  deriveOnboardingVisibility,
  getNextQuestionIdForMulti,
  getNextQuestionIdForSingle,
  mergeTagValues,
  parseOnboardingQuestionTree,
  questionFingerprint,
  parseOnboardingAnswers,
  walkTreeForIncrementalUpdate,
  type Question,
  type QuestionTree,
  type OnboardingAnswerMap,
} from "@/components/onboarding/onboardingFlowLogic";

describe("onboardingFlowLogic", () => {
  const question: Question = {
    id: "q_root",
    text: "Which year are you in?",
    type: "single_select",
    options: [
      { label: "Year 1", value: "year_1", next_question_id: "q_topics" },
      { label: "Year 2", value: "year_2", next_question_id: "q_topics" },
      { label: "Year 3+", value: "year_3_plus", next_question_id: null },
    ],
  };

  it("derives modal state for users who have not answered onboarding", () => {
    const result = deriveOnboardingVisibility({
      status: "not_answered",
      userVersion: 0,
      latestFlowVersion: 2,
      bannerDismissed: false,
    });
    expect(result).toEqual({ showModal: true, showBanner: false });
  });

  it("derives banner state when flow version increased for completed users", () => {
    const result = deriveOnboardingVisibility({
      status: "done",
      userVersion: 1,
      latestFlowVersion: 2,
      bannerDismissed: false,
    });
    expect(result).toEqual({ showModal: false, showBanner: true });
  });

  it("derives modal state for users marked as needs_update", () => {
    const result = deriveOnboardingVisibility({
      status: "needs_update",
      userVersion: 1,
      latestFlowVersion: 2,
      bannerDismissed: true,
    });
    expect(result).toEqual({ showModal: true, showBanner: false });
  });

  it("returns no modal/banner when no newer flow is available", () => {
    const result = deriveOnboardingVisibility({
      status: "done",
      userVersion: 2,
      latestFlowVersion: 2,
      bannerDismissed: false,
    });
    expect(result).toEqual({ showModal: false, showBanner: false });
  });

  it("returns next question id for single-select options", () => {
    expect(getNextQuestionIdForSingle(question, "year_1")).toBe("q_topics");
    expect(getNextQuestionIdForSingle(question, "year_3_plus")).toBeNull();
  });

  it("returns next question id for multi-select using first available selected next id", () => {
    const multiQuestion: Question = {
      id: "q_topics",
      text: "What interests you most?",
      type: "multi_select",
      options: [
        { label: "AI", value: "ai", next_question_id: null },
        { label: "Web", value: "web", next_question_id: "q_end" },
        { label: "Security", value: "security", next_question_id: "q_end" },
      ],
    };

    expect(getNextQuestionIdForMulti(multiQuestion, ["ai"])).toBeNull();
    expect(getNextQuestionIdForMulti(multiQuestion, ["web", "ai"])).toBe("q_end");
  });

  it("merges tags without duplicating values", () => {
    const merged = mergeTagValues(new Set(["year_1"]), ["year_1", "web_dev"]);
    expect(Array.from(merged).sort()).toEqual(["web_dev", "year_1"]);
  });

  it("parses onboarding tree from top-level flow fields", () => {
    const parsed = parseOnboardingQuestionTree({
      root_question_id: "q_root",
      questions: {
        q_root: question,
      },
    });

    expect(parsed).toEqual({
      root_question_id: "q_root",
      questions: {
        q_root: question,
      },
    });
  });

  it("parses onboarding tree from serialized structure field", () => {
    const parsed = parseOnboardingQuestionTree({
      structure: JSON.stringify({
        root_question_id: "q_root",
        questions: {
          q_root: question,
        },
      }),
    });

    expect(parsed).toEqual({
      root_question_id: "q_root",
      questions: {
        q_root: question,
      },
    });
  });

  it("returns null when flow structure is invalid", () => {
    const parsed = parseOnboardingQuestionTree({
      structure: JSON.stringify({
        root_question_id: "q_missing",
        questions: {
          q_root: question,
        },
      }),
    });

    expect(parsed).toBeNull();
  });
});

describe("questionFingerprint", () => {
  it("produces the same fingerprint regardless of option order", () => {
    const q1: Question = {
      id: "q1",
      text: "Pick one",
      type: "single_select",
      options: [
        { label: "A", value: "a", next_question_id: null },
        { label: "B", value: "b", next_question_id: null },
      ],
    };
    const q2: Question = {
      id: "q1",
      text: "Pick one",
      type: "single_select",
      options: [
        { label: "B", value: "b", next_question_id: null },
        { label: "A", value: "a", next_question_id: null },
      ],
    };
    expect(questionFingerprint(q1)).toBe(questionFingerprint(q2));
  });

  it("changes when question text changes", () => {
    const q1: Question = {
      id: "q1",
      text: "Original text",
      type: "single_select",
      options: [{ label: "A", value: "a", next_question_id: null }],
    };
    const q2: Question = {
      ...q1,
      text: "Changed text",
    };
    expect(questionFingerprint(q1)).not.toBe(questionFingerprint(q2));
  });

  it("changes when question type changes", () => {
    const q1: Question = {
      id: "q1",
      text: "Pick",
      type: "single_select",
      options: [{ label: "A", value: "a", next_question_id: null }],
    };
    const q2: Question = { ...q1, type: "multi_select" };
    expect(questionFingerprint(q1)).not.toBe(questionFingerprint(q2));
  });

  it("changes when option label or value changes", () => {
    const q1: Question = {
      id: "q1",
      text: "Pick",
      type: "single_select",
      options: [{ label: "A", value: "a", next_question_id: null }],
    };
    const q2: Question = {
      ...q1,
      options: [{ label: "A-changed", value: "a", next_question_id: null }],
    };
    const q3: Question = {
      ...q1,
      options: [{ label: "A", value: "a_changed", next_question_id: null }],
    };
    expect(questionFingerprint(q1)).not.toBe(questionFingerprint(q2));
    expect(questionFingerprint(q1)).not.toBe(questionFingerprint(q3));
  });

  it("is stable when only next_question_id changes", () => {
    const q1: Question = {
      id: "q1",
      text: "Pick",
      type: "single_select",
      options: [{ label: "A", value: "a", next_question_id: "q2" }],
    };
    const q2: Question = {
      ...q1,
      options: [{ label: "A", value: "a", next_question_id: "q3" }],
    };
    expect(questionFingerprint(q1)).toBe(questionFingerprint(q2));
  });
});

describe("parseOnboardingAnswers", () => {
  it("parses valid JSON answer map", () => {
    const map = { q1: { values: ["a"], fp: "x" } };
    expect(parseOnboardingAnswers(JSON.stringify(map))).toEqual(map);
  });

  it("returns null for null/undefined/empty", () => {
    expect(parseOnboardingAnswers(null)).toBeNull();
    expect(parseOnboardingAnswers(undefined)).toBeNull();
    expect(parseOnboardingAnswers("")).toBeNull();
  });

  it("returns null for invalid JSON", () => {
    expect(parseOnboardingAnswers("{bad")).toBeNull();
  });

  it("returns null for non-object JSON", () => {
    expect(parseOnboardingAnswers('"string"')).toBeNull();
    expect(parseOnboardingAnswers("[1,2]")).toBeNull();
  });
});

describe("walkTreeForIncrementalUpdate", () => {
  const tree: QuestionTree = {
    root_question_id: "q1",
    questions: {
      q1: {
        id: "q1",
        text: "Year?",
        type: "single_select",
        options: [
          { label: "Y1", value: "y1", next_question_id: "q2" },
          { label: "Y2", value: "y2", next_question_id: "q3" },
        ],
      },
      q2: {
        id: "q2",
        text: "Interests?",
        type: "multi_select",
        options: [
          { label: "AI", value: "ai", next_question_id: "q4" },
          { label: "Web", value: "web", next_question_id: "q4" },
        ],
      },
      q3: {
        id: "q3",
        text: "Goal?",
        type: "single_select",
        options: [{ label: "Learn", value: "learn", next_question_id: null }],
      },
      q4: {
        id: "q4",
        text: "Level?",
        type: "single_select",
        options: [
          { label: "Beginner", value: "beginner", next_question_id: null },
        ],
      },
    },
  };

  const fpFor = (qId: string) => questionFingerprint(tree.questions[qId]);

  it("returns root as firstUnansweredId when no previous answers exist", () => {
    const result = walkTreeForIncrementalUpdate(tree, {});
    expect(result.firstUnansweredId).toBe("q1");
    expect(result.autoSkipped).toHaveLength(0);
  });

  it("auto-skips all questions when all match", () => {
    const prev: OnboardingAnswerMap = {
      q1: { values: ["y1"], fp: fpFor("q1") },
      q2: { values: ["ai", "web"], fp: fpFor("q2") },
      q4: { values: ["beginner"], fp: fpFor("q4") },
    };
    const result = walkTreeForIncrementalUpdate(tree, prev);
    expect(result.firstUnansweredId).toBeNull();
    expect(result.autoSkipped).toHaveLength(3);
    expect(result.collectedTags).toEqual(
      new Set(["y1", "ai", "web", "beginner"])
    );
  });

  it("stops at a changed question in the middle", () => {
    const prev: OnboardingAnswerMap = {
      q1: { values: ["y1"], fp: fpFor("q1") },
      q2: { values: ["ai"], fp: "old_fingerprint" }, // changed
      q4: { values: ["beginner"], fp: fpFor("q4") },
    };
    const result = walkTreeForIncrementalUpdate(tree, prev);
    expect(result.firstUnansweredId).toBe("q2");
    expect(result.autoSkipped).toHaveLength(1);
    expect(result.collectedTags).toEqual(new Set(["y1"]));
  });

  it("stops at a new question with no previous answer", () => {
    const prev: OnboardingAnswerMap = {
      q1: { values: ["y1"], fp: fpFor("q1") },
      // q2 not answered
    };
    const result = walkTreeForIncrementalUpdate(tree, prev);
    expect(result.firstUnansweredId).toBe("q2");
    expect(result.autoSkipped).toHaveLength(1);
  });

  it("follows branching based on stored answer values", () => {
    const prev: OnboardingAnswerMap = {
      q1: { values: ["y2"], fp: fpFor("q1") },
      q3: { values: ["learn"], fp: fpFor("q3") },
    };
    const result = walkTreeForIncrementalUpdate(tree, prev);
    // q1 → y2 → q3 → learn → null (end)
    expect(result.firstUnansweredId).toBeNull();
    expect(result.autoSkipped).toHaveLength(2);
    expect(result.collectedTags).toEqual(new Set(["y2", "learn"]));
  });

  it("handles routing change without invalidating answers", () => {
    // Same questions but q1's option now routes to q3 instead of q2
    const modifiedTree: QuestionTree = {
      root_question_id: "q1",
      questions: {
        q1: {
          ...tree.questions.q1,
          options: [
            { label: "Y1", value: "y1", next_question_id: "q3" }, // changed route
            { label: "Y2", value: "y2", next_question_id: "q3" },
          ],
        },
        q3: tree.questions.q3,
      },
    };
    const prev: OnboardingAnswerMap = {
      q1: { values: ["y1"], fp: questionFingerprint(modifiedTree.questions.q1) },
      q3: { values: ["learn"], fp: questionFingerprint(modifiedTree.questions.q3) },
    };
    const result = walkTreeForIncrementalUpdate(modifiedTree, prev);
    expect(result.firstUnansweredId).toBeNull();
    expect(result.autoSkipped).toHaveLength(2);
  });
});
