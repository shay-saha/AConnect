import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import EditProfilePage from "@/app/(member)/profile/edit/page";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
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
    updateDocument: jest.fn(),
  },
  storage: {
    createFile: jest.fn(),
    getFileView: jest.fn(),
  },
  ID: {
    unique: jest.fn(() => "file-id"),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  FEED_BUCKET_ID: "feed_bucket",
  PROFILES_COLLECTION_ID: "profiles",
}));

const { useAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};
const { databases, storage } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    updateDocument: jest.Mock;
  };
  storage: {
    createFile: jest.Mock;
    getFileView: jest.Mock;
  };
};

describe("EditProfilePage", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    jest.clearAllMocks();
    URL.createObjectURL = jest.fn(() => "blob:avatar-preview");
    URL.revokeObjectURL = jest.fn();
    useAuth.mockReturnValue({
      user: { $id: "u1" },
      profile: {
        displayName: "Pedro",
        bio: "nothing",
        avatarUrl: "https://files.example/old-avatar.jpg",
        memberType: "alumni",
        tags: ["interest:music"],
      },
      refreshProfile: jest.fn().mockResolvedValue(undefined),
    });

    storage.createFile.mockResolvedValue({ $id: "uploaded-avatar-id" });
    storage.getFileView.mockReturnValue({
      toString: () => "https://files.example/new-avatar.jpg",
    });
    databases.updateDocument.mockResolvedValue({});
  });

  afterAll(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it("updates profile with uploaded avatar", async () => {
    render(<EditProfilePage />);

    const nameHeading = screen.getByRole("heading", { name: "Pedro" });
    expect(nameHeading.parentElement).toContainElement(screen.getByText("🎓 Alumni"));

    fireEvent.change(screen.getByLabelText("Display Name"), {
      target: { value: "Pedro Updated" },
    });

    const file = new File(["avatar"], "avatar.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Avatar Image"), {
      target: { files: [file] },
    });

    fireEvent.click(screen.getByRole("button", { name: "Save Profile" }));

    await waitFor(() => {
      expect(storage.createFile).toHaveBeenCalled();
      expect(databases.updateDocument).toHaveBeenCalledWith(
        "db",
        "profiles",
        "u1",
        expect.objectContaining({
          displayName: "Pedro Updated",
          avatarUrl: "https://files.example/new-avatar.jpg",
        })
      );
    });

    expect(screen.getByText("Profile updated successfully.")).toBeInTheDocument();
  });
});
