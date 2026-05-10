import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import ProfilePage from "@/app/(member)/profile/page";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

jest.mock("next/navigation", () => ({
  useSearchParams: jest.fn(),
}));

jest.mock("@/components/profile/ProfileHeader", () => ({
  __esModule: true,
  default: () => <div data-testid="profile-header" />,
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/lib/appwrite", () => ({
  databases: {
    getDocument: jest.fn(),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  PROFILES_COLLECTION_ID: "profiles",
}));

const { useSearchParams } = jest.requireMock("next/navigation") as {
  useSearchParams: jest.Mock;
};
const { useAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};
const { databases } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    getDocument: jest.Mock;
  };
};

describe("ProfilePage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders self profile", () => {
    useSearchParams.mockReturnValue(new URLSearchParams(""));
    useAuth.mockReturnValue({
      user: { $id: "u1", name: "Pedro" },
      profile: {
        displayName: "Pedro",
        bio: "Bio",
        status: "online",
        tags: ["interest:music"],
      },
    });

    render(<ProfilePage />);

    expect(screen.getByText("My Profile")).toBeInTheDocument();
    expect(screen.getByText("Pedro")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Feed" })).toHaveAttribute("href", "/feed");
  });

  it("renders remote profile and group back link", async () => {
    useSearchParams.mockReturnValue(new URLSearchParams("userId=u2&from=groups"));
    useAuth.mockReturnValue({
      user: { $id: "u1", name: "Pedro" },
      profile: null,
    });
    databases.getDocument.mockResolvedValue({
      $id: "u2",
      displayName: "Alice",
      bio: "Remote bio",
      status: "member",
      memberType: "alumni",
      tags: ["interest:ai"],
    });

    render(<ProfilePage />);

    await waitFor(() => {
      expect(screen.getByText("Profile Viewer")).toBeInTheDocument();
    });
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("🎓 Alumni")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to My Group" })).toHaveAttribute(
      "href",
      "/groups"
    );
  });
});
