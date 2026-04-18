import { differenceInCalendarDays } from "date-fns";

const DAY_PARAM_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PARAM_PATTERN = /^(\d{4})-(\d{2})$/;

function createUtcDate(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month, day, 12, 0, 0));
}

function padDatePart(value: number) {
  return value.toString().padStart(2, "0");
}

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

  return createUtcDate(raw.getUTCFullYear(), raw.getUTCMonth(), raw.getUTCDate());
}

export function startOfUtcMonth(value: Date) {
  const date = toDateOnly(value);

  return createUtcDate(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

export function endOfUtcMonth(value: Date) {
  const date = toDateOnly(value);

  return createUtcDate(date.getUTCFullYear(), date.getUTCMonth() + 1, 0);
}

export function addUtcMonths(value: Date, amount: number) {
  const date = toDateOnly(value);

  return createUtcDate(date.getUTCFullYear(), date.getUTCMonth() + amount, date.getUTCDate());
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
  const date = toDateOnly(value);

  return `${date.getUTCFullYear()}-${padDatePart(date.getUTCMonth() + 1)}-${padDatePart(date.getUTCDate())}`;
}

export function formatMonthParam(value: Date) {
  const date = startOfUtcMonth(value);

  return `${date.getUTCFullYear()}-${padDatePart(date.getUTCMonth() + 1)}`;
}

export function parseMonthParam(value?: string | null) {
  if (!value) {
    return startOfUtcMonth(new Date());
  }

  const match = MONTH_PARAM_PATTERN.exec(value);

  if (!match) {
    return startOfUtcMonth(new Date());
  }

  const parsed = createUtcDate(Number(match[1]), Number(match[2]) - 1, 1);

  if (Number.isNaN(parsed.getTime()) || formatMonthParam(parsed) !== value) {
    return startOfUtcMonth(new Date());
  }

  return parsed;
}

export function parseDayParam(value?: string | null) {
  if (!value) {
    return null;
  }

  const match = DAY_PARAM_PATTERN.exec(value);

  if (!match) {
    return null;
  }

  const parsed = createUtcDate(Number(match[1]), Number(match[2]) - 1, Number(match[3]));

  return Number.isNaN(parsed.getTime()) || formatDayParam(parsed) !== value ? null : parsed;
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
