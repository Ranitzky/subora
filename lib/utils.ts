import { differenceInCalendarDays, format, startOfMonth } from "date-fns";

export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

export function roundCurrency(value: number) {
  return Math.round(value * 100) / 100;
}

export function slugify(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function toDateOnly(input: Date | string) {
  const raw =
    typeof input === "string" ? new Date(`${input}T12:00:00.000Z`) : new Date(input.getTime());

  return new Date(Date.UTC(raw.getUTCFullYear(), raw.getUTCMonth(), raw.getUTCDate(), 12, 0, 0));
}

export function formatCurrency(value: number, currency: string, locale = "de-DE") {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumFractionDigits: 2
  }).format(value);
}

export function formatMonthLabel(value: Date, locale = "de-DE") {
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric"
  }).format(value);
}

export function formatShortDate(value: Date, locale = "de-DE") {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short"
  }).format(value);
}

export function formatLongDate(value: Date, locale = "de-DE") {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(value);
}

export function formatDayParam(value: Date) {
  return format(toDateOnly(value), "yyyy-MM-dd");
}

export function formatMonthParam(value: Date) {
  return format(startOfMonth(toDateOnly(value)), "yyyy-MM");
}

export function parseMonthParam(value?: string | null) {
  if (!value) {
    return startOfMonth(toDateOnly(new Date()));
  }

  const parsed = new Date(`${value}-01T12:00:00.000Z`);

  if (Number.isNaN(parsed.getTime())) {
    return startOfMonth(toDateOnly(new Date()));
  }

  return startOfMonth(toDateOnly(parsed));
}

export function parseDayParam(value?: string | null) {
  if (!value) {
    return null;
  }

  const parsed = new Date(`${value}T12:00:00.000Z`);

  return Number.isNaN(parsed.getTime()) ? null : toDateOnly(parsed);
}

export function formatDueDistance(value: Date, locale = "de-DE") {
  const delta = differenceInCalendarDays(toDateOnly(value), toDateOnly(new Date()));
  const isGerman = locale.startsWith("de");

  if (delta === 0) {
    return isGerman ? "Heute" : "Today";
  }

  if (delta === 1) {
    return isGerman ? "Morgen" : "Tomorrow";
  }

  if (delta === -1) {
    return isGerman ? "Gestern" : "Yesterday";
  }

  if (delta > 1) {
    return isGerman ? `In ${delta} Tagen` : `In ${delta} days`;
  }

  return isGerman ? `Vor ${Math.abs(delta)} Tagen` : `${Math.abs(delta)} days ago`;
}
