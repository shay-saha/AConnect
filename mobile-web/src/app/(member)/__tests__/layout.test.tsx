import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import MemberLayout from "@/app/(member)/layout";

jest.mock("next/navigation", () => ({
  useRouter: jest.fn(),
  usePathname: jest.fn(),
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: jest.fn(),
}));

jest.mock("@/lib/appwrite", () => ({
  databases: {
    listDocuments: jest.fn(),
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
}));

jest.mock("@/components/navigation/MemberBottomTabs", () => ({
  __esModule: true,
  default: () => <nav data-testid="member-tabs" />,
}));

jest.mock("@/components/onboarding/OnboardingModal", () => ({
  __esModule: true,
  default: ({
    visible,
    previousAnswers,
  }: {
    visible: boolean;
    previousAnswers?: unknown;
  }) =>
    visible ? (
      <div
        data-testid="onboarding-modal"
        data-has-previous-answers={previousAnswers ? "yes" : "no"}
      />
    ) : null,
}));

jest.mock("@/components/onboarding/OnboardingUpdateBanner", () => ({
  __esModule: true,
  default: ({ visible }: { visible: boolean }) =>
    visible ? <div data-testid="onboarding-banner" /> : null,
}));

const { useRouter, usePathname } = jest.requireMock("next/navigation") as {
  useRouter: jest.Mock;
  usePathname: jest.Mock;
};
const { useAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};
const { databases } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    listDocuments: jest.Mock;
  };
};

describe("MemberLayout", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usePathname.mockReturnValue("/feed");
    databases.listDocuments.mockResolvedValue({
      documents: [{ version: 3 }],
    });
  });

  it("redirects to login when session is missing", async () => {
    const replace = jest.fn();
    useRouter.mockReturnValue({ replace });
    useAuth.mockReturnValue({
      user: null,
      profile: null,
      membership: null,
      loading: false,
      refreshProfile: jest.fn(),
    });

    render(
      <MemberLayout>
        <div>child</div>
      </MemberLayout>
    );

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/login");
    });
  });

  it("renders loading session state while auth is loading", () => {
    const replace = jest.fn();
    useRouter.mockReturnValue({ replace });
    useAuth.mockReturnValue({
      user: null,
      profile: null,
      membership: null,
      loading: true,
      refreshProfile: jest.fn(),
    });

    render(
      <MemberLayout>
        <div>child</div>
      </MemberLayout>
    );

    expect(screen.getByText("Loading session...")).toBeInTheDocument();
  });

  it("redirects to join when user has no membership", async () => {
    const replace = jest.fn();
    useRouter.mockReturnValue({ replace });
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      profile: {
        onboardingStatus: "not_answered",
        onboardingVersion: 0,
      },
      membership: null,
      loading: false,
      refreshProfile: jest.fn(),
    });

    render(
      <MemberLayout>
        <div>child</div>
      </MemberLayout>
    );

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/join");
    });
  });

  it("shows member tabs and onboarding modal for members", async () => {
    const replace = jest.fn();
    useRouter.mockReturnValue({ replace });
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      profile: {
        onboardingStatus: "not_answered",
        onboardingVersion: 0,
      },
      membership: { communityId: "community-1" },
      loading: false,
      refreshProfile: jest.fn(),
    });

    render(
      <MemberLayout>
        <div>child</div>
      </MemberLayout>
    );

    await waitFor(() => {
      expect(screen.getByTestId("member-tabs")).toBeInTheDocument();
      expect(screen.getByTestId("onboarding-modal")).toBeInTheDocument();
    });
  });

  it("does not reuse stale onboarding answers after reset", async () => {
    const replace = jest.fn();
    useRouter.mockReturnValue({ replace });
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      profile: {
        onboardingStatus: "not_answered",
        onboardingVersion: 0,
        onboardingAnswers: JSON.stringify({
          q1: { values: ["alumni"], fp: "stale-fingerprint" },
        }),
      },
      membership: { communityId: "community-1" },
      loading: false,
      refreshProfile: jest.fn(),
    });

    render(
      <MemberLayout>
        <div>child</div>
      </MemberLayout>
    );

    await waitFor(() => {
      expect(screen.getByTestId("onboarding-modal")).toHaveAttribute(
        "data-has-previous-answers",
        "no"
      );
    });
  });

  it("shows onboarding update banner for done users behind latest flow version", async () => {
    const replace = jest.fn();
    useRouter.mockReturnValue({ replace });
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      profile: {
        onboardingStatus: "done",
        onboardingVersion: 1,
      },
      membership: { communityId: "community-1" },
      loading: false,
      refreshProfile: jest.fn(),
    });

    render(
      <MemberLayout>
        <div>child</div>
      </MemberLayout>
    );

    await waitFor(() => {
      expect(screen.getByTestId("onboarding-banner")).toBeInTheDocument();
    });
  });
});
