import { type ColorToken } from './settings';
import { type IconKey } from './icons';
import { type Transaction } from './transactions';

export type GoalCategory = {
  id: string;
  name: string;
  percentage: number; // e.g. 30 for 30%
  color: ColorToken;
  icon: IconKey;
  description?: string;
};

export type GoalsConfig = {
  referenceMonthlyIncome: number;
  mode: 'percentage' | 'currency';
  categories: GoalCategory[];
  typeMappings: Record<string, string>; // transaction typeId -> goalCategoryId
};

export type CategoryBudgetSummary = {
  category: GoalCategory;
  budgeted: number; // integer cents
  spent: number; // integer cents
  remaining: number; // integer cents
  percentageUsed: number; // spent / budgeted * 100
  txCount: number;
  transactions: Transaction[];
};

export type MonthlyBudgetSummary = {
  monthDate: Date;
  actualIncome: number; // integer cents
  budgetBase: number; // integer cents
  totalBudgeted: number; // integer cents
  totalExpenses: number; // integer cents
  remainingBalance: number; // integer cents
  remainingBudget: number; // integer cents
  usedPercentage: number; // totalExpenses / budgetBase * 100
  categories: CategoryBudgetSummary[];
};

import { convertCents } from './currency';
import { type SupportedCurrency } from '@/i18n/types';
import { logger } from '../lib/logger';

const goalsLogger = logger.child('Goals');

export function calculateMonthlyBudget(
  transactions: Transaction[],
  goalsConfig: GoalsConfig,
  targetDate: Date,
  targetCurrency: SupportedCurrency = 'USD',
  exchangeRate: number | null = null,
): MonthlyBudgetSummary {
  const targetYear = targetDate.getFullYear();
  const targetMonth = targetDate.getMonth();

  // Filter transactions belonging to the target month & year
  const monthTransactions = transactions.filter(t => {
    return t.date.getFullYear() === targetYear && t.date.getMonth() === targetMonth;
  });

  // Calculate actual income in cents (exclude internal transfers)
  let actualIncome = 0;
  for (const t of monthTransactions) {
    if (t.direction === 'income' && !t.transferId) {
      const val = convertCents(t.value, t.currency, targetCurrency, exchangeRate);
      if (val !== null) {
        actualIncome += val;
      }
    }
  }

  // Base for computing category targets (in cents):
  // Use expected reference monthly income if configured; fallback to actual income if 0
  const refIncome = Number.isFinite(goalsConfig.referenceMonthlyIncome) ? goalsConfig.referenceMonthlyIncome : 0;
  const budgetBase = refIncome > 0 ? Math.round(refIncome) : actualIncome;

  // Map transactions to categories
  const categoryTransactionsMap = new Map<string, Transaction[]>();
  for (const cat of goalsConfig.categories) {
    categoryTransactionsMap.set(cat.id, []);
  }

  let totalExpenses = 0;
  const unmappedExpenses: Transaction[] = [];

  for (const t of monthTransactions) {
    if (t.direction === 'expense' && !t.transferId) {
      const val = convertCents(t.value, t.currency, targetCurrency, exchangeRate);
      if (val === null) continue;
      totalExpenses += val;
      // Determine which goal category this transaction belongs to
      const targetCatId = Object.prototype.hasOwnProperty.call(goalsConfig.typeMappings, t.typeId)
        ? goalsConfig.typeMappings[t.typeId]
        : t.typeId;
      const list = categoryTransactionsMap.get(targetCatId);
      if (list) {
        list.push(t);
      } else {
        unmappedExpenses.push(t);
      }
    }
  }

  // If there are unmapped expenses and categories exist, place them into the first category or distribute
  if (unmappedExpenses.length > 0) {
    goalsLogger.warn('Transactions not mapped to any goal category:', {
      unmappedCount: unmappedExpenses.length,
      types: Array.from(new Set(unmappedExpenses.map(t => t.typeId))),
    });
    if (goalsConfig.categories.length > 0) {
      const firstCatList = categoryTransactionsMap.get(goalsConfig.categories[0].id);
      if (firstCatList) {
        firstCatList.push(...unmappedExpenses);
      }
    }
  }

  // Allocate category budgets in integer cents; use largest-remainder allocation when percentages total 100%
  const safeBudgetBase = Number.isFinite(budgetBase) && budgetBase > 0 ? Math.round(budgetBase) : 0;
  const totalPct = goalsConfig.categories.reduce((sum, c) => sum + c.percentage, 0);
  const rawBudgets = goalsConfig.categories.map(cat => (safeBudgetBase * cat.percentage) / 100);
  const allocatedBudgets = rawBudgets.map(val => Math.floor(val));
  if (Math.abs(totalPct - 100) < 1e-6 && goalsConfig.categories.length > 0) {
    const remainder = safeBudgetBase - allocatedBudgets.reduce((sum, b) => sum + b, 0);
    if (remainder > 0) {
      const byFraction = rawBudgets
        .map((val, idx) => ({ idx, frac: val - Math.floor(val) }))
        .sort((a, b) => b.frac - a.frac || a.idx - b.idx);
      const len = byFraction.length;
      const baseAdd = Math.floor(remainder / len);
      const extra = remainder % len;
      if (baseAdd > 0) {
        for (let i = 0; i < len; i++) {
          allocatedBudgets[byFraction[i].idx] += baseAdd;
        }
      }
      for (let i = 0; i < extra; i++) {
        allocatedBudgets[byFraction[i].idx] += 1;
      }
    }
  } else {
    for (let i = 0; i < rawBudgets.length; i++) {
      allocatedBudgets[i] = Math.round(rawBudgets[i]);
    }
  }

  const categorySummaries: CategoryBudgetSummary[] = goalsConfig.categories.map((cat, idx) => {
    const txs = categoryTransactionsMap.get(cat.id) || [];
    const spent = txs.reduce((sum, tx) => {
      const val = convertCents(tx.value, tx.currency, targetCurrency, exchangeRate);
      return val !== null ? sum + val : sum;
    }, 0);
    const budgeted = allocatedBudgets[idx] ?? 0;
    const remaining = budgeted - spent;
    const percentageUsed = budgeted > 0 ? (spent / budgeted) * 100 : 0;

    return {
      category: cat,
      budgeted,
      spent,
      remaining,
      percentageUsed,
      txCount: txs.length,
      transactions: txs,
    };
  });

  const totalBudgeted = categorySummaries.reduce((sum, c) => sum + c.budgeted, 0);
  const remainingBudget = budgetBase - totalExpenses;
  const remainingBalance = actualIncome - totalExpenses;
  const usedPercentage = budgetBase > 0 ? (totalExpenses / budgetBase) * 100 : 0;

  const summary = {
    monthDate: new Date(targetYear, targetMonth, 1),
    actualIncome,
    budgetBase,
    totalBudgeted,
    totalExpenses,
    remainingBalance,
    remainingBudget,
    usedPercentage,
    categories: categorySummaries,
  };

  goalsLogger.debug('calculateMonthlyBudget computed', {
    targetYear,
    targetMonth: targetMonth + 1,
    actualIncome,
    totalExpenses,
    budgetBase,
    categoriesCount: categorySummaries.length,
  });

  return summary;
}

export function formatPercent(value: number, decimals = 2): string {
  return `${value.toFixed(decimals)}%`;
}
