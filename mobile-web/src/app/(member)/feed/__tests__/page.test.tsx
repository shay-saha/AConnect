import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import FeedPage from "@/app/(member)/feed/page";

jest.mock("next/navigation", () => ({
  useSearchParams: jest.fn(() => new URLSearchParams()),
}));

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

jest.mock("@/components/feed/PostCard", () => ({
  __esModule: true,
  default: ({ post }: { post: { title: string } }) => (
    <article data-testid="post-card">{post.title}</article>
  ),
}));

jest.mock("@/components/profile/ProfileHeader", () => ({
  __esModule: true,
  default: () => <div data-testid="profile-header">profile-header</div>,
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@/lib/appwrite", () => ({
  databases: {
    getDocument: jest.fn(),
    listDocuments: jest.fn(),
  },
  storage: {
    listFiles: jest.fn(),
  },
  Query: {
    equal: jest.fn((field: string, value: unknown) => ({
      op: "equal",
      field,
      value,
    })),
    orderDesc: jest.fn((field: string) => ({ op: "orderDesc", field })),
    limit: jest.fn((value: number) => ({ op: "limit", value })),
    cursorAfter: jest.fn((value: string) => ({ op: "cursorAfter", value })),
  },
}));

const { useAuth: mockUseAuth } = jest.requireMock("@/lib/auth/AuthContext");
const { useSearchParams: mockUseSearchParams } = jest.requireMock("next/navigation") as {
  useSearchParams: jest.Mock;
};
const {
  databases: mockDatabases,
  Query: mockQuery,
} = jest.requireMock("@/lib/appwrite");

type PostDoc = {
  $id: string;
  $createdAt: string;
  communityId: string;
  authorId: string;
  type: string;
  title: string;
  content: string;
  mediaUrls: string[];
};

const makePosts = (count: number): PostDoc[] =>
  Array.from({ length: count }, (_, index) => ({
    $id: `post-${index + 1}`,
    $createdAt: "2026-02-14T12:00:00.000Z",
    communityId: "community-1",
    authorId: "author-1",
    type: "Text",
    title: `Post ${index + 1}`,
    content: "Body",
    mediaUrls: [],
  }));

describe("FeedPage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseSearchParams.mockReturnValue(new URLSearchParams());
    Object.defineProperty(window.HTMLElement.prototype, "scrollTo", {
      configurable: true,
      value: jest.fn(),
    });
    mockUseAuth.mockReturnValue({
      membership: {
        communityId: "community-1",
      },
    });
    mockDatabases.getDocument.mockResolvedValue({
      $id: "community-1",
      name: "UofG SH34 2025",
      inviteCode: "NYPFP7",
      adminUserId: "admin-42",
    });
  });

  it("renders View Community Admin button and removes legacy refresh/no-more-posts actions", async () => {
    mockDatabases.listDocuments.mockResolvedValueOnce({
      documents: makePosts(1),
    });

    render(<FeedPage />);

    await waitFor(() => {
      expect(screen.getByText("Post 1")).toBeInTheDocument();
    });

    const adminLink = screen.getByRole("link", { name: "View Community Admin" });
    expect(adminLink).toHaveAttribute("href", "/profile?userId=admin-42&from=feed");
    expect(screen.queryByRole("button", { name: /refresh/i })).not.toBeInTheDocument();
    expect(screen.queryByText("No More Posts")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load More" })).not.toBeInTheDocument();
  });

  it("shows Load More for paginated feeds and requests next page with cursor", async () => {
    mockDatabases.listDocuments
      .mockResolvedValueOnce({
        documents: makePosts(20),
      })
      .mockResolvedValueOnce({
        documents: [],
      });

    render(<FeedPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Load More" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Load More" }));

    await waitFor(() => {
      expect(mockDatabases.listDocuments).toHaveBeenCalledTimes(2);
    });

    const secondCallQueries = mockDatabases.listDocuments.mock.calls[1][2];
    expect(secondCallQueries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          op: "cursorAfter",
          value: "post-20",
        }),
      ])
    );
    expect(mockQuery.cursorAfter).toHaveBeenCalledWith("post-20");
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Load More" })).not.toBeInTheDocument();
    });
    expect(screen.queryByText("No More Posts")).not.toBeInTheDocument();
  });

  it("renders empty feed message when no posts are returned", async () => {
    mockDatabases.listDocuments.mockResolvedValueOnce({
      documents: [],
    });

    render(<FeedPage />);

    await waitFor(() => {
      expect(screen.getByText("No posts yet. Check back later.")).toBeInTheDocument();
    });
  });

  it("renders error state when feed request fails", async () => {
    mockDatabases.listDocuments.mockRejectedValueOnce(new Error("Feed down"));

    render(<FeedPage />);

    await waitFor(() => {
      expect(screen.getByText("Feed down")).toBeInTheDocument();
    });
  });

  it("handles users without membership gracefully", async () => {
    mockUseAuth.mockReturnValue({
      membership: null,
    });

    render(<FeedPage />);

    await waitFor(() => {
      expect(screen.getByText("No posts yet. Check back later.")).toBeInTheDocument();
    });
    expect(mockDatabases.getDocument).not.toHaveBeenCalled();
    expect(mockDatabases.listDocuments).not.toHaveBeenCalled();
  });

  it("loads focused shared post by id when it is not in current page", async () => {
    mockUseSearchParams.mockReturnValue(new URLSearchParams("focusPostId=post-focused"));
    mockDatabases.listDocuments.mockResolvedValueOnce({
      documents: makePosts(1),
    });
    mockDatabases.getDocument
      .mockResolvedValueOnce({
        $id: "community-1",
        name: "UofG SH34 2025",
        inviteCode: "NYPFP7",
        adminUserId: "admin-42",
      })
      .mockResolvedValueOnce({
        $id: "post-focused",
        $createdAt: "2026-02-14T12:00:00.000Z",
        communityId: "community-1",
        authorId: "author-1",
        type: "Text",
        title: "Focused Post",
        content: "Body",
        mediaUrls: [],
      });

    render(<FeedPage />);

    await waitFor(() => {
      expect(screen.getByText("Focused Post")).toBeInTheDocument();
    });
    expect(
      mockDatabases.getDocument.mock.calls.some((call: unknown[]) => call[2] === "post-focused")
    ).toBe(true);
  });
});
