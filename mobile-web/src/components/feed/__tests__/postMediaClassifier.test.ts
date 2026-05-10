import {
  classifyPostMedia,
  isAudioFile,
  isImageFile,
  isVideoFile,
} from "@/components/feed/postMediaClassifier";

describe("postMediaClassifier", () => {
  it("detects media type from mime types", () => {
    expect(isAudioFile("audio/mpeg", undefined)).toBe(true);
    expect(isImageFile("image/jpeg", undefined)).toBe(true);
    expect(isVideoFile("video/mp4", undefined)).toBe(true);
  });

  it("detects media type from file name extension", () => {
    expect(isAudioFile(undefined, "track.FLAC")).toBe(true);
    expect(isImageFile(undefined, "photo.WEBP")).toBe(true);
    expect(isVideoFile(undefined, "clip.MOV")).toBe(true);
  });

  it("classifies post media into audio/image/video/other groups", () => {
    const ids = ["a1", "i1", "v1", "o1"];
    const meta = {
      a1: { mimeType: "audio/mpeg", name: "track.mp3" },
      i1: { mimeType: "image/png", name: "photo.png" },
      v1: { mimeType: "video/mp4", name: "clip.mp4" },
      o1: { mimeType: "application/pdf", name: "slides.pdf" },
    };

    const result = classifyPostMedia(ids, meta);
    expect(result.audioFiles).toEqual(["a1"]);
    expect(result.imageFiles).toEqual(["i1"]);
    expect(result.videoFiles).toEqual(["v1"]);
    expect(result.otherFiles).toEqual(["o1"]);
  });

  it("keeps unknown ids in otherFiles when metadata is missing", () => {
    const result = classifyPostMedia(["unknown"], {});
    expect(result.otherFiles).toEqual(["unknown"]);
  });

  it("classifies URL media by file extension when metadata is unavailable", () => {
    const result = classifyPostMedia(
      [
        "https://cdn.example.com/photo.jpg?token=abc",
        "https://cdn.example.com/clip.mp4#v=2",
        "https://cdn.example.com/song.mp3",
      ],
      {}
    );
    expect(result.imageFiles).toEqual(["https://cdn.example.com/photo.jpg?token=abc"]);
    expect(result.videoFiles).toEqual(["https://cdn.example.com/clip.mp4#v=2"]);
    expect(result.audioFiles).toEqual(["https://cdn.example.com/song.mp3"]);
  });
});
