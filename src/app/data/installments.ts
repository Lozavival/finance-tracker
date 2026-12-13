import { addMonthsClamped } from './dates';
import type { Transaction, TransactionDraft, InstallmentInfo } from './transactions';
import { logger } from '../lib/logger';

const installmentsLogger = logger.child('Installments');

export const MAX_INSTALLMENTS = 48;

/** Splits a total (in integer cents) into `count` cent-exact parts; remainder goes to the first part. */
export function splitInstallmentValues(totalCents: number, count: number): number[] {
  if (!Number.isFinite(totalCents)) {
    throw new RangeError('totalCents must be a finite number');
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError('installment count must be a positive integer');
  }
  const cents = Math.round(totalCents);
  const base = Math.floor(cents / count);
  const remainder = cents - base * count;
  return Array.from({ length: count }, (_, i) => base + (i === 0 ? remainder : 0));
}

/** Adds months keeping the day, clamped to the target month's last day. */

export function buildInstallments(
  draft: Extract<TransactionDraft, { kind: 'installments' }>,
  groupId: string,
  ids: string[],
): Transaction[] {
  if (ids.length < draft.count) {
    throw new RangeError(`Expected at least ${draft.count} transaction IDs, received ${ids.length}`);
  }
  installmentsLogger.debug('Building installment series', {
    groupId,
    count: draft.count,
    totalCents: draft.totalValue,
    firstDate: draft.firstDate,
  });
  const values = splitInstallmentValues(draft.totalValue, draft.count);
  return values.map((value, i) => ({
    ...draft.transaction,
    id: ids[i],
    date: addMonthsClamped(draft.firstDate, i),
    value,
    installment: { groupId, number: i + 1, total: draft.count },
  }));
}

export function findInstallmentSeries(transactions: Transaction[], tx: Transaction): Transaction[] | null {
  if (!tx.installment) return null;
  const series = transactions.filter(t => t.installment?.groupId === tx.installment!.groupId);
  if (series.length === 0) return null;
  // Sort by installment number
  return series.sort((a, b) => a.installment!.number - b.installment!.number);
}

export function formatInstallmentLabel(info: InstallmentInfo) {
  if (info.number === -1) {
    return `${info.total} Installments`;
  }
  return `${info.number}/${info.total}`;
}
