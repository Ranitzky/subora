import { Prisma } from "@prisma/client";
import type { PrismaClient } from "@prisma/client";

import {
  CATEGORY_SEEDS,
  DEFAULT_LOCALE,
  DEFAULT_REPORTING_CURRENCY,
  DEFAULT_TIMEZONE,
  SETTINGS_ID
} from "./constants";
import { toDateOnly } from "./utils";

type PrismaLike = PrismaClient | Prisma.TransactionClient;

export async function ensureBaselineData(prisma: PrismaLike) {
  await prisma.appSettings.upsert({
    where: { id: SETTINGS_ID },
    update: {},
    create: {
      id: SETTINGS_ID,
      reportingCurrency: DEFAULT_REPORTING_CURRENCY,
      locale: DEFAULT_LOCALE,
      timezone: DEFAULT_TIMEZONE
    }
  });

  for (const [index, category] of CATEGORY_SEEDS.entries()) {
    await prisma.category.upsert({
      where: { slug: category.slug },
      update: {
        name: category.name,
        color: category.color,
        icon: category.icon,
        order: index
      },
      create: {
        slug: category.slug,
        name: category.name,
        color: category.color,
        icon: category.icon,
        order: index
      }
    });
  }

  const today = toDateOnly(new Date());

  await prisma.exchangeRate.upsert({
    where: {
      effectiveDate_baseCurrency_quoteCurrency: {
        effectiveDate: today,
        baseCurrency: "EUR",
        quoteCurrency: "EUR"
      }
    },
    update: {
      rate: new Prisma.Decimal(1)
    },
    create: {
      effectiveDate: today,
      baseCurrency: "EUR",
      quoteCurrency: "EUR",
      rate: new Prisma.Decimal(1)
    }
  });
}
