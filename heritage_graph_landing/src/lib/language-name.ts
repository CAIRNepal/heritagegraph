/**
 * Some sources state a language only as its code ("mr"). Give such a value its English name and
 * leave every other wording as the source has it.
 */
export function languageName(value: string): string {
  if (!/^[a-z]{2,3}$/.test(value)) return value;
  return new Intl.DisplayNames(["en"], { type: "language" }).of(value) ?? value;
}
