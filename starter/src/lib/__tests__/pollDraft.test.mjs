import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  normalizePollOptions,
  POLL_OPTION_MAX_LENGTH,
  validatePostDraft,
} from "../pollDraft.mjs";

describe("pollDraft", () => {
  it("normalizes poll options and removes empties", () => {
    const options = normalizePollOptions(["  First ", "", "   ", null, "Second"]);
    assert.deepEqual(options, ["First", "Second"]);
  });

  it("requires at least two non-empty poll options", () => {
    const result = validatePostDraft({
      isPollMode: true,
      title: "Best stack?",
      content: "ignored",
      pollOptions: ["Node.js", "   ", ""],
    });

    assert.equal(result.ok, false);
    assert.match(result.error, /at least 2/i);
  });

  it("returns cleaned poll payload in poll mode", () => {
    const result = validatePostDraft({
      isPollMode: true,
      title: "  Favorite db? ",
      content: "ignored",
      pollOptions: ["Postgres", " MongoDB  ", ""],
    });

    assert.equal(result.ok, true);
    assert.equal(result.title, "Favorite db?");
    assert.equal(result.content, "");
    assert.deepEqual(result.pollOptions, ["Postgres", "MongoDB"]);
  });

  it("rejects poll option longer than max length", () => {
    const result = validatePostDraft({
      isPollMode: true,
      title: "Favorite db?",
      content: "ignored",
      pollOptions: ["a".repeat(POLL_OPTION_MAX_LENGTH + 1), "MongoDB"],
    });

    assert.equal(result.ok, false);
    assert.match(result.error, /less than 240 characters/i);
  });

  it("requires content when not in poll mode", () => {
    const result = validatePostDraft({
      isPollMode: false,
      title: "Update",
      content: "   ",
      pollOptions: [],
    });

    assert.equal(result.ok, false);
    assert.match(result.error, /content is required/i);
  });
});
