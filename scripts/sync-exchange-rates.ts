import { Prisma } from "@prisma/client";
import { PrismaClient } from "@prisma/client";

import { ensureBaselineData } from "../lib/bootstrap";
import { env, isDatabaseConfigured } from "../lib/env";
import { getExchangeRatesUrl } from "../lib/repository";
import { toDateOnly } from "../lib/utils";

const prisma = new PrismaClient();

async function main() {
  if (!isDatabaseConfigured) {
    throw new Error("DATABASE_URL is missing. Configure PostgreSQL before syncing rates.");
  }

  await ensureBaselineData(prisma);

  const response = await fetch(getExchangeRatesUrl(), {
    headers: {
      accept: "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(`Exchange rate sync failed with ${response.status}.`);
  }

  const payload = (await response.json()) as {
    date?: string;
    rates?: Record<string, number>;
  };

  const effectiveDate = toDateOnly(payload.date ?? new Date());
  const entries = Object.entries(payload.rates ?? {});
  const rates = [["EUR", 1], ...entries] as Array<[string, number]>;

  for (const [quoteCurrency, rate] of rates) {
    await prisma.exchangeRate.upsert({
      where: {
        effectiveDate_baseCurrency_quoteCurrency: {
          effectiveDate,
          baseCurrency: "EUR",
          quoteCurrency
        }
      },
      update: {
        rate: new Prisma.Decimal(rate)
      },
      create: {
        effectiveDate,
        baseCurrency: "EUR",
        quoteCurrency,
        rate: new Prisma.Decimal(rate)
      }
    });
  }

  console.log(
    `Synced ${rates.length} exchange rates for ${effectiveDate.toISOString().slice(0, 10)} from ${env.EXCHANGE_RATES_BASE_URL}.`
  );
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
