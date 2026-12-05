/**
 * The locale-aware formatters on the platform `Intl` APIs, with the locale always given. They import nothing, so a
 * Node test can call them (tests/i18n/format.spec.ts). App code uses `@/lib/format`, which fills in the active UI
 * locale.
 */

export function formatNumber(value: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(value);
}

export function formatCurrency(amount: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
    }).format(amount);
  } catch {
    // Intl throws RangeError on an unknown/malformed ISO 4217 code — degrade to a
    // readable amount + raw code rather than crashing the render.
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/** Date and time under the active UI locale. `toLocaleString()` with no argument uses the
 *  browser's locale instead, which puts 5/23/2026 next to Portuguese labels. */
export function formatDateTime(iso: string | null | undefined, locale: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : new Intl.DateTimeFormat(locale, {
        dateStyle: "short",
        timeStyle: "medium",
      }).format(date);
}

/** Time of day under the active UI locale. */
export function formatTime(iso: string | null | undefined, locale: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : new Intl.DateTimeFormat(locale, { timeStyle: "medium" }).format(date);
}

export function formatDate(iso: string | null | undefined, locale: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : new Intl.DateTimeFormat(locale, {
        month: "short",
        day: "2-digit",
        year: "numeric",
      }).format(date);
}
