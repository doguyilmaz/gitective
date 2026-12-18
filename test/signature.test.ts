import { describe, expect, test } from "bun:test";
import { parseSignature } from "../src/core/signature";

describe("parseSignature", () => {
  test("maps git %G? codes", () => {
    expect(parseSignature("G", "Sam Example <sam@example.com>", "ABCDEF0123456789ABCD")).toEqual({
      status: "verified",
      label: "Signed by Sam Example <sam@example.com>, verified · key EF0123456789ABCD",
    });
    expect(parseSignature("U", "x", "")?.status).toBe("unverified");
    expect(parseSignature("E", "", "")?.label).toBe("Signed, key not available to verify");
    expect(parseSignature("X", "", "")?.status).toBe("unverified");
    expect(parseSignature("R", "", "")?.status).toBe("bad");
    expect(parseSignature("B", "", "")?.label).toBe("Bad signature");
  });

  test("unsigned commits have no badge", () => {
    expect(parseSignature("N", "", "")).toBeUndefined();
    expect(parseSignature("", "", "")).toBeUndefined();
  });
});
