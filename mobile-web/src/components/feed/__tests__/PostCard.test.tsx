import { fireEvent, render, screen } from "@testing-library/react";
import PostCard from "@/components/feed/PostCard";

jest.mock("@/components/feed/MediaGrid", () => ({
  __esModule: true,
  default: () => <div data-testid="media-grid">media-grid</div>,
}));

describe("PostCard", () => {
  it("renders post metadata and truncates long body with toggle", () => {
    const longText = "x".repeat(320);

    render(
      <PostCard
        post={{
          $id: "post-1",
          $createdAt: "2026-02-14T11:11:00.000Z",
          communityId: "c1",
          authorId: "u1",
          type: "Text",
          title: "Announcement",
          content: longText,
          mediaUrls: ["m1"],
        }}
        fileMetaById={{
          m1: {
            mimeType: "image/jpeg",
            name: "photo.jpg",
          },
        }}
      />
    );

    expect(screen.getByText("Announcement")).toBeInTheDocument();
    expect(screen.getByText("1 media")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show more" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getByRole("button", { name: "Show less" })).toBeInTheDocument();
    expect(screen.getByTestId("media-grid")).toBeInTheDocument();
  });
});
