/** Join class names, dropping falsy values. Keeps variant logic readable. */
type ClassValue = string | false | null | undefined;

export function cx(...values: ClassValue[]): string {
  return values.filter(Boolean).join(" ");
}
