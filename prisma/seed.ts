import { Prisma } from "@prisma/client";
import { PrismaClient } from "@prisma/client";

import {
  CATEGORY_SEEDS,
  DEFAULT_LOCALE,
  DEFAULT_REPORTING_CURRENCY,
  DEFAULT_TIMEZONE,
  SETTINGS_ID
} from "../lib/constants";
import { toDateOnly } from "../lib/utils";

const prisma = new PrismaClient();

async function main() {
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
  const demoRates: Array<[string, number]> = [
    ["EUR", 1],
    ["USD", 1.08],
    ["GBP", 0.86],
    ["CHF", 0.97]
  ];

  for (const [quoteCurrency, rate] of demoRates) {
    await prisma.exchangeRate.upsert({
      where: {
        effectiveDate_baseCurrency_quoteCurrency: {
          effectiveDate: today,
          baseCurrency: "EUR",
          quoteCurrency
        }
      },
      update: {
        rate: new Prisma.Decimal(rate)
      },
      create: {
        effectiveDate: today,
        baseCurrency: "EUR",
        quoteCurrency,
        rate: new Prisma.Decimal(rate)
      }
    });
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
