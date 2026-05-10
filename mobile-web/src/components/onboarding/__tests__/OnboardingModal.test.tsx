import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import OnboardingModal from "@/components/onboarding/OnboardingModal";
import {
  questionFingerprint,
  type OnboardingAnswerMap,
} from "@/components/onboarding/onboardingFlowLogic";

jest.mock("@/lib/appwrite", () => ({
  databases: {
    listDocuments: jest.fn(),
    updateDocument: jest.fn(),
  },
  Query: {
    equal: jest.fn((field: string, value: string) => ({ field, value })),
    orderDesc: jest.fn((field: string) => ({ orderDesc: field })),
    limit: jest.fn((value: number) => ({ limit: value })),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  ONBOARDING_FLOWS_COLLECTION_ID: "onboarding_flows",
  PROFILES_COLLECTION_ID: "profiles",
}));

const { databases } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    listDocuments: jest.Mock;
    updateDocument: jest.Mock;
  };
};

const singleSelectFlow = {
  documents: [
    {
      root_question_id: "q1",
      version: 4,
      questions: {
        q1: {
          id: "q1",
          text: "Pick one",
          type: "single_select",
          options: [{ label: "Alumni", value: "alumni", next_question_id: null }],
        },
      },
    },
  ],
};

const multiSelectFlow = {
  documents: [
    {
      root_question_id: "q1",
      version: 5,
      questions: {
        q1: {
          id: "q1",
          text: "Pick interests",
          type: "multi_select",
          options: [
            { label: "AI", value: "ai", next_question_id: null },
            { label: "Music", value: "music", next_question_id: null },
          ],
        },
      },
    },
  ],
};

const flowStoredInStructureField = {
  documents: [
    {
      version: 6,
      structure: JSON.stringify({
        root_question_id: "q1",
        questions: {
          q1: {
            id: "q1",
            text: "Pick one",
            type: "single_select",
            options: [{ label: "Alumni", value: "alumni", next_question_id: null }],
          },
        },
      }),
    },
  ],
};

describe("OnboardingModal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns null when not visible", () => {
    const { container } = render(
      <OnboardingModal
        visible={false}
        communityId="community-1"
        userId="user-1"
        flowVersion={1}
        onComplete={jest.fn()}
      />
    );

    expect(container).toBeEmptyDOMElement();
  });

  it("completes single-select onboarding and saves tags", async () => {
    databases.listDocuments.mockResolvedValue(singleSelectFlow);
    databases.updateDocument.mockResolvedValue({});
    const onComplete = jest.fn().mockResolvedValue(undefined);

    render(
      <OnboardingModal
        visible
        communityId="community-1"
        userId="user-1"
        flowVersion={1}
        onComplete={onComplete}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Pick one")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Alumni" }));

    await waitFor(() => {
      expect(databases.updateDocument).toHaveBeenCalledWith(
        "db",
        "profiles",
        "user-1",
        expect.objectContaining({
          tags: [],
          memberType: "alumni",
          onboardingStatus: "done",
          onboardingVersion: 4,
        })
      );
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("falls back when onboardingVersion attribute is missing in schema", async () => {
    databases.listDocuments.mockResolvedValue(singleSelectFlow);
    databases.updateDocument
      .mockRejectedValueOnce(new Error('Unknown attribute: "onboardingVersion"'))
      .mockResolvedValueOnce({});

    render(
      <OnboardingModal
        visible
        communityId="community-1"
        userId="user-1"
        flowVersion={1}
        onComplete={jest.fn().mockResolvedValue(undefined)}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Pick one")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Alumni" }));

    await waitFor(() => {
      expect(databases.updateDocument).toHaveBeenNthCalledWith(2, "db", "profiles", "user-1",
        expect.objectContaining({
          tags: [],
          memberType: "alumni",
          onboardingStatus: "done",
        })
      );
    });
  });

  it("handles multi-select onboarding with continue", async () => {
    databases.listDocuments.mockResolvedValue(multiSelectFlow);
    databases.updateDocument.mockResolvedValue({});

    render(
      <OnboardingModal
        visible
        communityId="community-1"
        userId="user-1"
        flowVersion={1}
        onComplete={jest.fn().mockResolvedValue(undefined)}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Pick interests")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("checkbox", { name: "AI" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() => {
      expect(databases.updateDocument).toHaveBeenCalledWith(
        "db",
        "profiles",
        "user-1",
        expect.objectContaining({
          tags: ["ai"],
          onboardingStatus: "done",
          onboardingVersion: 5,
        })
      );
    });
  });

  it("loads and saves onboarding flow when questionnaire is stored in structure JSON", async () => {
    databases.listDocuments.mockResolvedValue(flowStoredInStructureField);
    databases.updateDocument.mockResolvedValue({});

    render(
      <OnboardingModal
        visible
        communityId="community-1"
        userId="user-1"
        flowVersion={1}
        onComplete={jest.fn().mockResolvedValue(undefined)}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Pick one")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Alumni" }));

    await waitFor(() => {
      expect(databases.updateDocument).toHaveBeenCalledWith(
        "db",
        "profiles",
        "user-1",
        expect.objectContaining({
          tags: [],
          memberType: "alumni",
          onboardingStatus: "done",
          onboardingVersion: 6,
        })
      );
    });
  });

  it("saves onboardingAnswers JSON with correct question fingerprints", async () => {
    databases.listDocuments.mockResolvedValue(singleSelectFlow);
    databases.updateDocument.mockResolvedValue({});

    render(
      <OnboardingModal
        visible
        communityId="community-1"
        userId="user-1"
        flowVersion={1}
        onComplete={jest.fn().mockResolvedValue(undefined)}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Pick one")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Alumni" }));

    await waitFor(() => {
      const call = databases.updateDocument.mock.calls[0];
      const payload = call[3];
      expect(payload).toHaveProperty("onboardingAnswers");
      const answers = JSON.parse(payload.onboardingAnswers);
      expect(answers.q1).toBeDefined();
      expect(answers.q1.values).toEqual(["alumni"]);
      const expectedFp = questionFingerprint(
        singleSelectFlow.documents[0].questions.q1 as any
      );
      expect(answers.q1.fp).toBe(expectedFp);
    });
  });

  it("falls back preserving onboardingAnswers when only onboardingVersion is missing", async () => {
    databases.listDocuments.mockResolvedValue(singleSelectFlow);
    databases.updateDocument
      .mockRejectedValueOnce(new Error('Unknown attribute: "onboardingVersion"'))
      .mockResolvedValueOnce({});

    render(
      <OnboardingModal
        visible
        communityId="community-1"
        userId="user-1"
        flowVersion={1}
        onComplete={jest.fn().mockResolvedValue(undefined)}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Pick one")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Alumni" }));

    await waitFor(() => {
      const secondCall = databases.updateDocument.mock.calls[1];
      const payload = secondCall[3];
      // onboardingVersion should be absent but onboardingAnswers preserved
      expect(payload).not.toHaveProperty("onboardingVersion");
      expect(payload).toHaveProperty("onboardingAnswers");
      expect(payload.tags).toEqual([]);
      expect(payload.memberType).toBe("alumni");
      expect(payload.onboardingStatus).toBe("done");
    });
  });
});

// --- Incremental update / auto-skip tests ---

const twoQuestionFlow = {
  documents: [
    {
      root_question_id: "q1",
      version: 3,
      questions: {
        q1: {
          id: "q1",
          text: "Your role?",
          type: "single_select" as const,
          options: [
            { label: "Student", value: "student", next_question_id: "q2" },
            { label: "Alumni", value: "alumni", next_question_id: "q2" },
          ],
        },
        q2: {
          id: "q2",
          text: "Your interest?",
          type: "single_select" as const,
          options: [
            { label: "Tech", value: "tech", next_question_id: null },
            { label: "Art", value: "art", next_question_id: null },
          ],
        },
      },
    },
  ],
};

const fpQ1 = questionFingerprint(twoQuestionFlow.documents[0].questions.q1 as any);
const fpQ2 = questionFingerprint(twoQuestionFlow.documents[0].questions.q2 as any);

describe("OnboardingModal incremental updates", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("auto-skips unchanged questions and shows only new ones", async () => {
    databases.listDocuments.mockResolvedValue(twoQuestionFlow);
    databases.updateDocument.mockResolvedValue({});

    // User previously answered q1 but q2 is new or changed
    const previousAnswers: OnboardingAnswerMap = {
      q1: { values: ["student"], fp: fpQ1 },
    };

    render(
      <OnboardingModal
        visible
        communityId="community-1"
        userId="user-1"
        flowVersion={3}
        previousAnswers={previousAnswers}
        onComplete={jest.fn().mockResolvedValue(undefined)}
      />
    );

    // Should skip q1 and show q2 directly
    await waitFor(() => {
      expect(screen.getByText("Your interest?")).toBeInTheDocument();
    });
    // q1 should NOT be shown
    expect(screen.queryByText("Your role?")).not.toBeInTheDocument();

    // Answer q2
    fireEvent.click(screen.getByRole("button", { name: "Tech" }));

    await waitFor(() => {
      const call = databases.updateDocument.mock.calls[0];
      const payload = call[3];
      expect(payload.tags).toEqual(["tech"]);
      expect(payload.memberType).toBe("student");
      // Answer map should include both questions
      const answers = JSON.parse(payload.onboardingAnswers);
      expect(answers.q1).toBeDefined();
      expect(answers.q1.values).toEqual(["student"]);
      expect(answers.q2).toBeDefined();
      expect(answers.q2.values).toEqual(["tech"]);
    });
  });

  it("auto-completes silently when all questions are unchanged", async () => {
    databases.listDocuments.mockResolvedValue(twoQuestionFlow);
    databases.updateDocument.mockResolvedValue({});
    const onComplete = jest.fn().mockResolvedValue(undefined);

    // User previously answered both questions with matching fingerprints
    const previousAnswers: OnboardingAnswerMap = {
      q1: { values: ["alumni"], fp: fpQ1 },
      q2: { values: ["art"], fp: fpQ2 },
    };

    render(
      <OnboardingModal
        visible
        communityId="community-1"
        userId="user-1"
        flowVersion={3}
        previousAnswers={previousAnswers}
        onComplete={onComplete}
      />
    );

    // Should auto-complete without showing any question
    await waitFor(() => {
      expect(databases.updateDocument).toHaveBeenCalledTimes(1);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);

    // Tags should contain only non-role answers.
    const payload = databases.updateDocument.mock.calls[0][3];
    expect(payload.tags).toEqual(["art"]);
    expect(payload.memberType).toBe("alumni");
    expect(payload.onboardingStatus).toBe("done");
  });

  it("shows full flow when previousAnswers is null", async () => {
    databases.listDocuments.mockResolvedValue(twoQuestionFlow);
    databases.updateDocument.mockResolvedValue({});

    render(
      <OnboardingModal
        visible
        communityId="community-1"
        userId="user-1"
        flowVersion={3}
        previousAnswers={null}
        onComplete={jest.fn().mockResolvedValue(undefined)}
      />
    );

    // Should show the first question (root)
    await waitFor(() => {
      expect(screen.getByText("Your role?")).toBeInTheDocument();
    });
  });
});
