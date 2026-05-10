import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SettingsPage from "@/app/(member)/settings/page";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/lib/appwrite", () => ({
  databases: {
    updateDocument: jest.fn(),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  PROFILES_COLLECTION_ID: "profiles",
}));

const { useAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};
const { databases } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    updateDocument: jest.Mock;
  };
};

describe("SettingsPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuth.mockReturnValue({
      user: { $id: "user-1" },
      profile: { onboardingStatus: "done" },
      refreshProfile: jest.fn().mockResolvedValue(undefined),
    });
    databases.updateDocument.mockResolvedValue({});
  });

  it("renders settings sections and back link", () => {
    render(<SettingsPage />);

    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Back" })).toHaveAttribute("href", "/feed");
    expect(screen.getByRole("heading", { name: "Storage" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Developer Tools" })).toBeInTheDocument();
  });

  it("shows Start Onboarding when user has not completed onboarding", () => {
    useAuth.mockReturnValue({
      user: { $id: "user-1" },
      profile: { onboardingStatus: "not_answered" },
      refreshProfile: jest.fn().mockResolvedValue(undefined),
    });

    render(<SettingsPage />);
    expect(screen.getByRole("button", { name: "Start Onboarding" })).toBeInTheDocument();
  });

  it("resets onboarding status when confirmed", async () => {
    const refreshProfile = jest.fn().mockResolvedValue(undefined);
    useAuth.mockReturnValue({
      user: { $id: "user-1" },
      profile: { onboardingStatus: "done" },
      refreshProfile,
    });
    const confirmSpy = jest.spyOn(window, "confirm").mockReturnValue(true);

    render(<SettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Reset Onboarding Status" }));

    await waitFor(() => {
      expect(databases.updateDocument).toHaveBeenCalledWith("db", "profiles", "user-1", {
        onboardingStatus: "not_answered",
        onboardingVersion: 0,
        onboardingAnswers: null,
        memberType: null,
        tags: [],
      });
    });
    expect(refreshProfile).toHaveBeenCalledTimes(1);
    confirmSpy.mockRestore();
  });
});
