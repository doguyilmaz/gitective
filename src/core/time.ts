const UNITS: Array<[seconds: number, singular: string]> = [
  [365 * 86400, "year"],
  [30 * 86400, "month"],
  [7 * 86400, "week"],
  [86400, "day"],
  [3600, "hour"],
  [60, "minute"],
];

export function formatAgo(epochSec: number, nowMs = Date.now()): string {
  const elapsed = nowMs / 1000 - epochSec;
  for (const [size, name] of UNITS) {
    if (elapsed >= size) {
      const count = Math.floor(elapsed / size);
      return `${count} ${name}${count === 1 ? "" : "s"} ago`;
    }
  }
  return "just now";
}

export type DateStyle = "short" | "medium" | "long" | "full";

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(locale: string | undefined, dateStyle: DateStyle, withTime: boolean) {
  const key = JSON.stringify([locale, dateStyle, withTime]);
  let value = formatters.get(key);
  if (!value) {
    const options: Intl.DateTimeFormatOptions = {
      dateStyle,
      timeStyle: withTime ? "short" : undefined,
    };
    try {
      value = new Intl.DateTimeFormat(locale, options);
    } catch {
      value = new Intl.DateTimeFormat(undefined, { ...options, dateStyle: "medium" });
    }
    formatters.set(key, value);
  }
  return value;
}

export function formatDate(epochSec: number, locale?: string, style: DateStyle = "medium"): string {
  if (!Number.isFinite(epochSec) || Math.abs(epochSec) > 8.64e12) return "Unknown date";
  return formatter(locale, style, true).format(epochSec * 1000);
}

export function formatDateOnly(
  epochSec: number,
  locale?: string,
  style: DateStyle = "medium",
): string {
  if (!Number.isFinite(epochSec) || Math.abs(epochSec) > 8.64e12) return "Unknown date";
  return formatter(locale, style, false).format(epochSec * 1000);
}
