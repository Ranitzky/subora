import { z } from "zod";

import { BILLING_CYCLES, REMINDER_LEAD_TIMES } from "./types";
import { toDateOnly } from "./utils";

export const billingCycleSchema = z.enum(BILLING_CYCLES);
export const reminderLeadTimeSchema = z.enum(REMINDER_LEAD_TIMES);

const dateStringSchema = z.string().trim().min(1).transform((value, ctx) => {
  const parsed = new Date(`${value}T12:00:00.000Z`);

  if (Number.isNaN(parsed.getTime())) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Please provide a valid date."
    });
    return z.NEVER;
  }

  return toDateOnly(parsed);
});

export const subscriptionInputSchema = z.object({
  serviceName: z.string().trim().min(1).max(80),
  planName: z
    .string()
    .trim()
    .max(80)
    .transform((value) => value || null),
  amount: z.coerce.number().positive().max(999999),
  currencyCode: z.string().trim().min(3).max(3).transform((value) => value.toUpperCase()),
  billingCycle: billingCycleSchema,
  firstBilledOn: dateStringSchema,
  categoryId: z.string().trim().min(1),
  reminderLeadTime: reminderLeadTimeSchema,
  isActive: z.union([z.literal("true"), z.literal("false")]).transform((value) => value === "true")
});

export const settingsInputSchema = z.object({
  reportingCurrency: z.string().trim().min(3).max(3).transform((value) => value.toUpperCase()),
  locale: z.string().trim().min(2).max(20),
  timezone: z.string().trim().min(2).max(50)
});

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  color: z.string().trim().optional(),
  icon: z.string().trim().optional()
});

export const categoryRenameInputSchema = z.object({
  name: z.string().trim().min(1).max(40)
});

export function objectFromFormData(formData: FormData) {
  return Object.fromEntries(formData.entries());
}
