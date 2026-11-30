import { afterEach, describe, expect, it } from "vitest";

import { dataApiPath } from "@/lib/api-paths";

const original = process.env.NEXT_PUBLIC_API_URL;
afterEach(() => {
  if (original === undefined) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = original;
});

describe("path helpers with both documented NEXT_PUBLIC_API_URL values", () => {
  it.each([
    "http://backend.localhost",
    "http://backend.localhost/api",
    "http://backend.localhost/api/",
  ])("%s resolves to the same /api/v1 route", (value) => {
    process.env.NEXT_PUBLIC_API_URL = value;
    expect(dataApiPath("merge-requests")).toBe(
      "http://backend.localhost/api/v1/data/merge-requests",
    );
  });
});
