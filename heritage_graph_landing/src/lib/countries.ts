/** Country codes are ISO 3166-1 alpha-2, as the catalog API sends them. */
export function isCountryCode(value: string): boolean {
  return /^[A-Za-z]{2}$/.test(value);
}

const displayNames = new Map<string, Intl.DisplayNames | null>();

/** A place label without its trailing country, for lists already limited to that country. */
export function placeWithin(place: string, country: string | undefined): string {
  if (!country) return place;
  const suffix = `, ${countryName(country)}`;
  return place.endsWith(suffix) ? place.slice(0, -suffix.length) : place;
}

function namesFor(locale: string): Intl.DisplayNames | null {
  if (!displayNames.has(locale)) {
    displayNames.set(
      locale,
      typeof Intl !== "undefined" && "DisplayNames" in Intl
        ? new Intl.DisplayNames([locale], { type: "region", fallback: "none" })
        : null,
    );
  }
  return displayNames.get(locale) ?? null;
}

/** Country name for a code (English unless a locale is given); falls back to the code itself. */
export function countryName(code: string, locale = "en"): string {
  const upper = code.toUpperCase();
  try {
    const name = namesFor(locale)?.of(upper);
    // ZZ and other reserved codes come back as "Unknown Region" / "Bilinmeyen Bölge"; show the code instead.
    return !name || name === "Unknown Region" || name === "Bilinmeyen Bölge" ? upper : name;
  } catch {
    return upper;
  }
}
