/** Country codes are ISO 3166-1 alpha-2, as the catalog API sends them. */
export function isCountryCode(value: string): boolean {
  return /^[A-Za-z]{2}$/.test(value);
}

const names =
  typeof Intl !== "undefined" && "DisplayNames" in Intl
    ? new Intl.DisplayNames(["en"], { type: "region", fallback: "none" })
    : null;

/** A place label without its trailing country, for lists already limited to that country. */
export function placeWithin(place: string, country: string | undefined): string {
  if (!country) return place;
  const suffix = `, ${countryName(country)}`;
  return place.endsWith(suffix) ? place.slice(0, -suffix.length) : place;
}

/** English country name for a code; falls back to the code itself. */
export function countryName(code: string): string {
  const upper = code.toUpperCase();
  try {
    const name = names?.of(upper);
    // ZZ and other reserved codes come back as "Unknown Region"; show the code instead.
    return !name || name === "Unknown Region" ? upper : name;
  } catch {
    return upper;
  }
}
