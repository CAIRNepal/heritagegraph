/** English name of an ISO 3166-1 alpha-2 code, or the code itself when it is not one. */
export function countryName(code: string): string {
  const upper = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return upper;
  const name = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }).of(upper);
  return !name || name === "Unknown Region" ? upper : name;
}
