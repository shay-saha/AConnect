import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeOptionalUrl } from "../profileDocument.mjs";

describe("profileDocument", () => {
  it("returns null for empty url values", () => {
    assert.equal(normalizeOptionalUrl(""), null);
    assert.equal(normalizeOptionalUrl("   "), null);
    assert.equal(normalizeOptionalUrl(null), null);
  });

  it("trims and preserves valid url values", () => {
    assert.equal(
      normalizeOptionalUrl("  https://example.com/avatar.jpg  "),
      "https://example.com/avatar.jpg"
    );
  });
});
