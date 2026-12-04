import { type SupportedCurrency } from '@/i18n/types';
import { logger } from '../lib/logger';

const currencyLogger = logger.child('Currency');

export type ExchangeRateState = {
  rate: number | null; // USD to BRL rate (e.g. 5.65). null if not set
  lastUpdated: string | null;
  source: 'api' | 'manual' | 'none';
  isLoading?: boolean;
  error?: string | null;
};

export const INITIAL_EXCHANGE_RATE_STATE: ExchangeRateState = {
  rate: null,
  lastUpdated: null,
  source: 'none',
  isLoading: false,
  error: null,
};

export function centsToDollars(cents: number): number {
  return cents / 100;
}

export function dollarsToCents(dollars: number): number {
  return Math.round(dollars * 100);
}

/**
 * Parses a user-entered decimal string, accepting both '.' and ',' as decimal
 * separators (e.g. "31,50", "31.50", "1.234,56", "1,234.56").
 */
export function parseDecimalInput(raw: string): number {
  const trimmed = raw.trim().replace(/\s+/g, '');
  if (!trimmed) return Number.NaN;

  const lastComma = trimmed.lastIndexOf(',');
  const lastDot = trimmed.lastIndexOf('.');
  let normalized = trimmed;

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // e.g. "1.234,56" -> require strict dot-thousands grouping before stripping dots
      if (!/^[+-]?\d{1,3}(\.\d{3})+(,\d*)?$/.test(trimmed)) return Number.NaN;
      normalized = trimmed.replace(/\./g, '').replace(',', '.');
    } else {
      // e.g. "1,234.56" -> require strict comma-thousands grouping before stripping commas
      if (!/^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/.test(trimmed)) return Number.NaN;
      normalized = trimmed.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    // Only comma(s) present: reject multiple commas like "12,,34"
    if (trimmed.indexOf(',') !== lastComma) return Number.NaN;
    normalized = trimmed.replace(',', '.');
  } else if (lastDot !== -1) {
    // Only dot(s) present: reject multiple dots like "12..34"
    if (trimmed.indexOf('.') !== lastDot) return Number.NaN;
  }

  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(normalized)) {
    return Number.NaN;
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function formatCents(cents: number, currency: SupportedCurrency = 'USD', locale = 'en-US'): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
    }).format(cents / 100);
  } catch (err) {
    currencyLogger.warn('Intl.NumberFormat failed in formatCents, using fallback formatting:', {
      cents,
      currency,
      locale,
      error: err,
    });
    const symbol = currency === 'BRL' ? 'R$' : '$';
    return `${symbol}${(cents / 100).toFixed(2)}`;
  }
}

export function convertAmount(
  amount: number,
  from: SupportedCurrency,
  to: SupportedCurrency,
  rate: number | null,
): number | null {
  if (from === to) return amount;
  if (rate === null || rate <= 0 || !Number.isFinite(rate)) return null;

  // Conversion between USD and BRL
  if (from === 'USD' && to === 'BRL') {
    return amount * rate;
  }
  if (from === 'BRL' && to === 'USD') {
    return amount / rate;
  }
  return null;
}

export function convertCents(
  cents: number,
  from: SupportedCurrency,
  to: SupportedCurrency,
  rate: number | null,
): number | null {
  const converted = convertAmount(cents, from, to, rate);
  return converted !== null ? Math.round(converted) : null;
}

export type ExchangeRateErrorCode = 'OFFLINE' | 'TIMEOUT' | 'ABORTED' | 'HTTP_ERROR' | 'INVALID_RATE' | 'UNKNOWN';

export class ExchangeRateFetchError extends Error {
  readonly code: ExchangeRateErrorCode;

  constructor(code: ExchangeRateErrorCode, message: string) {
    super(message);
    this.name = 'ExchangeRateFetchError';
    this.code = code;
  }
}

export async function fetchLiveExchangeRate(options?: {
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<{ rate: number; timestamp: string }> {
  const timeoutMs = options?.timeoutMs ?? 5000;

  if (options?.signal?.aborted) {
    throw new ExchangeRateFetchError('ABORTED', 'Request aborted');
  }

  // Immediate offline check for browsers with navigator.onLine
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ExchangeRateFetchError('OFFLINE', 'Connection offline');
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new ExchangeRateFetchError('TIMEOUT', 'Request timed out'));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(new ExchangeRateFetchError('ABORTED', 'Request aborted'));
  };
  if (options?.signal) {
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  currencyLogger.debug('Fetching live USD/BRL exchange rate...');

  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new ExchangeRateFetchError('HTTP_ERROR', `Failed to fetch exchange rate (${res.status})`);
    }
    const data = (await res.json()) as unknown;
    const rates =
      data !== null && typeof data === 'object' && 'rates' in data ? (data as { rates?: unknown }).rates : null;
    const brlRate =
      rates !== null && typeof rates === 'object' && 'BRL' in rates ? (rates as Record<string, unknown>).BRL : null;
    if (typeof brlRate !== 'number' || !Number.isFinite(brlRate) || brlRate <= 0) {
      throw new ExchangeRateFetchError('INVALID_RATE', 'Invalid BRL rate received');
    }
    const rateResult = {
      rate: Number(brlRate.toFixed(4)),
      timestamp: new Date().toISOString(),
    };
    currencyLogger.info('Live USD/BRL exchange rate received:', rateResult.rate);
    return rateResult;
  } catch (err) {
    currencyLogger.warn('Failed to fetch live USD/BRL exchange rate:', err);
    if (err instanceof ExchangeRateFetchError) {
      throw err;
    }

    if (timedOut) {
      throw new ExchangeRateFetchError('TIMEOUT', 'Request timed out');
    }

    if (controller.signal.aborted) {
      const reason = controller.signal.reason;
      if (reason instanceof ExchangeRateFetchError) {
        throw reason;
      }
      throw new ExchangeRateFetchError('ABORTED', 'Request aborted');
    }

    if (
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      (err instanceof TypeError && /failed to fetch|networkerror|load failed/i.test(err.message))
    ) {
      throw new ExchangeRateFetchError('OFFLINE', 'Connection offline');
    }

    throw new ExchangeRateFetchError('UNKNOWN', err instanceof Error ? err.message : 'Unknown network error');
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export function getExchangeRateErrorCode(err: unknown): ExchangeRateErrorCode {
  if (err instanceof ExchangeRateFetchError) {
    return err.code;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'OFFLINE';
  }
  if (err instanceof TypeError && /failed to fetch|networkerror|load failed/i.test(err.message)) {
    return 'OFFLINE';
  }
  return 'UNKNOWN';
}

export type ExchangeRateErrorKey =
  'settings.rateOfflineError' | 'settings.rateTimeoutError' | 'settings.rateFetchFailed';

export function getExchangeRateErrorDetails(err: unknown): {
  key: ExchangeRateErrorKey;
  params?: { error: string };
} {
  const code = getExchangeRateErrorCode(err);
  if (code === 'OFFLINE') {
    return { key: 'settings.rateOfflineError' };
  }
  if (code === 'TIMEOUT') {
    return { key: 'settings.rateTimeoutError' };
  }
  return {
    key: 'settings.rateFetchFailed',
    params: { error: err instanceof Error ? err.message : 'Unknown error' },
  };
}
