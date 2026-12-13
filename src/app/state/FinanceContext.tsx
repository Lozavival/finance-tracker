import { createContext, useContext, useState, useMemo, useCallback, useEffect, useRef, type ReactNode } from 'react';
import {
  type Transaction,
  type TransactionDraft,
  type EditingTarget,
  findTransferLegs,
  buildTransferLegs,
  createTransactionId,
} from '@/data/transactions';
import { getToday, toLocalDateString } from '@/data/dates';
import { type CardStatement, buildStatements } from '@/data/cardStatements';
import { type CashMovement, type AccountLedger, buildCashMovements, buildLedgers } from '@/data/ledger';
import { buildInstallments, findInstallmentSeries } from '@/data/installments';
import { type RecurringRule, buildRecurringTransactions, findRecurringSeries } from '@/data/recurring';
import { getFinanceRepository } from '@/data/repository';
import type { RpcCallOptions, WorkspaceSnapshot } from '@/data/repository/types';
import { useSettings } from './SettingsContext';
import { useNotifications } from './NotificationsContext';
import { useI18n } from '@/i18n';
import { fetchLiveExchangeRate, getExchangeRateErrorDetails } from '@/data/currency';
import { logger } from '@/lib/logger';

const financeLogger = logger.child('FinanceContext');

export type DeleteTransactionResult = {
  undo: () => void;
  removedCount: number;
};

export type UndoableRuleActionResult = {
  undo: () => void;
};

export type FinanceContextValue = {
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  statements: CardStatement[];
  movements: CashMovement[];
  ledgers: Record<string, AccountLedger>;
  today: Date;
  loadedFromDate: Date | null;
  syncStatus: 'online' | 'offline';
  loadStatus: 'loading' | 'ready' | 'error';
  isTxPendingDelete: (txId: string) => boolean;
  reloadWorkspace: () => Promise<WorkspaceSnapshot>;
  ensureTransactionsLoaded: (fromDate?: Date | null) => Promise<Transaction[]>;
  setTransactions: React.Dispatch<React.SetStateAction<Transaction[]>>;
  saveTransactionDraft: (draft: TransactionDraft, editingTarget?: EditingTarget | null) => Promise<boolean>;
  deleteTransactionTarget: (
    target: Transaction,
    scope?: 'only-this' | 'this-and-future' | 'all',
  ) => DeleteTransactionResult;
  cancelRecurringRule: (ruleId: string, effectiveDate?: Date) => UndoableRuleActionResult;
  cancelRecurringRulesForAccount: (accountId: string, effectiveDate?: Date) => void;
  deleteRecurringRule: (ruleId: string) => UndoableRuleActionResult;
  deleteRecurringRulesForAccount: (accountId: string) => void;
  reassignType: (fromTypeId: string, toTypeId: string) => void;
  reassignPaymentMethod: (fromMethodId: string, toMethodId: string) => void;
  resetWorkspace: (seedMode?: 'production' | 'development') => Promise<void>;
};

const FinanceContext = createContext<FinanceContextValue | null>(null);

const UNDO_WINDOW_MS = 6000;

export function FinanceProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { settings, dispatch, isCreditCard, findAccount } = useSettings();
  const { reportSyncError, registerResync, notify } = useNotifications();
  const reportSyncErrorRef = useRef(reportSyncError);
  reportSyncErrorRef.current = reportSyncError;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const tRef = useRef(t);
  tRef.current = t;

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [recurringRules, setRecurringRules] = useState<RecurringRule[]>([]);
  const [historicalRollups, setHistoricalRollups] = useState<Record<string, number>>({});
  const [loadedFromDate, setLoadedFromDate] = useState<Date | null>(null);
  const [syncStatus, setSyncStatus] = useState<'online' | 'offline'>('online');
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  const transactionsRef = useRef<Transaction[]>(transactions);
  transactionsRef.current = transactions;
  const recurringRulesRef = useRef<RecurringRule[]>(recurringRules);
  recurringRulesRef.current = recurringRules;
  const loadedFromDateRef = useRef<Date | null>(null);
  loadedFromDateRef.current = loadedFromDate;
  const isMountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const mutationSeqRef = useRef(0);

  const [today, setToday] = useState<Date>(() => getToday());

  // Refresh `today` across midnight rollovers and tab/window visibility changes
  useEffect(() => {
    isMountedRef.current = true;
    const syncToday = () => {
      const current = getToday();
      setToday(prev => (toLocalDateString(prev) === toLocalDateString(current) ? prev : current));
    };

    let midnightTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleMidnight = () => {
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1, 0);
      const ms = Math.max(1000, nextMidnight.getTime() - now.getTime());
      midnightTimer = setTimeout(() => {
        syncToday();
        scheduleMidnight();
      }, ms);
    };

    scheduleMidnight();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncToday();
      }
    };
    window.addEventListener('focus', syncToday);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      isMountedRef.current = false;
      if (midnightTimer) clearTimeout(midnightTimer);
      window.removeEventListener('focus', syncToday);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Track pending deferred deletions across transactions and rules
  const pendingDeletesRef = useRef<
    Map<
      string,
      {
        timer: NodeJS.Timeout;
        commit: (opts?: RpcCallOptions) => void;
        removedTxIds: Set<string>;
        deletedRuleIds: Set<string>;
        canceledRulePatches: Map<string, Date>;
      }
    >
  >(new Map());

  const isTxPendingDelete = useCallback((txId: string) => {
    for (const entry of pendingDeletesRef.current.values()) {
      if (entry.removedTxIds.has(txId)) return true;
    }
    return false;
  }, []);

  // Filter server results so they don't resurrect entities pending deletion
  const filterPendingTxIds = useCallback((serverTxs: Transaction[]) => {
    const pendingIds = new Set<string>();
    for (const entry of pendingDeletesRef.current.values()) {
      for (const id of entry.removedTxIds) {
        pendingIds.add(id);
      }
    }
    if (pendingIds.size === 0) return serverTxs;
    return serverTxs.filter(tx => !pendingIds.has(tx.id));
  }, []);

  const filterPendingRules = useCallback((serverRules: RecurringRule[]) => {
    const deletedRuleIds = new Set<string>();
    const canceledPatches = new Map<string, Date>();
    for (const entry of pendingDeletesRef.current.values()) {
      for (const id of entry.deletedRuleIds) {
        deletedRuleIds.add(id);
      }
      for (const [id, canceledAt] of entry.canceledRulePatches) {
        canceledPatches.set(id, canceledAt);
      }
    }
    if (deletedRuleIds.size === 0 && canceledPatches.size === 0) return serverRules;
    return serverRules
      .filter(r => !deletedRuleIds.has(r.id))
      .map(r => {
        const canceledAt = canceledPatches.get(r.id);
        return canceledAt ? { ...r, status: 'canceled' as const, canceledAt } : r;
      });
  }, []);

  // Flush all pending commits on pagehide using keepalive so nothing is lost on tab/window close
  useEffect(() => {
    function handlePageHide() {
      const entries = Array.from(pendingDeletesRef.current.values());
      pendingDeletesRef.current.clear();
      for (const entry of entries) {
        clearTimeout(entry.timer);
        entry.commit({ keepalive: true });
      }
    }
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);

  const refreshLiveRate = useCallback(
    (currentRateState?: { source: string; rate: number | null }, signal?: AbortSignal) => {
      if (currentRateState?.source !== 'manual' || currentRateState?.rate === null) {
        void fetchLiveExchangeRate({ signal })
          .then(result => {
            if (!isMountedRef.current || signal?.aborted) return;
            void dispatch({
              type: 'settings/updateExchangeRate',
              payload: {
                rate: result.rate,
                lastUpdated: result.timestamp,
                source: 'api',
                error: null,
                isLoading: false,
              },
            });
          })
          .catch(err => {
            if (!isMountedRef.current || signal?.aborted) return;
            const { key, params } = getExchangeRateErrorDetails(err);
            const errorMsg = tRef.current(key, params);

            void dispatch({
              type: 'settings/updateExchangeRate',
              payload: {
                error: errorMsg,
                isLoading: false,
              },
            });

            notifyRef.current.error(key, {
              id: 'rate-fetch-status',
              params,
            });
          });
      }
    },
    [dispatch],
  );
  const refreshLiveRateRef = useRef(refreshLiveRate);
  refreshLiveRateRef.current = refreshLiveRate;

  const reloadWorkspace = useCallback(async (): Promise<WorkspaceSnapshot> => {
    const reqSeq = ++loadSeqRef.current;
    financeLogger.debug('Reloading workspace snapshot...');
    try {
      const repo = getFinanceRepository();
      const snapshot = await repo.loadWorkspace(90);
      if (!isMountedRef.current || reqSeq !== loadSeqRef.current) {
        return snapshot;
      }
      const nextTxs = filterPendingTxIds(snapshot.transactions);
      const nextRules = filterPendingRules(snapshot.recurringRules);
      transactionsRef.current = nextTxs;
      recurringRulesRef.current = nextRules;
      loadedFromDateRef.current = snapshot.loadedFromDate;
      void dispatch({ type: 'settings/hydrate', payload: snapshot.settings });
      setTransactions(nextTxs);
      setRecurringRules(nextRules);
      setHistoricalRollups(snapshot.historicalRollups);
      setLoadedFromDate(snapshot.loadedFromDate);
      setSyncStatus('online');
      setLoadStatus('ready');
      financeLogger.info('Workspace reloaded successfully', {
        transactions: snapshot.transactions.length,
        recurringRules: snapshot.recurringRules.length,
        accounts: snapshot.settings.accounts.length,
      });
      return snapshot;
    } catch (err) {
      if (isMountedRef.current && reqSeq === loadSeqRef.current) {
        financeLogger.error('Failed to reload workspace, switching to offline mode:', err);
        setSyncStatus('offline');
        setLoadStatus('error');
      }
      throw err;
    }
  }, [dispatch, filterPendingTxIds, filterPendingRules]);

  const resetWorkspace = useCallback(
    async (seedMode: 'production' | 'development' = 'development') => {
      financeLogger.warn('Resetting workspace to defaults...', { seedMode });
      // Cancel all pending deferred deletions before resetting the workspace
      for (const entry of pendingDeletesRef.current.values()) {
        clearTimeout(entry.timer);
      }
      pendingDeletesRef.current.clear();
      const reqSeq = ++loadSeqRef.current;

      try {
        const repo = getFinanceRepository();
        const snapshot = await repo.resetSettings(seedMode);
        if (!isMountedRef.current || reqSeq !== loadSeqRef.current) return;
        transactionsRef.current = snapshot.transactions;
        recurringRulesRef.current = snapshot.recurringRules;
        loadedFromDateRef.current = snapshot.loadedFromDate;
        void dispatch({ type: 'settings/hydrate', payload: snapshot.settings });
        setTransactions(snapshot.transactions);
        setRecurringRules(snapshot.recurringRules);
        setHistoricalRollups(snapshot.historicalRollups);
        setLoadedFromDate(snapshot.loadedFromDate);
        setSyncStatus('online');
        setLoadStatus('ready');
        financeLogger.info('Workspace reset and rehydrated successfully', {
          transactions: snapshot.transactions.length,
          recurringRules: snapshot.recurringRules.length,
          accounts: snapshot.settings.accounts.length,
        });
      } catch (err) {
        financeLogger.error('Failed to reset workspace:', err);
        reportSyncErrorRef.current(err);
        throw err;
      }
    },
    [dispatch],
  );

  // Register reloadWorkspace as resync handler
  useEffect(() => {
    return registerResync(async () => {
      await reloadWorkspace();
    });
  }, [registerResync, reloadWorkspace]);

  // Initial load and online listener (runs once on mount; never re-runs on locale change)
  useEffect(() => {
    let cancelled = false;
    const rateAbortController = new AbortController();

    reloadWorkspace()
      .then(snapshot => {
        if (!cancelled) {
          // Auto-fetch exchange rate once from initial workspace snapshot (no duplicate loadWorkspace)
          refreshLiveRateRef.current(snapshot.settings.exchangeRate, rateAbortController.signal);
        }
      })
      .catch(err => {
        if (cancelled) return;
        financeLogger.warn('Initial workspace load failed, application in offline mode:', err);
        notifyRef.current.error('notifications.system.offlineDesc', { id: 'initial-offline' });
      });

    const handleOnline = () => {
      financeLogger.info('Browser returned online, attempting workspace reload...');
      void reloadWorkspace().catch(err => {
        financeLogger.warn('Failed to reload workspace upon reconnecting online:', err);
      });
    };
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      rateAbortController.abort();
      window.removeEventListener('online', handleOnline);
    };
  }, [reloadWorkspace]);

  const ensureTransactionsLoaded = useCallback(
    async (fromDate?: Date | null): Promise<Transaction[]> => {
      const currentCutoff = loadedFromDateRef.current;
      if (!currentCutoff) return transactionsRef.current;

      if (!fromDate || fromDate.getTime() < currentCutoff.getTime()) {
        const reqSeq = ++loadSeqRef.current;
        financeLogger.debug('Loading historical transactions beyond cutoff date...');
        try {
          const allTransactions = await getFinanceRepository().fetchTransactions({});
          if (!isMountedRef.current || reqSeq !== loadSeqRef.current) return transactionsRef.current;
          financeLogger.info(`Loaded ${allTransactions.length} historical transactions beyond cutoff`);
          const nextTxs = filterPendingTxIds(allTransactions);
          transactionsRef.current = nextTxs;
          loadedFromDateRef.current = null;
          setLoadedFromDate(null);
          setHistoricalRollups({});
          setTransactions(nextTxs);
          return nextTxs;
        } catch (err) {
          financeLogger.error('Failed to load historical transactions:', err);
          reportSyncErrorRef.current(err);
        }
      }
      return transactionsRef.current;
    },
    [filterPendingTxIds],
  );

  const statements = useMemo(() => buildStatements(transactions, settings, today), [transactions, settings, today]);

  const movements = useMemo(
    () => buildCashMovements(transactions, statements, settings, historicalRollups, loadedFromDate ?? undefined),
    [transactions, statements, settings, historicalRollups, loadedFromDate],
  );

  const ledgers = useMemo(() => buildLedgers(movements, settings), [movements, settings]);

  const saveTransactionDraft = useCallback(
    async (draft: TransactionDraft, editingTarget?: EditingTarget | null): Promise<boolean> => {
      financeLogger.info('Saving transaction draft:', {
        kind: draft.kind,
        isEditing: Boolean(editingTarget),
        amountCents:
          draft.kind === 'transfer'
            ? draft.value
            : draft.kind === 'installments'
              ? draft.totalValue
              : draft.kind === 'recurring'
                ? draft.value
                : draft.transaction.value,
        currency: draft.kind === 'transfer' ? draft.fromCurrency : draft.transaction.currency,
      });

      const mutSeq = ++mutationSeqRef.current;
      const prevTransactions = transactionsRef.current;
      const prevRules = recurringRulesRef.current;

      let nextTransactions = [...prevTransactions];
      let nextRules = [...prevRules];
      let existingIds: string[] = [];
      let groupId = createTransactionId();
      let transferId = createTransactionId();

      try {
        if (editingTarget) {
          if (editingTarget.kind === 'single') {
            existingIds = [editingTarget.transaction.id];
            nextTransactions = nextTransactions.filter(tx => tx.id !== editingTarget.transaction.id);
          } else if (editingTarget.kind === 'transfer') {
            existingIds = [editingTarget.outgoing.id, editingTarget.incoming.id];
            transferId = editingTarget.outgoing.transferId ?? createTransactionId();
            nextTransactions = nextTransactions.filter(tx => tx.transferId !== transferId);
          } else if (editingTarget.kind === 'installments') {
            existingIds = editingTarget.series.map(tx => tx.id);
            groupId = editingTarget.series[0]?.installment?.groupId ?? createTransactionId();
            nextTransactions = nextTransactions.filter(tx => tx.installment?.groupId !== groupId);
          } else if (editingTarget.kind === 'recurring') {
            existingIds = editingTarget.series.map(tx => tx.id);
            nextTransactions = nextTransactions.filter(tx => tx.recurring?.ruleId !== editingTarget.ruleId);
            if (draft.kind !== 'recurring') {
              nextRules = nextRules.filter(r => r.id !== editingTarget.ruleId);
            }
          }
        }

        if (draft.kind === 'single') {
          const id = existingIds[0] ?? createTransactionId();
          nextTransactions.push({ ...draft.transaction, id });
        } else if (draft.kind === 'transfer') {
          const ids: [string, string] = [
            existingIds[0] ?? createTransactionId(),
            existingIds[1] ?? createTransactionId(),
          ];
          const fromAcc = findAccount(draft.fromAccountId);
          const toAcc = findAccount(draft.toAccountId);
          const legs = buildTransferLegs(draft, transferId, ids, {
            fromName: fromAcc?.name,
            toName: toAcc?.name,
          });
          nextTransactions.push(legs[0], legs[1]);
        } else if (draft.kind === 'installments') {
          if (!isCreditCard(draft.transaction.paymentMethodId)) {
            const id = existingIds[0] ?? createTransactionId();
            nextTransactions.push({
              ...draft.transaction,
              id,
              date: draft.firstDate,
              value: draft.totalValue,
            });
          } else {
            const ids = Array.from({ length: draft.count }, (_, i) => existingIds[i] ?? createTransactionId());
            const newInstallments = buildInstallments(draft, groupId, ids);
            nextTransactions.push(...newInstallments);
          }
        } else if (draft.kind === 'recurring') {
          const ruleId =
            editingTarget && editingTarget.kind === 'recurring' ? editingTarget.ruleId : createTransactionId();
          const newRule: RecurringRule = {
            id: ruleId,
            description: draft.transaction.description,
            value: draft.value,
            currency: draft.transaction.currency,
            direction: draft.transaction.direction,
            typeId: draft.transaction.typeId,
            accountId: draft.transaction.accountId,
            paymentMethodId: draft.transaction.paymentMethodId,
            startDate: draft.startDate,
            frequency: draft.frequency,
            limit: draft.limit,
            status: 'active',
            createdAt: getToday(),
          };
          nextRules = [...nextRules.filter(r => r.id !== ruleId), newRule];
          const newInstances = buildRecurringTransactions(newRule, i => existingIds[i] ?? createTransactionId());
          nextTransactions.push(...newInstances);
        }

        transactionsRef.current = nextTransactions;
        recurringRulesRef.current = nextRules;
        setTransactions(nextTransactions);
        if (nextRules !== prevRules) {
          setRecurringRules(nextRules);
        }

        const result = await getFinanceRepository().saveTransactionDraft(draft, editingTarget);
        if (!isMountedRef.current || mutSeq !== mutationSeqRef.current) {
          return true;
        }
        const filteredTxs = filterPendingTxIds(result.transactions);
        const filteredRules = filterPendingRules(result.recurringRules);
        transactionsRef.current = filteredTxs;
        recurringRulesRef.current = filteredRules;
        setTransactions(filteredTxs);
        setRecurringRules(filteredRules);
        if (result.historicalRollups) {
          setHistoricalRollups(result.historicalRollups);
        }
        financeLogger.info('Transaction draft persisted successfully');
        return true;
      } catch (err) {
        financeLogger.error('Failed to persist transaction draft:', err);
        if (isMountedRef.current && mutSeq === mutationSeqRef.current) {
          transactionsRef.current = prevTransactions;
          recurringRulesRef.current = prevRules;
          setTransactions(prevTransactions);
          setRecurringRules(prevRules);
        }
        reportSyncErrorRef.current(err);
        return false;
      }
    },
    [findAccount, isCreditCard, filterPendingTxIds, filterPendingRules],
  );

  const deleteTransactionTarget = useCallback(
    (target: Transaction, scope: 'only-this' | 'this-and-future' | 'all' = 'only-this'): DeleteTransactionResult => {
      const prevTransactions = transactionsRef.current;
      const prevRules = recurringRulesRef.current;

      let removedTransactions: Transaction[] = [];
      let nextTransactions = prevTransactions;
      let nextRules = prevRules;
      const deletedRuleIds = new Set<string>();
      const canceledRulePatches = new Map<string, Date>();
      let affectedRuleBackup: RecurringRule | undefined;

      if (target.transferId) {
        removedTransactions = prevTransactions.filter(tx => tx.transferId === target.transferId);
        nextTransactions = prevTransactions.filter(tx => tx.transferId !== target.transferId);
      } else if (target.installment) {
        removedTransactions = prevTransactions.filter(tx => tx.installment?.groupId === target.installment!.groupId);
        nextTransactions = prevTransactions.filter(tx => tx.installment?.groupId !== target.installment!.groupId);
      } else if (target.recurring) {
        const ruleId = target.recurring.ruleId;
        if (scope === 'all') {
          affectedRuleBackup = prevRules.find(r => r.id === ruleId);
          deletedRuleIds.add(ruleId);
          nextRules = prevRules.filter(r => r.id !== ruleId);
          removedTransactions = prevTransactions.filter(tx => tx.recurring?.ruleId === ruleId);
          nextTransactions = prevTransactions.filter(tx => tx.recurring?.ruleId !== ruleId);
        } else if (scope === 'this-and-future') {
          affectedRuleBackup = prevRules.find(r => r.id === ruleId);
          canceledRulePatches.set(ruleId, target.date);
          nextRules = prevRules.map(r => (r.id === ruleId ? { ...r, status: 'canceled', canceledAt: target.date } : r));
          removedTransactions = prevTransactions.filter(
            tx => tx.recurring?.ruleId === ruleId && tx.date.getTime() >= target.date.getTime(),
          );
          nextTransactions = prevTransactions.filter(
            tx => !(tx.recurring?.ruleId === ruleId && tx.date.getTime() >= target.date.getTime()),
          );
        } else {
          removedTransactions = prevTransactions.filter(tx => tx.id === target.id);
          nextTransactions = prevTransactions.filter(tx => tx.id !== target.id);
        }
      } else {
        removedTransactions = prevTransactions.filter(tx => tx.id === target.id);
        nextTransactions = prevTransactions.filter(tx => tx.id !== target.id);
      }

      transactionsRef.current = nextTransactions;
      setTransactions(nextTransactions);
      if (nextRules !== prevRules) {
        recurringRulesRef.current = nextRules;
        setRecurringRules(nextRules);
      }

      const removedIds = new Set(removedTransactions.map(tx => tx.id));
      const operationKey = `tx-delete-${target.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      financeLogger.info('deleteTransactionTarget scheduled:', {
        targetId: target.id,
        scope,
        removedCount: removedTransactions.length,
      });

      const commit = (opts?: RpcCallOptions) => {
        pendingDeletesRef.current.delete(operationKey);
        financeLogger.debug('Committing deferred transaction deletion:', { targetId: target.id, scope });
        void getFinanceRepository()
          .deleteTransactionTarget(target, scope, opts)
          .then(result => {
            if (!isMountedRef.current || opts?.keepalive) return;
            const filteredTxs = filterPendingTxIds(result.transactions);
            const filteredRules = filterPendingRules(result.recurringRules);
            transactionsRef.current = filteredTxs;
            recurringRulesRef.current = filteredRules;
            setTransactions(filteredTxs);
            setRecurringRules(filteredRules);
            if (result.historicalRollups) {
              setHistoricalRollups(result.historicalRollups);
            }
            financeLogger.info('Deferred transaction deletion persisted successfully:', target.id);
          })
          .catch(err => {
            if (!isMountedRef.current || opts?.keepalive) return;
            financeLogger.error('Deferred transaction deletion persistence failed:', err);
            reportSyncErrorRef.current(err);
          });
      };

      const timer = setTimeout(() => commit(), UNDO_WINDOW_MS);

      pendingDeletesRef.current.set(operationKey, {
        timer,
        commit,
        removedTxIds: removedIds,
        deletedRuleIds,
        canceledRulePatches,
      });

      const undo = () => {
        const pending = pendingDeletesRef.current.get(operationKey);
        if (!pending) {
          financeLogger.warn('Undo ignored because deletion was already committed or cleared:', {
            targetId: target.id,
          });
          return;
        }
        financeLogger.info('Undoing transaction deletion:', { targetId: target.id });
        clearTimeout(pending.timer);
        pendingDeletesRef.current.delete(operationKey);

        setTransactions(prev => {
          const existingIds = new Set(prev.map(tx => tx.id));
          const toAdd = removedTransactions.filter(tx => !existingIds.has(tx.id));
          const restored = [...prev, ...toAdd];
          transactionsRef.current = restored;
          return restored;
        });

        if (affectedRuleBackup) {
          const backup = affectedRuleBackup;
          setRecurringRules(prev => {
            const exists = prev.some(r => r.id === backup.id);
            const restored = exists ? prev.map(r => (r.id === backup.id ? backup : r)) : [...prev, backup];
            recurringRulesRef.current = restored;
            return restored;
          });
        }
      };

      return {
        undo,
        removedCount: Math.max(1, removedTransactions.length),
      };
    },
    [filterPendingTxIds, filterPendingRules],
  );

  const cancelRecurringRule = useCallback(
    (ruleId: string, effectiveDate: Date = today): UndoableRuleActionResult => {
      const prevRules = recurringRulesRef.current;
      const prevTransactions = transactionsRef.current;
      const affectedRuleBackup = prevRules.find(r => r.id === ruleId);

      const nextRules = prevRules.map(r =>
        r.id === ruleId ? { ...r, status: 'canceled' as const, canceledAt: effectiveDate } : r,
      );
      const removedTransactions = prevTransactions.filter(
        tx => tx.recurring?.ruleId === ruleId && tx.date.getTime() >= effectiveDate.getTime(),
      );
      const nextTransactions = prevTransactions.filter(
        tx => !(tx.recurring?.ruleId === ruleId && tx.date.getTime() >= effectiveDate.getTime()),
      );

      recurringRulesRef.current = nextRules;
      transactionsRef.current = nextTransactions;
      setRecurringRules(nextRules);
      setTransactions(nextTransactions);

      const removedIds = new Set(removedTransactions.map(tx => tx.id));
      const canceledRulePatches = new Map<string, Date>([[ruleId, effectiveDate]]);
      const operationKey = `rule-cancel-${ruleId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      financeLogger.info('cancelRecurringRule scheduled:', { ruleId, effectiveDate });

      const commit = (opts?: RpcCallOptions) => {
        pendingDeletesRef.current.delete(operationKey);
        financeLogger.debug('Committing deferred cancelRecurringRule:', ruleId);
        void getFinanceRepository()
          .cancelRecurringRule(ruleId, effectiveDate, opts)
          .then(result => {
            if (!isMountedRef.current || opts?.keepalive) return;
            const filteredTxs = filterPendingTxIds(result.transactions);
            const filteredRules = filterPendingRules(result.recurringRules);
            transactionsRef.current = filteredTxs;
            recurringRulesRef.current = filteredRules;
            setTransactions(filteredTxs);
            setRecurringRules(filteredRules);
            if (result.historicalRollups) {
              setHistoricalRollups(result.historicalRollups);
            }
            financeLogger.info('Deferred cancelRecurringRule persisted successfully:', ruleId);
          })
          .catch(err => {
            if (!isMountedRef.current || opts?.keepalive) return;
            financeLogger.error('Deferred cancelRecurringRule persistence failed:', err);
            reportSyncErrorRef.current(err);
          });
      };

      const timer = setTimeout(() => commit(), UNDO_WINDOW_MS);

      pendingDeletesRef.current.set(operationKey, {
        timer,
        commit,
        removedTxIds: removedIds,
        deletedRuleIds: new Set(),
        canceledRulePatches,
      });

      const undo = () => {
        const pending = pendingDeletesRef.current.get(operationKey);
        if (!pending) {
          financeLogger.warn('Undo ignored because cancelRecurringRule was already committed:', ruleId);
          return;
        }
        financeLogger.info('Undoing cancelRecurringRule:', ruleId);
        clearTimeout(pending.timer);
        pendingDeletesRef.current.delete(operationKey);

        if (affectedRuleBackup) {
          const backup = affectedRuleBackup;
          setRecurringRules(prev => {
            const restored = prev.map(r => (r.id === backup.id ? backup : r));
            recurringRulesRef.current = restored;
            return restored;
          });
        }
        setTransactions(prev => {
          const existingIds = new Set(prev.map(tx => tx.id));
          const toAdd = removedTransactions.filter(tx => !existingIds.has(tx.id));
          const restored = [...prev, ...toAdd];
          transactionsRef.current = restored;
          return restored;
        });
      };

      return { undo };
    },
    [today, filterPendingTxIds, filterPendingRules],
  );

  const deleteRecurringRule = useCallback(
    (ruleId: string): UndoableRuleActionResult => {
      const prevRules = recurringRulesRef.current;
      const prevTransactions = transactionsRef.current;
      const affectedRuleBackup = prevRules.find(r => r.id === ruleId);

      const nextRules = prevRules.filter(r => r.id !== ruleId);
      const removedTransactions = prevTransactions.filter(tx => tx.recurring?.ruleId === ruleId);
      const nextTransactions = prevTransactions.filter(tx => tx.recurring?.ruleId !== ruleId);

      recurringRulesRef.current = nextRules;
      transactionsRef.current = nextTransactions;
      setRecurringRules(nextRules);
      setTransactions(nextTransactions);

      const removedIds = new Set(removedTransactions.map(tx => tx.id));
      const deletedRuleIds = new Set<string>([ruleId]);
      const operationKey = `rule-delete-${ruleId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      financeLogger.info('deleteRecurringRule scheduled:', ruleId);

      const commit = (opts?: RpcCallOptions) => {
        pendingDeletesRef.current.delete(operationKey);
        financeLogger.debug('Committing deferred deleteRecurringRule:', ruleId);
        void getFinanceRepository()
          .deleteRecurringRule(ruleId, opts)
          .then(result => {
            if (!isMountedRef.current || opts?.keepalive) return;
            const filteredTxs = filterPendingTxIds(result.transactions);
            const filteredRules = filterPendingRules(result.recurringRules);
            transactionsRef.current = filteredTxs;
            recurringRulesRef.current = filteredRules;
            setTransactions(filteredTxs);
            setRecurringRules(filteredRules);
            if (result.historicalRollups) {
              setHistoricalRollups(result.historicalRollups);
            }
            financeLogger.info('Deferred deleteRecurringRule persisted successfully:', ruleId);
          })
          .catch(err => {
            if (!isMountedRef.current || opts?.keepalive) return;
            financeLogger.error('Deferred deleteRecurringRule persistence failed:', err);
            reportSyncErrorRef.current(err);
          });
      };

      const timer = setTimeout(() => commit(), UNDO_WINDOW_MS);

      pendingDeletesRef.current.set(operationKey, {
        timer,
        commit,
        removedTxIds: removedIds,
        deletedRuleIds,
        canceledRulePatches: new Map(),
      });

      const undo = () => {
        const pending = pendingDeletesRef.current.get(operationKey);
        if (!pending) {
          financeLogger.warn('Undo ignored because deleteRecurringRule was already committed:', ruleId);
          return;
        }
        financeLogger.info('Undoing deleteRecurringRule:', ruleId);
        clearTimeout(pending.timer);
        pendingDeletesRef.current.delete(operationKey);

        if (affectedRuleBackup) {
          const backup = affectedRuleBackup;
          setRecurringRules(prev => {
            const exists = prev.some(r => r.id === backup.id);
            const restored = exists ? prev.map(r => (r.id === backup.id ? backup : r)) : [...prev, backup];
            recurringRulesRef.current = restored;
            return restored;
          });
        }
        setTransactions(prev => {
          const existingIds = new Set(prev.map(tx => tx.id));
          const toAdd = removedTransactions.filter(tx => !existingIds.has(tx.id));
          const restored = [...prev, ...toAdd];
          transactionsRef.current = restored;
          return restored;
        });
      };

      return { undo };
    },
    [filterPendingTxIds, filterPendingRules],
  );

  const cancelRecurringRulesForAccount = useCallback(
    (accountId: string, effectiveDate: Date = today) => {
      const activeRules = recurringRules.filter(r => r.accountId === accountId && r.status === 'active');
      if (activeRules.length === 0) return;

      const activeRuleIds = new Set(activeRules.map(r => r.id));
      financeLogger.info('cancelRecurringRulesForAccount:', {
        accountId,
        effectiveDate: Number.isNaN(effectiveDate.getTime()) ? 'Invalid Date' : effectiveDate.toISOString(),
        affectedRulesCount: activeRules.length,
      });

      setRecurringRules(prev =>
        prev.map(r => (activeRuleIds.has(r.id) ? { ...r, status: 'canceled', canceledAt: effectiveDate } : r)),
      );

      setTransactions(prev =>
        prev.filter(
          t => !(t.recurring && activeRuleIds.has(t.recurring.ruleId) && t.date.getTime() >= effectiveDate.getTime()),
        ),
      );
    },
    [recurringRules, today],
  );

  const deleteRecurringRulesForAccount = useCallback((accountId: string) => {
    financeLogger.info('deleteRecurringRulesForAccount:', { accountId });
    setRecurringRules(prev => prev.filter(r => r.accountId !== accountId));
    setTransactions(prev => prev.filter(t => t.accountId !== accountId));
  }, []);

  const reassignType = useCallback((fromTypeId: string, toTypeId: string) => {
    financeLogger.info('reassignType:', { fromTypeId, toTypeId });
    setTransactions(prev => prev.map(t => (t.typeId === fromTypeId ? { ...t, typeId: toTypeId } : t)));
    setRecurringRules(prev => prev.map(r => (r.typeId === fromTypeId ? { ...r, typeId: toTypeId } : r)));
  }, []);

  const reassignPaymentMethod = useCallback((fromMethodId: string, toMethodId: string) => {
    financeLogger.info('reassignPaymentMethod:', { fromMethodId, toMethodId });
    setTransactions(prev =>
      prev.map(t => (t.paymentMethodId === fromMethodId ? { ...t, paymentMethodId: toMethodId } : t)),
    );
    setRecurringRules(prev =>
      prev.map(r => (r.paymentMethodId === fromMethodId ? { ...r, paymentMethodId: toMethodId } : r)),
    );
  }, []);

  const value = useMemo(
    () => ({
      transactions,
      recurringRules,
      statements,
      movements,
      ledgers,
      today,
      loadedFromDate,
      syncStatus,
      loadStatus,
      isTxPendingDelete,
      reloadWorkspace,
      ensureTransactionsLoaded,
      setTransactions,
      saveTransactionDraft,
      deleteTransactionTarget,
      cancelRecurringRule,
      cancelRecurringRulesForAccount,
      deleteRecurringRule,
      deleteRecurringRulesForAccount,
      reassignType,
      reassignPaymentMethod,
      resetWorkspace,
    }),
    [
      transactions,
      recurringRules,
      statements,
      movements,
      ledgers,
      today,
      loadedFromDate,
      syncStatus,
      loadStatus,
      isTxPendingDelete,
      reloadWorkspace,
      ensureTransactionsLoaded,
      saveTransactionDraft,
      deleteTransactionTarget,
      cancelRecurringRule,
      cancelRecurringRulesForAccount,
      deleteRecurringRule,
      deleteRecurringRulesForAccount,
      reassignType,
      reassignPaymentMethod,
      resetWorkspace,
    ],
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance() {
  const context = useContext(FinanceContext);
  if (!context) {
    throw new Error('useFinance must be used within a FinanceProvider');
  }
  return context;
}

export { findTransferLegs, findInstallmentSeries, findRecurringSeries };
