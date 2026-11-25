import { useState, useEffect, useMemo } from 'react';
import type { Transaction } from '@/data/transactions';
import { getFinanceRepository } from '@/data/repository';
import { SEARCH_MIN_LENGTH, tokenizeSearchQuery } from '@/data/search';
import { useFinance } from './FinanceContext';
import { logger } from '@/lib/logger';

const searchLogger = logger.child('Search');

export type SearchStatus = 'idle' | 'loading' | 'success' | 'error';

export interface UseTransactionSearchResult {
  status: SearchStatus;
  transactions: Transaction[];
  totalCount: number;
  tokens: string[];
}

export function useTransactionSearch(
  query: string,
  options?: { limit?: number; debounceMs?: number },
): UseTransactionSearchResult {
  const finance = useFinance();
  const limit = options?.limit ?? 500;
  const debounceMs = options?.debounceMs ?? 200;

  const [status, setStatus] = useState<SearchStatus>('idle');
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [totalCount, setTotalCount] = useState(0);

  const trimmed = query.trim();
  const tokens = useMemo(() => tokenizeSearchQuery(trimmed), [trimmed]);

  // Re-execute search when transactions list changes (e.g. after edit/delete)
  const transactionsVersion = finance.transactions;
  const isTxPendingDelete = finance.isTxPendingDelete;

  useEffect(() => {
    if (trimmed.length < SEARCH_MIN_LENGTH) {
      setStatus('idle');
      setTransactions([]);
      setTotalCount(0);
      return;
    }

    setStatus('loading');
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      try {
        searchLogger.debug('Executing search query', { queryLength: trimmed.length, limit });
        const repo = getFinanceRepository();
        const result = await repo.searchTransactions({
          text: trimmed,
          limit,
          signal: controller.signal,
        });

        if (!controller.signal.aborted) {
          const visible = result.transactions.filter(tx => !isTxPendingDelete(tx.id));
          const pendingRemovedCount = result.transactions.length - visible.length;
          const adjustedTotal = Math.max(0, result.totalCount - pendingRemovedCount);

          searchLogger.debug('Search query returned results', {
            count: visible.length,
            totalCount: adjustedTotal,
          });
          setTransactions(visible);
          setTotalCount(adjustedTotal);
          setStatus('success');
        }
      } catch (err: unknown) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        searchLogger.error('Failed to execute transaction search:', err);
        setStatus('error');
        setTransactions([]);
        setTotalCount(0);
      }
    }, debounceMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, limit, debounceMs, transactionsVersion, isTxPendingDelete]);

  return {
    status,
    transactions,
    totalCount,
    tokens,
  };
}
