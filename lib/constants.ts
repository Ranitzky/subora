import type { CategorySeed, ReportingPeriod } from "./types";

export const SETTINGS_ID = "default";
export const DEFAULT_LOCALE = "de-DE";
export const DEFAULT_TIMEZONE = "Europe/Berlin";
export const DEFAULT_REPORTING_CURRENCY = "EUR";
export const DEFAULT_REPORTING_PERIOD: ReportingPeriod = "MONTH";
export const DEFAULT_REMINDER_HORIZON_DAYS = 45;

export const BILLING_CYCLE_OPTIONS = [
  { value: "WEEKLY", label: "Weekly" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "YEARLY", label: "Yearly" }
] as const;

export const REMINDER_OPTIONS = [
  { value: "NONE", label: "No reminder" },
  { value: "DAY_1", label: "1 day before" },
  { value: "DAY_3", label: "3 days before" },
  { value: "WEEK_1", label: "1 week before" }
] as const;

export const REPORTING_PERIOD_OPTIONS = [
  { value: "MONTH", label: "Month" },
  { value: "YEAR", label: "Year" }
] as const;

export const AVAILABLE_CURRENCIES = [
  "EUR",
  "USD",
  "GBP",
  "CHF",
  "CAD",
  "AUD",
  "SEK",
  "NOK",
  "PLN",
  "JPY"
] as const;

export const CATEGORY_SEEDS: CategorySeed[] = [
  {
    slug: "entertainment",
    name: "Entertainment",
    color: "#5d55fa",
    icon: "Film"
  },
  {
    slug: "software",
    name: "Software",
    color: "#0f766e",
    icon: "Wrench"
  },
  {
    slug: "utilities",
    name: "Utilities",
    color: "#983771",
    icon: "Zap"
  },
  {
    slug: "health-fitness",
    name: "Health & Fitness",
    color: "#b13a7b",
    icon: "Dumbbell"
  },
  {
    slug: "other",
    name: "Other",
    color: "#7b709c",
    icon: "Sparkles"
  }
];

export const COMMON_SERVICE_SUGGESTIONS = [
  "Netflix",
  "Spotify",
  "Adobe CC",
  "Figma",
  "GitHub",
  "Amazon Prime",
  "YouTube Premium",
  "Notion"
] as const;

export const CATEGORY_ACCENTS = ["#5d55fa", "#0f766e", "#983771", "#F24E1E", "#7b709c"];
