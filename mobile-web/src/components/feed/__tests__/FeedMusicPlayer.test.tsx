import { fireEvent, render, screen, waitFor } from "@testing-library/react";

jest.mock("@/lib/appwrite", () => ({
  account: {
    createJWT: jest.fn().mockResolvedValue({ jwt: "token" }),
  },
  databases: {
    getDocument: jest.fn().mockRejectedValue(new Error("not found")),
    listDocuments: jest.fn().mockResolvedValue({ documents: [] }),
  },
  Query: {
    equal: jest.fn((field: string, value: string) => ({ field, value })),
    limit: jest.fn((value: number) => ({ limit: value })),
  },
  storage: {
    getFileView: jest.fn(() => ({
      toString: () => "https://files.example/cover.jpg",
    })),
  },
}));

jest.mock("@/lib/collections", () => ({
  DATABASE_ID: "db",
  MUSIC_METADATA_COLLECTION_ID: "music_metadata",
  THUMBNAILS_BUCKET_ID: "thumbs",
}));

import FeedMusicPlayer from "@/components/feed/FeedMusicPlayer";

describe("FeedMusicPlayer", () => {
  const originalPlay = HTMLMediaElement.prototype.play;
  const originalPause = HTMLMediaElement.prototype.pause;
  const originalFetch = global.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(["audio"], { type: "audio/mpeg" }),
    } as unknown as Response);
    URL.createObjectURL = jest.fn(() => "blob:recovered-audio");
    URL.revokeObjectURL = jest.fn();

    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      writable: true,
      value: jest.fn().mockResolvedValue(undefined),
    });
    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      writable: true,
      value: jest.fn(),
    });
  });

  afterAll(() => {
    global.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;

    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      writable: true,
      value: originalPlay,
    });
    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      writable: true,
      value: originalPause,
    });
  });

  it("renders custom playback controls instead of browser default controls", async () => {
    const { container } = render(
      <FeedMusicPlayer
        mediaId="audio-1"
        audioSrc="https://files.example/audio.mp3"
        fileName="audio.mp3"
        fileMimeType="audio/mpeg"
        metadataDocumentId="audio-1"
      />
    );

    expect(screen.getByRole("button", { name: "Play audio" })).toBeInTheDocument();
    expect(screen.getByLabelText("Seek audio")).toBeInTheDocument();
    expect(screen.queryByLabelText("Audio volume")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("No lyrics available.")).toBeInTheDocument();
    });

    const audioElement = container.querySelector("audio");
    expect(audioElement).toBeInTheDocument();
    expect(audioElement).not.toHaveAttribute("controls");
  });

  it("invokes audio play when custom play button is pressed", async () => {
    const playSpy = jest.spyOn(HTMLMediaElement.prototype, "play");
    render(
      <FeedMusicPlayer
        mediaId="audio-2"
        audioSrc="https://files.example/audio2.mp3"
        fileName="audio2.mp3"
        fileMimeType="audio/mpeg"
        metadataDocumentId="audio-2"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Play audio" }));
    await waitFor(() => {
      expect(playSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("recovers and retries playback after first play failure without a second user tap", async () => {
    const playMock = jest
      .fn()
      .mockRejectedValueOnce(new Error("decode error"))
      .mockResolvedValue(undefined);
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      writable: true,
      value: playMock,
    });

    const { container } = render(
      <FeedMusicPlayer
        mediaId="audio-3"
        audioSrc="https://files.example/audio3.mp3"
        fileName="audio3.mp3"
        fileMimeType="audio/mpeg"
        metadataDocumentId="audio-3"
      />
    );

    const playButton = screen.getByRole("button", { name: "Play audio" });
    fireEvent.click(playButton);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(playMock).toHaveBeenCalledTimes(2);
    });
  });

  it("preserves play intent when pause/error events fire before recovery completes", async () => {
    const playMock = jest
      .fn()
      .mockRejectedValueOnce(new Error("initial decode error"))
      .mockResolvedValue(undefined);
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      writable: true,
      value: playMock,
    });

    const { container } = render(
      <FeedMusicPlayer
        mediaId="audio-4"
        audioSrc="https://files.example/audio4.mp3"
        fileName="audio4.mp3"
        fileMimeType="audio/mpeg"
        metadataDocumentId="audio-4"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Play audio" }));

    const audioElement = container.querySelector("audio");
    expect(audioElement).toBeInTheDocument();
    fireEvent.pause(audioElement as HTMLAudioElement);
    fireEvent.error(audioElement as HTMLAudioElement);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(playMock.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });
});
