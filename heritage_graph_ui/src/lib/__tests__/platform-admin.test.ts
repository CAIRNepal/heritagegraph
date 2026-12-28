import { describe, expect, it } from "vitest";

import { displayName, initials, maskEmail } from "../platform-admin";

describe("maskEmail", () => {
  it("keeps the first letter and the domain only", () => {
    expect(maskEmail("asha@example.org")).toBe("a•••@example.org");
    expect(maskEmail("a@example.org")).toBe("a•••@example.org");
  });
  it("shows nothing of a malformed address", () => {
    expect(maskEmail("not-an-address")).toBe("•••");
    expect(maskEmail("@example.org")).toBe("•••");
  });
});

describe("displayName and initials", () => {
  it("falls back to the username", () => {
    expect(displayName({ first_name: "", last_name: "", username: "asha" })).toBe("asha");
    expect(displayName({ first_name: "Asha", last_name: "", username: "x" })).toBe("Asha");
  });
  it("ignores numbers and handles any script", () => {
    expect(initials("wt-new-144144")).toBe("WN");
    expect(initials("Asha Shrestha")).toBe("AS");
    expect(initials("व्यक्ति")).toBe("व");
    expect(initials("123")).toBe("?");
  });
});
