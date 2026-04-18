import type { ExchangeRateRecord } from "./types";
import { roundCurrency } from "./utils";

export function resolveExchangeRate(
  fromCurrency: string,
  toCurrency: string,
  rates: ExchangeRateRecord[]
) {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();

  if (from === to) {
    return 1;
  }

  if (!rates.length) {
    return null;
  }

  const baseCurrency = rates[0].baseCurrency.toUpperCase();
  const directRates = new Map<string, number>();

  for (const rate of rates) {
    directRates.set(
      `${rate.baseCurrency.toUpperCase()}:${rate.quoteCurrency.toUpperCase()}`,
      rate.rate
    );
  }

  if (from === baseCurrency) {
    return directRates.get(`${baseCurrency}:${to}`) ?? null;
  }

  if (to === baseCurrency) {
    const baseToFrom = directRates.get(`${baseCurrency}:${from}`);
    return baseToFrom ? 1 / baseToFrom : null;
  }

  const baseToFrom = directRates.get(`${baseCurrency}:${from}`);
  const baseToTo = directRates.get(`${baseCurrency}:${to}`);

  if (!baseToFrom || !baseToTo) {
    return null;
  }

  return baseToTo / baseToFrom;
}

export function convertAmount(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  rates: ExchangeRateRecord[]
) {
  const rate = resolveExchangeRate(fromCurrency, toCurrency, rates);

  if (rate === null) {
    return null;
  }

  return roundCurrency(amount * rate);
}
