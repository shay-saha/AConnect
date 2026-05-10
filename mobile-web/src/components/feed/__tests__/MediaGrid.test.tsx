import { fireEvent, render, screen, within } from "@testing-library/react";

jest.mock("@/lib/appwrite", () => ({
  account: {
    createJWT: jest.fn().mockResolvedValue({ jwt: "token" }),
  },
  storage: {
    getFileView: jest.fn((bucketId: string, fileId: string) => ({
      toString: () => `https://files.example/${bucketId}/${fileId}`,
    })),
    getFilePreview: jest.fn((bucketId: string, fileId: string) => ({
      toString: () => `https://preview.example/${bucketId}/${fileId}`,
    })),
  },
  databases: {
    getDocument: jest.fn(),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  MUSIC_METADATA_COLLECTION_ID: "music_meta",
  FEED_BUCKET_ID: "feed_bucket",
  THUMBNAILS_BUCKET_ID: "thumbnails_bucket",
}));

import MediaGrid from "@/components/feed/MediaGrid";

describe("MediaGrid", () => {
  it("renders video as thumbnail first and mounts the player after click", () => {
    const { container } = render(
      <MediaGrid
        mediaUrls={["video1"]}
        fileMetaById={{
          video1: {
            mimeType: "video/mp4",
            name: "clip.mp4",
          },
        }}
      />
    );

    expect(container.querySelector("video")).toBeNull();
    const playButton = screen.getByRole("button", { name: "Play video clip.mp4" });
    fireEvent.click(playButton);
    expect(container.querySelector("video")).toBeInTheDocument();
  });

  it("opens tapped images in a fullscreen viewer and supports next/close", () => {
    render(
      <MediaGrid
        mediaUrls={["image1", "image2"]}
        fileMetaById={{
          image1: {
            mimeType: "image/jpeg",
            name: "one.jpg",
          },
          image2: {
            mimeType: "image/jpeg",
            name: "two.jpg",
          },
        }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "View image one.jpg" }));
    expect(screen.getByRole("dialog", { name: "Image viewer" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next image" }));
    expect(
      within(screen.getByRole("dialog", { name: "Image viewer" })).getByAltText("two.jpg")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Image viewer" })).not.toBeInTheDocument();
  });
});
