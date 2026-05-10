import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import SharedPostPage from "@/app/shared/post/[shareId]/page";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const mockReplace = jest.fn();
const mockUseParams = jest.fn(() => ({ shareId: "share_1" }));
const mockUseSearchParams = jest.fn(() => new URLSearchParams());

jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
  useParams: () => mockUseParams(),
  useSearchParams: () => mockUseSearchParams(),
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: jest.fn(),
}));

jest.mock("@/lib/appwrite", () => ({
  databases: {
    getDocument: jest.fn(),
  },
  storage: {
    listFiles: jest.fn(),
  },
  Query: {
    equal: jest.fn(),
    limit: jest.fn(),
  },
}));

const { useAuth: mockUseAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};

const { databases: mockDatabases } = jest.requireMock("@/lib/appwrite") as {
  databases: {
    getDocument: jest.Mock;
  };
};

jest.mock("@/components/feed/PostCard", () => ({
  __esModule: true,
  default: ({ post }: { post: { title: string } }) => (
    <div data-testid="post-card">{post.title}</div>
  ),
}));

describe("SharedPostPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseParams.mockReturnValue({ shareId: "share_1" });
    mockUseSearchParams.mockReturnValue(new URLSearchParams());
  });

  it("redirects unauthenticated users to login with redirect path", async () => {
    mockUseAuth.mockReturnValue({
      loading: false,
      user: null,
      membership: null,
    });

    render(<SharedPostPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/login?redirect=%2Fshared%2Fpost%2Fshare_1");
    });
  });

  it("renders only the shared post when share belongs to current community", async () => {
    mockUseAuth.mockReturnValue({
      loading: false,
      user: { $id: "u1" },
      membership: { communityId: "community-1" },
    });
    mockDatabases.getDocument
      .mockResolvedValueOnce({
        $id: "share_1",
        postId: "post_99",
        communityId: "community-1",
      })
      .mockResolvedValueOnce({
        $id: "post_99",
        communityId: "community-1",
        authorId: "u1",
        type: "Article",
        title: "Shared Title",
        content: "Shared body",
        $createdAt: "2026-02-19T00:00:00.000Z",
        mediaUrls: [],
      });

    render(<SharedPostPage />);

    await waitFor(() => {
      expect(screen.getByTestId("post-card")).toHaveTextContent("Shared Title");
    });
    expect(screen.getByRole("link", { name: /back to all posts/i })).toHaveAttribute(
      "href",
      "/feed"
    );
    expect(mockReplace).not.toHaveBeenCalledWith("/feed?focusPostId=post_99");
  });

  it("shows unavailable error when target post does not exist", async () => {
    mockUseAuth.mockReturnValue({
      loading: false,
      user: { $id: "u1" },
      membership: { communityId: "community-1" },
    });
    mockDatabases.getDocument
      .mockResolvedValueOnce({
        $id: "share_1",
        postId: "post_99",
        communityId: "community-1",
      })
      .mockRejectedValueOnce(new Error("not found"));

    render(<SharedPostPage />);

    await waitFor(() => {
      expect(screen.getByText("This share link is unavailable.")).toBeInTheDocument();
    });
  });

  it("shows error when share belongs to another community", async () => {
    mockUseAuth.mockReturnValue({
      loading: false,
      user: { $id: "u1" },
      membership: { communityId: "community-1" },
    });
    mockDatabases.getDocument.mockResolvedValueOnce({
      $id: "share_1",
      postId: "post_99",
      communityId: "community-2",
    });

    render(<SharedPostPage />);

    await waitFor(() => {
      expect(screen.getByText("This post belongs to a different community.")).toBeInTheDocument();
    });
  });
});
