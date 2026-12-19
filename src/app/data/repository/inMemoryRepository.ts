import { addDays, getToday } from '@/data/dates';
import type { GoalCategory } from '@/data/goals';
import { buildInstallments } from '@/data/installments';
import {
  type RecurringRule,
  type RecurringScope,
  buildRecurringTransactions,
  normalizeRecurrenceInterval,
  planRecurringEdit,
} from '@/data/recurring';
import { PRODUCTION_DEFAULT_SETTINGS } from '@/data/defaults';
import { DEV_DEFAULT_SETTINGS, SEEDED_RECURRING_RULES, SEEDED_TRANSACTIONS } from '@/data/fixtures';
import {
  type AccountConfig,
  type PaymentMethodConfig,
  type Settings,
  type TransactionTypeConfig,
  CREDIT_CARD_METHOD_ID,
  TRANSFER_TYPE_ID,
  findAccount,
  isCreditCard,
} from '@/data/settings';
import {
  type EditingTarget,
  type Transaction,
  type TransactionDraft,
  buildTransferLegs,
  createTransactionId,
} from '@/data/transactions';
import type { SupportedCurrency, SupportedLocale } from '@/i18n/types';
import {
  RepositoryConflictError,
  RepositoryNotFoundError,
  RepositoryValidationError,
  type FinanceRepository,
  type SaveTransactionResult,
  type TransactionQuery,
  type TransactionSearchQuery,
  type TransactionSearchResult,
  type WorkspaceSnapshot,
} from './types';
import { SEARCH_MIN_LENGTH, tokenizeSearchQuery, foldText, compareSearchOrder } from '@/data/search';
import { logger } from '../../lib/logger';

export class InMemoryFinanceRepository implements FinanceRepository {
  private readonly logger = logger.child('InMemoryRepo');
  private settings: Settings;
  private transactions: Transaction[];
  private recurringRules: RecurringRule[];

  constructor(private readonly mode: 'production' | 'development' = 'development') {
    if (mode === 'production') {
      this.settings = structuredClone(PRODUCTION_DEFAULT_SETTINGS);
      this.transactions = [];
      this.recurringRules = [];
    } else {
      this.settings = structuredClone(DEV_DEFAULT_SETTINGS);
      this.transactions = [...SEEDED_TRANSACTIONS];
      this.recurringRules = [...SEEDED_RECURRING_RULES];
    }
  }

  loadWorkspace(windowDays = 90): Promise<WorkspaceSnapshot> {
    const cutoffDate = windowDays > 0 ? addDays(getToday(), -windowDays) : null;
    if (!cutoffDate) {
      return Promise.resolve({
        settings: this.settings,
        transactions: [...this.transactions].sort((a, b) => a.date.getTime() - b.date.getTime()),
        recurringRules: [...this.recurringRules],
        historicalRollups: {},
        loadedFromDate: null,
      });
    }

    const historicalRollups: Record<string, number> = {};
    const windowed: Transaction[] = [];

    for (const tx of this.transactions) {
      if (tx.date.getTime() >= cutoffDate.getTime() || isCreditCard(this.settings, tx.paymentMethodId)) {
        windowed.push(tx);
      } else {
        const acc = findAccount(this.settings, tx.accountId);
        if (acc && tx.date.getTime() >= acc.openingDate.getTime()) {
          const key = `${tx.accountId}:${tx.currency}`;
          const delta = tx.direction === 'income' ? tx.value : -tx.value;
          historicalRollups[key] = (historicalRollups[key] ?? 0) + delta;
        }
      }
    }

    windowed.sort((a, b) => a.date.getTime() - b.date.getTime());
    this.logger.debug('loadWorkspace completed', { windowDays, transactionsCount: windowed.length });

    return Promise.resolve({
      settings: this.settings,
      transactions: windowed,
      recurringRules: [...this.recurringRules],
      historicalRollups,
      loadedFromDate: cutoffDate,
    });
  }

  fetchTransactions(query: TransactionQuery): Promise<Transaction[]> {
    return Promise.resolve(
      this.transactions
        .filter(tx => {
          if (query.fromDate && tx.date.getTime() < query.fromDate.getTime()) return false;
          if (query.toDate && tx.date.getTime() > query.toDate.getTime()) return false;
          if (query.accountId && tx.accountId !== query.accountId) return false;
          return true;
        })
        .sort((a, b) => a.date.getTime() - b.date.getTime()),
    );
  }

  searchTransactions(query: TransactionSearchQuery): Promise<TransactionSearchResult> {
    const rawText = query.text?.trim() ?? '';
    const tokens = tokenizeSearchQuery(rawText);
    if (tokens.length === 0 || rawText.length < SEARCH_MIN_LENGTH) {
      return Promise.resolve({ transactions: [], totalCount: 0 });
    }

    const limit = Math.min(Math.max(query.limit ?? 500, 1), 2000);
    const matched = this.transactions.filter(tx => {
      const foldedDesc = foldText(tx.description);
      return tokens.every(tok => foldedDesc.includes(tok));
    });

    const sorted = [...matched].sort(compareSearchOrder(getToday()));
    this.logger.debug('searchTransactions completed', {
      rawText,
      totalCount: matched.length,
      returnedCount: Math.min(sorted.length, limit),
    });
    return Promise.resolve({
      transactions: sorted.slice(0, limit),
      totalCount: matched.length,
    });
  }

  saveTransactionDraft(
    draft: TransactionDraft,
    editingTarget?: EditingTarget | null,
    scope: RecurringScope = 'all',
  ): Promise<SaveTransactionResult> {
    let nextTransactions = [...this.transactions];
    let existingIds: string[] = [];
    let groupId = createTransactionId();
    let transferId = createTransactionId();
    let handledRecurringEdit = false;

    if (editingTarget) {
      if (editingTarget.kind === 'single') {
        existingIds = [editingTarget.transaction.id];
        nextTransactions = nextTransactions.filter(t => t.id !== editingTarget.transaction.id);
      } else if (editingTarget.kind === 'transfer') {
        existingIds = [editingTarget.outgoing.id, editingTarget.incoming.id];
        transferId = editingTarget.outgoing.transferId ?? createTransactionId();
        nextTransactions = nextTransactions.filter(t => t.transferId !== transferId);
      } else if (editingTarget.kind === 'installments') {
        existingIds = editingTarget.series.map(t => t.id);
        groupId = editingTarget.series[0]?.installment?.groupId ?? createTransactionId();
        nextTransactions = nextTransactions.filter(t => t.installment?.groupId !== groupId);
      } else if (editingTarget.kind === 'recurring') {
        if (draft.kind === 'recurring') {
          const anchorTx = editingTarget.anchorTransaction ?? editingTarget.series[0];
          if (anchorTx) {
            handledRecurringEdit = true;
            let txIdIdx = 0;
            const plan = planRecurringEdit({
              draft,
              ruleId: editingTarget.ruleId,
              scope,
              anchorTx,
              originalRule: this.recurringRules.find(r => r.id === editingTarget.ruleId),
              ruleTransactions: this.transactions.filter(t => t.recurring?.ruleId === editingTarget.ruleId),
              today: getToday(),
              generateId: () => editingTarget.generatedIds?.txIds?.[txIdIdx++] ?? createTransactionId(),
              generateRuleId: () => editingTarget.generatedIds?.ruleId ?? createTransactionId(),
            });
            const deleteSet = new Set(plan.deleteTransactionIds);
            nextTransactions = nextTransactions.filter(t => !deleteSet.has(t.id));
            nextTransactions.push(...plan.upsertTransactions);
            if (plan.upsertRules.length > 0) {
              const upsertIds = new Set(plan.upsertRules.map(r => r.id));
              this.recurringRules = [...this.recurringRules.filter(r => !upsertIds.has(r.id)), ...plan.upsertRules];
            }
          }
        }

        if (!handledRecurringEdit) {
          existingIds = editingTarget.series.map(t => t.id);
          nextTransactions = nextTransactions.filter(t => t.recurring?.ruleId !== editingTarget.ruleId);
          if (draft.kind !== 'recurring') {
            this.recurringRules = this.recurringRules.filter(r => r.id !== editingTarget.ruleId);
          }
        }
      }
    }

    if (!handledRecurringEdit) {
      if (draft.kind === 'single') {
        const id = existingIds[0] ?? createTransactionId();
        nextTransactions.push({ ...draft.transaction, id });
      } else if (draft.kind === 'transfer') {
        const ids: [string, string] = [
          existingIds[0] ?? createTransactionId(),
          existingIds[1] ?? createTransactionId(),
        ];
        const fromAcc = findAccount(this.settings, draft.fromAccountId);
        const toAcc = findAccount(this.settings, draft.toAccountId);
        const legs = buildTransferLegs(draft, transferId, ids, {
          fromName: fromAcc?.name,
          toName: toAcc?.name,
        });
        nextTransactions.push(legs[0], legs[1]);
      } else if (draft.kind === 'installments') {
        if (!isCreditCard(this.settings, draft.transaction.paymentMethodId)) {
          const id = existingIds[0] ?? createTransactionId();
          nextTransactions.push({
            ...draft.transaction,
            id,
            date: draft.firstDate,
            value: draft.totalValue,
          });
        } else {
          const ids = Array.from({ length: draft.count }, (_, i) => existingIds[i] ?? createTransactionId());
          nextTransactions.push(...buildInstallments(draft, groupId, ids));
        }
      } else if (draft.kind === 'recurring') {
        const ruleId =
          editingTarget && editingTarget.kind === 'recurring' ? editingTarget.ruleId : createTransactionId();
        const originalRule =
          editingTarget && editingTarget.kind === 'recurring'
            ? this.recurringRules.find(r => r.id === ruleId)
            : undefined;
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
          interval: normalizeRecurrenceInterval(draft.interval),
          limit: draft.limit,
          status: 'active',
          createdAt: originalRule?.createdAt ?? getToday(),
        };
        this.recurringRules = [...this.recurringRules.filter(r => r.id !== ruleId), newRule];
        const newInstances = buildRecurringTransactions(newRule, i => existingIds[i] ?? createTransactionId());
        nextTransactions.push(...newInstances);
      }
    }

    this.transactions = nextTransactions;
    this.logger.info('saveTransactionDraft completed', {
      kind: draft.kind,
      isEditing: Boolean(editingTarget),
      totalTransactions: this.transactions.length,
    });
    return Promise.resolve({
      transactions: [...this.transactions],
      recurringRules: [...this.recurringRules],
    });
  }

  deleteTransactionTarget(
    target: Transaction,
    scope: 'only-this' | 'this-and-future' | 'all' = 'only-this',
  ): Promise<SaveTransactionResult> {
    if (target.transferId) {
      this.transactions = this.transactions.filter(t => t.transferId !== target.transferId);
    } else if (target.installment) {
      this.transactions = this.transactions.filter(t => t.installment?.groupId !== target.installment!.groupId);
    } else if (target.recurring) {
      const ruleId = target.recurring.ruleId;
      if (scope === 'all') {
        this.recurringRules = this.recurringRules.filter(r => r.id !== ruleId);
        this.transactions = this.transactions.filter(t => t.recurring?.ruleId !== ruleId);
      } else if (scope === 'this-and-future') {
        this.recurringRules = this.recurringRules.map(r =>
          r.id === ruleId ? { ...r, status: 'canceled', canceledAt: target.date } : r,
        );
        this.transactions = this.transactions.filter(
          t => !(t.recurring?.ruleId === ruleId && t.date.getTime() >= target.date.getTime()),
        );
      } else {
        this.transactions = this.transactions.filter(t => t.id !== target.id);
      }
    } else {
      this.transactions = this.transactions.filter(t => t.id !== target.id);
    }

    this.logger.info('deleteTransactionTarget completed', {
      targetId: target.id,
      scope,
      remainingTransactions: this.transactions.length,
    });

    return Promise.resolve({
      transactions: [...this.transactions],
      recurringRules: [...this.recurringRules],
    });
  }

  cancelRecurringRule(ruleId: string, effectiveDate: Date): Promise<SaveTransactionResult> {
    this.recurringRules = this.recurringRules.map(r =>
      r.id === ruleId ? { ...r, status: 'canceled', canceledAt: effectiveDate } : r,
    );
    this.transactions = this.transactions.filter(
      t => !(t.recurring?.ruleId === ruleId && t.date.getTime() >= effectiveDate.getTime()),
    );
    return Promise.resolve({
      transactions: [...this.transactions],
      recurringRules: [...this.recurringRules],
    });
  }

  deleteRecurringRule(ruleId: string): Promise<SaveTransactionResult> {
    this.recurringRules = this.recurringRules.filter(r => r.id !== ruleId);
    this.transactions = this.transactions.filter(t => t.recurring?.ruleId !== ruleId);
    return Promise.resolve({
      transactions: [...this.transactions],
      recurringRules: [...this.recurringRules],
    });
  }

  createAccount(account: AccountConfig): Promise<void> {
    this.settings = {
      ...this.settings,
      accounts: [...this.settings.accounts, account],
    };
    return Promise.resolve();
  }

  updateAccount(id: string, changes: Partial<Omit<AccountConfig, 'id'>>): Promise<void> {
    const target = this.settings.accounts.find(a => a.id === id);
    if (!target) {
      return Promise.reject(new RepositoryNotFoundError(`Account "${id}" not found`));
    }
    this.settings = {
      ...this.settings,
      accounts: this.settings.accounts.map(a => {
        if (a.id !== id) return a;
        const merged = { ...a, ...changes };
        if ('card' in changes && !changes.card) {
          delete merged.card;
        }
        return merged;
      }),
    };
    return Promise.resolve();
  }

  archiveAccount(id: string, cancelRecurrences = false, effectiveDate: Date = getToday()): Promise<void> {
    const target = this.settings.accounts.find(a => a.id === id);
    if (!target) {
      return Promise.reject(new RepositoryNotFoundError(`Account "${id}" not found`));
    }
    if (target.kind === 'Cash' || target.id === 'cash-wallet') {
      return Promise.reject(new RepositoryConflictError('Cannot archive system account'));
    }
    this.settings = {
      ...this.settings,
      accounts: this.settings.accounts.map(a => (a.id === id ? { ...a, archived: true } : a)),
    };
    if (cancelRecurrences) {
      const activeIds = new Set(
        this.recurringRules.filter(r => r.accountId === id && r.status === 'active').map(r => r.id),
      );
      this.recurringRules = this.recurringRules.map(r =>
        activeIds.has(r.id) ? { ...r, status: 'canceled', canceledAt: effectiveDate } : r,
      );
      this.transactions = this.transactions.filter(
        t => !(t.recurring && activeIds.has(t.recurring.ruleId) && t.date.getTime() >= effectiveDate.getTime()),
      );
    }
    return Promise.resolve();
  }

  restoreAccount(id: string): Promise<void> {
    this.settings = {
      ...this.settings,
      accounts: this.settings.accounts.map(a => (a.id === id ? { ...a, archived: false } : a)),
    };
    return Promise.resolve();
  }

  deleteAccount(id: string): Promise<void> {
    const target = this.settings.accounts.find(a => a.id === id);
    if (!target) {
      return Promise.reject(new RepositoryNotFoundError(`Account "${id}" not found`));
    }
    if (target.kind === 'Cash' || target.id === 'cash-wallet') {
      return Promise.reject(new RepositoryConflictError('Cannot delete system account'));
    }
    const transferIds = new Set(
      this.transactions.filter(t => t.accountId === id && t.transferId).map(t => t.transferId!),
    );
    this.settings = {
      ...this.settings,
      accounts: this.settings.accounts.filter(a => a.id !== id),
    };
    this.recurringRules = this.recurringRules.filter(r => r.accountId !== id);
    this.transactions = this.transactions.filter(
      t => t.accountId !== id && (!t.transferId || !transferIds.has(t.transferId)),
    );
    return Promise.resolve();
  }

  createTransactionType(type: TransactionTypeConfig): Promise<void> {
    const { system: _ignoredSystem, ...safeType } = type;
    this.settings = {
      ...this.settings,
      transactionTypes: [...this.settings.transactionTypes, safeType],
    };
    return Promise.resolve();
  }

  updateTransactionType(id: string, changes: Partial<Omit<TransactionTypeConfig, 'id'>>): Promise<void> {
    const target = this.settings.transactionTypes.find(t => t.id === id);
    if (!target) {
      return Promise.reject(new RepositoryNotFoundError(`Transaction type "${id}" not found`));
    }
    this.settings = {
      ...this.settings,
      transactionTypes: this.settings.transactionTypes.map(t =>
        t.id === id
          ? {
              ...t,
              name: changes.name ?? t.name,
              color: changes.color ?? t.color,
              icon: changes.icon ?? t.icon,
              direction: t.system ? t.direction : (changes.direction ?? t.direction),
            }
          : t,
      ),
    };
    return Promise.resolve();
  }

  reorderTransactionTypes(_direction: 'income' | 'expense', orderedIds: string[]): Promise<void> {
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
    this.settings = {
      ...this.settings,
      transactionTypes: [...this.settings.transactionTypes].sort(
        (a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999),
      ),
    };
    return Promise.resolve();
  }

  reassignAndDeleteTransactionType(fromTypeId: string, toTypeId?: string): Promise<void> {
    const target = this.settings.transactionTypes.find(t => t.id === fromTypeId);
    if (!target) {
      return Promise.reject(new RepositoryNotFoundError(`Transaction type "${fromTypeId}" not found`));
    }
    if (target.system === 'transfer' || target.id === TRANSFER_TYPE_ID) {
      return Promise.reject(new RepositoryConflictError('Cannot delete system transaction type'));
    }
    if (toTypeId !== undefined) {
      if (toTypeId === fromTypeId) {
        return Promise.reject(new RepositoryValidationError('Replacement transaction type must differ from source'));
      }
      const replacement = this.settings.transactionTypes.find(t => t.id === toTypeId);
      if (!replacement) {
        return Promise.reject(new RepositoryNotFoundError(`Replacement transaction type "${toTypeId}" not found`));
      }
      if (replacement.system === 'transfer' || replacement.id === TRANSFER_TYPE_ID) {
        return Promise.reject(new RepositoryConflictError('Cannot reassign transactions to system transfer type'));
      }
      if (replacement.direction !== target.direction) {
        return Promise.reject(
          new RepositoryValidationError('Replacement transaction type must have the same direction'),
        );
      }
      this.transactions = this.transactions.map(t => (t.typeId === fromTypeId ? { ...t, typeId: toTypeId } : t));
      this.recurringRules = this.recurringRules.map(r => (r.typeId === fromTypeId ? { ...r, typeId: toTypeId } : r));
    } else {
      const inUse =
        this.transactions.some(t => t.typeId === fromTypeId) || this.recurringRules.some(r => r.typeId === fromTypeId);
      if (inUse) {
        return Promise.reject(
          new RepositoryConflictError('Cannot delete an in-use transaction type without reassignment'),
        );
      }
    }
    const nextMappings = { ...this.settings.goals.typeMappings };
    delete nextMappings[fromTypeId];
    this.settings = {
      ...this.settings,
      transactionTypes: this.settings.transactionTypes.filter(t => t.id !== fromTypeId),
      goals: {
        ...this.settings.goals,
        typeMappings: nextMappings,
      },
    };
    return Promise.resolve();
  }

  createPaymentMethod(method: PaymentMethodConfig): Promise<void> {
    this.settings = {
      ...this.settings,
      paymentMethods: [...this.settings.paymentMethods, method],
    };
    return Promise.resolve();
  }

  updatePaymentMethod(id: string, changes: Partial<Omit<PaymentMethodConfig, 'id'>>): Promise<void> {
    const target = this.settings.paymentMethods.find(m => m.id === id);
    if (!target) {
      return Promise.reject(new RepositoryNotFoundError(`Payment method "${id}" not found`));
    }
    this.settings = {
      ...this.settings,
      paymentMethods: this.settings.paymentMethods.map(m =>
        m.id === id
          ? {
              ...m,
              name: changes.name ?? m.name,
              icon: changes.icon ?? m.icon,
            }
          : m,
      ),
    };
    return Promise.resolve();
  }

  reorderPaymentMethods(orderedIds: string[]): Promise<void> {
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
    this.settings = {
      ...this.settings,
      paymentMethods: [...this.settings.paymentMethods].sort(
        (a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999),
      ),
    };
    return Promise.resolve();
  }

  reassignAndDeletePaymentMethod(fromMethodId: string, toMethodId?: string): Promise<void> {
    const target = this.settings.paymentMethods.find(m => m.id === fromMethodId);
    if (!target) {
      return Promise.reject(new RepositoryNotFoundError(`Payment method "${fromMethodId}" not found`));
    }
    if (target.id === 'cash' || target.id === CREDIT_CARD_METHOD_ID) {
      return Promise.reject(new RepositoryConflictError('Cannot delete system payment method'));
    }
    if (toMethodId !== undefined) {
      if (toMethodId === fromMethodId) {
        return Promise.reject(new RepositoryValidationError('Replacement payment method must differ from source'));
      }
      const replacement = this.settings.paymentMethods.find(m => m.id === toMethodId);
      if (!replacement) {
        return Promise.reject(new RepositoryNotFoundError(`Replacement payment method "${toMethodId}" not found`));
      }
      this.transactions = this.transactions.map(t =>
        t.paymentMethodId === fromMethodId ? { ...t, paymentMethodId: toMethodId } : t,
      );
      this.recurringRules = this.recurringRules.map(r =>
        r.paymentMethodId === fromMethodId ? { ...r, paymentMethodId: toMethodId } : r,
      );
    } else {
      const inUse =
        this.transactions.some(t => t.paymentMethodId === fromMethodId) ||
        this.recurringRules.some(r => r.paymentMethodId === fromMethodId);
      if (inUse) {
        return Promise.reject(
          new RepositoryConflictError('Cannot delete an in-use payment method without reassignment'),
        );
      }
    }
    this.settings = {
      ...this.settings,
      accounts: this.settings.accounts.map(a =>
        a.allowedPaymentMethods
          ? { ...a, allowedPaymentMethods: a.allowedPaymentMethods.filter(pmId => pmId !== fromMethodId) }
          : a,
      ),
      paymentMethods: this.settings.paymentMethods.filter(m => m.id !== fromMethodId),
    };
    return Promise.resolve();
  }

  updateReferenceIncome(incomeCents: number): Promise<void> {
    this.settings = {
      ...this.settings,
      goals: {
        ...this.settings.goals,
        referenceMonthlyIncome: incomeCents,
      },
    };
    return Promise.resolve();
  }

  updateGoalsMode(mode: 'percentage' | 'currency'): Promise<void> {
    this.settings = {
      ...this.settings,
      goals: {
        ...this.settings.goals,
        mode,
      },
    };
    return Promise.resolve();
  }

  saveGoalCategories(categories: GoalCategory[], typeMappings: Record<string, string>): Promise<void> {
    const validIds = new Set(categories.map(c => c.id));
    const prunedMappings: Record<string, string> = {};
    for (const [typeId, catId] of Object.entries(typeMappings)) {
      if (validIds.has(catId)) {
        prunedMappings[typeId] = catId;
      }
    }
    this.settings = {
      ...this.settings,
      goals: {
        ...this.settings.goals,
        categories,
        typeMappings: prunedMappings,
      },
    };
    return Promise.resolve();
  }

  updatePreferences(changes: {
    language?: SupportedLocale;
    currency?: SupportedCurrency;
    exchangeRate?: Partial<Settings['exchangeRate']>;
  }): Promise<void> {
    if (changes.exchangeRate) {
      this.settings = {
        ...this.settings,
        exchangeRate: {
          ...this.settings.exchangeRate,
          ...changes.exchangeRate,
        },
      };
    }
    return Promise.resolve();
  }

  resetSettings(seedMode: 'production' | 'development' = this.mode): Promise<WorkspaceSnapshot> {
    if (this.mode === 'production' && seedMode === 'development') {
      return Promise.reject(new Error('Cannot seed development fixtures into a production repository'));
    }
    if (seedMode === 'production') {
      this.settings = structuredClone(PRODUCTION_DEFAULT_SETTINGS);
      this.transactions = [];
      this.recurringRules = [];
    } else {
      this.settings = structuredClone(DEV_DEFAULT_SETTINGS);
      this.transactions = [...SEEDED_TRANSACTIONS];
      this.recurringRules = [...SEEDED_RECURRING_RULES];
    }
    return this.loadWorkspace(90);
  }
}
