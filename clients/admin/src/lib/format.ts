import i18n from "@/i18n";
import * as intl from "@/lib/intl-format";

/**
 * Locale-aware formatting helpers built on the platform `Intl` APIs. The active
 * UI locale (`i18n.resolvedLanguage`, the language the text is in) is the default so formatted numbers, currency and
 * dates track the language switcher without every call site threading a locale.
 * Pass an explicit `locale` to override (e.g. rendering a fixed-locale export).
 * The formatting itself is in `intl-format.ts`.
 */

// Active UI locale, guarded for the window before i18n has initialized.
const resolveLocale = (locale?: string): string => locale ?? i18n.resolvedLanguage ?? "en-US";

export function formatNumber(value: number, locale?: string): string {
  return intl.formatNumber(value, resolveLocale(locale));
}

/** An unknown or malformed ISO 4217 code degrades to the amount and the raw code. */
export function formatCurrency(amount: number, currency: string, locale?: string): string {
  return intl.formatCurrency(amount, currency, resolveLocale(locale));
}

/** Date and time under the active UI locale. `toLocaleString()` with no argument uses the
 *  browser's locale instead, which puts 5/23/2026 next to Portuguese labels. */
export function formatDateTime(iso?: string | null, locale?: string): string {
  return intl.formatDateTime(iso, resolveLocale(locale));
}

/** Time of day under the active UI locale. */
export function formatTime(iso?: string | null, locale?: string): string {
  return intl.formatTime(iso, resolveLocale(locale));
}

export function formatDate(iso?: string | null, locale?: string): string {
  return intl.formatDate(iso, resolveLocale(locale));
}
