import { z } from "zod";

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().optional(),
  EXCHANGE_RATES_BASE_URL: z.string().url().default("https://api.frankfurter.app"),
  NEXT_PUBLIC_APP_NAME: z.string().default("Subora"),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().default(""),
  VAPID_PRIVATE_KEY: z.string().default(""),
  VAPID_SUBJECT: z.string().default("mailto:admin@example.com")
});

const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_NAME: z.string().default("Subora"),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().default("")
});

export const env = serverEnvSchema.parse(process.env);
export const publicEnv = publicEnvSchema.parse(process.env);

export const isDatabaseConfigured = Boolean(env.DATABASE_URL);
export const hasPushKeys = Boolean(
  env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
);
