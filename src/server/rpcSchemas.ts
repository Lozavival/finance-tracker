import { z } from 'zod';
import { SEARCH_MIN_LENGTH } from '../app/data/search';
import { MAX_INSTALLMENTS } from '../app/data/installments';
import {
  MAX_RECURRENCE_INTERVAL,
  MAX_RECURRING_COUNT,
  RECURRENCE_FREQUENCIES,
  RECURRING_SCOPES,
} from '../app/data/recurring';

const MAX_WINDOW_DAYS = 36500;

export const workspaceQuerySchema = z.object({
  windowDays: z
    .string()
    .optional()
    .transform((val, ctx) => {
      if (val === undefined) return 90;
      const trimmed = val.trim();
      if (trimmed === '' || !/^\d+$/.test(trimmed)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'windowDays must be a non-negative integer',
        });
        return z.NEVER;
      }
      const parsed = Number(trimmed);
      if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_WINDOW_DAYS) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `windowDays must be between 0 and ${MAX_WINDOW_DAYS}`,
        });
        return z.NEVER;
      }
      return parsed;
    }),
});

export const transactionSearchQuerySchema = z.object({
  q: z.string().trim().min(SEARCH_MIN_LENGTH).max(100),
  limit: z.coerce.number().int().min(1).max(2000).default(500),
});

export const localDateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be formatted as YYYY-MM-DD')
  .refine(val => {
    const [y, m, d] = val.split('-').map(Number);
    const date = new Date(y, m - 1, d, 0, 0, 0, 0);
    return (
      !Number.isNaN(date.getTime()) && date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
    );
  }, 'Date is not a valid calendar date');

export const directionSchema = z.enum(['income', 'expense']);
export const supportedCurrencySchema = z.enum(['USD', 'BRL']);
export const supportedLocaleSchema = z.enum(['en-US', 'pt-BR']);
export const recurringScopeSchema = z.enum(RECURRING_SCOPES);
export const recurrenceFrequencySchema = z.enum(RECURRENCE_FREQUENCIES);
export const recurrenceIntervalSchema = z.number().int().min(1).max(MAX_RECURRENCE_INTERVAL);

export const recurrenceLimitSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('infinite') }),
  z.object({ kind: z.literal('count'), count: z.number().int().min(1).max(MAX_RECURRING_COUNT) }),
  z.object({ kind: z.literal('until'), until: localDateStringSchema }),
]);

export const serializedTransactionSchema = z.object({
  id: z.string().min(1).max(200),
  date: localDateStringSchema,
  direction: directionSchema,
  value: z.number().int().positive(),
  currency: supportedCurrencySchema,
  description: z.string().max(500),
  accountId: z.string().min(1).max(200),
  paymentMethodId: z.string().min(1).max(200).optional(),
  typeId: z.string().min(1).max(200),
  transferId: z.string().max(200).optional(),
  installment: z
    .object({
      groupId: z.string().min(1).max(200),
      number: z.number().int().positive(),
      total: z.number().int().min(1).max(MAX_INSTALLMENTS),
    })
    .optional(),
  recurring: z
    .object({
      ruleId: z.string().min(1).max(200),
      iteration: z.number().int().positive(),
      frequency: recurrenceFrequencySchema.optional(),
      interval: recurrenceIntervalSchema.optional(),
      until: localDateStringSchema.optional(),
      total: z.number().int().min(1).max(MAX_RECURRING_COUNT).optional(),
    })
    .optional(),
});

export const serializedTransactionDraftSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('single'),
    transaction: serializedTransactionSchema.omit({ id: true }),
  }),
  z.object({
    kind: z.literal('transfer'),
    date: localDateStringSchema,
    value: z.number().int().positive(),
    toValue: z.number().int().positive().optional(),
    fromAccountId: z.string().min(1).max(200),
    toAccountId: z.string().min(1).max(200),
    description: z.string().max(500).optional(),
    fromCurrency: supportedCurrencySchema.optional(),
    toCurrency: supportedCurrencySchema.optional(),
  }),
  z.object({
    kind: z.literal('installments'),
    transaction: serializedTransactionSchema.omit({
      id: true,
      date: true,
      value: true,
      installment: true,
    }),
    count: z.number().int().min(1).max(MAX_INSTALLMENTS),
    totalValue: z.number().int().positive(),
    firstDate: localDateStringSchema,
  }),
  z
    .object({
      kind: z.literal('recurring'),
      transaction: serializedTransactionSchema.omit({
        id: true,
        date: true,
        value: true,
        recurring: true,
        installment: true,
      }),
      value: z.number().int().positive(),
      frequency: recurrenceFrequencySchema,
      interval: recurrenceIntervalSchema.default(1),
      startDate: localDateStringSchema,
      limit: recurrenceLimitSchema,
    })
    .refine(val => val.limit.kind !== 'until' || val.limit.until >= val.startDate, {
      message: 'limit.until must be on or after startDate',
      path: ['limit', 'until'],
    }),
]);

export const serializedEditingTargetSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('single'),
      transaction: serializedTransactionSchema,
    }),
    z.object({
      kind: z.literal('transfer'),
      outgoing: serializedTransactionSchema,
      incoming: serializedTransactionSchema,
    }),
    z.object({
      kind: z.literal('installments'),
      series: z.array(serializedTransactionSchema).min(1).max(MAX_INSTALLMENTS),
    }),
    z.object({
      kind: z.literal('recurring'),
      ruleId: z.string().min(1).max(200),
      series: z.array(serializedTransactionSchema).max(MAX_RECURRING_COUNT),
      anchorTransaction: serializedTransactionSchema.optional(),
      generatedIds: z
        .object({
          ruleId: z.string().min(1).max(200).optional(),
          txIds: z.array(z.string().min(1).max(200)).max(MAX_RECURRING_COUNT).optional(),
        })
        .optional(),
    }),
  ])
  .nullable()
  .optional();

const accountCardSchema = z.object({
  name: z.string().min(1).max(200),
  closingDay: z.number().int().min(1).max(31),
  dueDay: z.number().int().min(1).max(31),
  limit: z.number().int().nonnegative(),
});

const uniqueCurrenciesSchema = z
  .array(supportedCurrencySchema)
  .min(1)
  .max(10)
  .transform(arr => Array.from(new Set(arr)));

const uniquePaymentMethodsSchema = z
  .array(z.string().min(1).max(200))
  .max(100)
  .transform(arr => Array.from(new Set(arr)));

export const serializedAccountConfigSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  kind: z.enum(['Checking', 'Savings', 'Cash']),
  currencies: uniqueCurrenciesSchema,
  openingBalances: z.record(supportedCurrencySchema, z.number().int().optional()).optional(),
  openingDate: localDateStringSchema,
  initials: z.string().min(1).max(16),
  color: z.string().min(1).max(64),
  card: accountCardSchema.optional(),
  allowedPaymentMethods: uniquePaymentMethodsSchema.optional(),
  archived: z.boolean().optional(),
});

export const serializedAccountChangesSchema = serializedAccountConfigSchema
  .omit({ id: true })
  .extend({
    card: accountCardSchema.nullable().optional(),
  })
  .partial();

export const transactionTypeConfigSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  direction: directionSchema,
  color: z.string().min(1).max(64),
  icon: z.string().min(1).max(64),
  system: z.literal('transfer').optional(),
});

export const paymentMethodConfigSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  icon: z.string().min(1).max(64),
  behavior: z.enum(['standard', 'credit-card']),
});

export const goalCategorySchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(200),
  percentage: z.number().finite().min(0).max(100),
  color: z.string().min(1).max(64),
  icon: z.string().min(1).max(64),
  description: z.string().max(500).optional(),
});

export const rpcRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('saveTransactionDraft'),
    payload: z.object({
      draft: serializedTransactionDraftSchema,
      editingTarget: serializedEditingTargetSchema,
      scope: recurringScopeSchema.optional(),
    }),
  }),
  z.object({
    action: z.literal('deleteTransactionTarget'),
    payload: z.object({
      target: serializedTransactionSchema,
      scope: recurringScopeSchema.optional(),
    }),
  }),
  z.object({
    action: z.literal('cancelRecurringRule'),
    payload: z.object({
      ruleId: z.string().min(1).max(200),
      effectiveDate: localDateStringSchema,
    }),
  }),
  z.object({
    action: z.literal('deleteRecurringRule'),
    payload: z.object({
      ruleId: z.string().min(1).max(200),
    }),
  }),
  z.object({
    action: z.literal('createAccount'),
    payload: z.object({
      account: serializedAccountConfigSchema,
    }),
  }),
  z.object({
    action: z.literal('updateAccount'),
    payload: z.object({
      id: z.string().min(1).max(200),
      changes: serializedAccountChangesSchema,
    }),
  }),
  z.object({
    action: z.literal('archiveAccount'),
    payload: z.object({
      id: z.string().min(1).max(200),
      cancelRecurrences: z.boolean().optional(),
      effectiveDate: localDateStringSchema.optional(),
    }),
  }),
  z.object({
    action: z.literal('restoreAccount'),
    payload: z.object({
      id: z.string().min(1).max(200),
    }),
  }),
  z.object({
    action: z.literal('deleteAccount'),
    payload: z.object({
      id: z.string().min(1).max(200),
    }),
  }),
  z.object({
    action: z.literal('createTransactionType'),
    payload: z.object({
      type: transactionTypeConfigSchema,
    }),
  }),
  z.object({
    action: z.literal('updateTransactionType'),
    payload: z.object({
      id: z.string().min(1).max(200),
      changes: transactionTypeConfigSchema.omit({ id: true }).partial(),
    }),
  }),
  z.object({
    action: z.literal('reorderTransactionTypes'),
    payload: z.object({
      direction: directionSchema,
      orderedIds: z.array(z.string().min(1).max(200)).max(200),
    }),
  }),
  z.object({
    action: z.literal('reassignAndDeleteTransactionType'),
    payload: z.object({
      fromTypeId: z.string().min(1).max(200),
      toTypeId: z.string().min(1).max(200).optional(),
    }),
  }),
  z.object({
    action: z.literal('createPaymentMethod'),
    payload: z.object({
      method: paymentMethodConfigSchema,
    }),
  }),
  z.object({
    action: z.literal('updatePaymentMethod'),
    payload: z.object({
      id: z.string().min(1).max(200),
      changes: paymentMethodConfigSchema.omit({ id: true }).partial(),
    }),
  }),
  z.object({
    action: z.literal('reorderPaymentMethods'),
    payload: z.object({
      orderedIds: z.array(z.string().min(1).max(200)).max(200),
    }),
  }),
  z.object({
    action: z.literal('reassignAndDeletePaymentMethod'),
    payload: z.object({
      fromMethodId: z.string().min(1).max(200),
      toMethodId: z.string().min(1).max(200).optional(),
    }),
  }),
  z.object({
    action: z.literal('updateReferenceIncome'),
    payload: z.object({
      incomeCents: z.number().int().nonnegative(),
    }),
  }),
  z.object({
    action: z.literal('updateGoalsMode'),
    payload: z.object({
      mode: z.enum(['percentage', 'currency']),
    }),
  }),
  z.object({
    action: z.literal('saveGoalCategories'),
    payload: z.object({
      categories: z.array(goalCategorySchema).max(50),
      typeMappings: z.record(z.string().max(200), z.string().max(200)),
    }),
  }),
  z.object({
    action: z.literal('updatePreferences'),
    payload: z.object({
      changes: z.object({
        language: supportedLocaleSchema.optional(),
        currency: supportedCurrencySchema.optional(),
        exchangeRate: z
          .object({
            rate: z.number().finite().positive().nullable().optional(),
            lastUpdated: z.string().max(100).nullable().optional(),
            source: z.enum(['api', 'manual', 'none']).optional(),
            isLoading: z.boolean().optional(),
            error: z.string().max(500).nullable().optional(),
          })
          .optional(),
      }),
    }),
  }),
  z.object({
    action: z.literal('resetSettings'),
    payload: z
      .object({
        seedMode: z.enum(['production', 'development']).optional(),
      })
      .optional()
      .default({}),
  }),
]);

export type RpcRequest = z.infer<typeof rpcRequestSchema>;

export const clientLogEntrySchema = z.object({
  timestamp: z.string().max(64).optional(),
  level: z.enum(['trace', 'debug', 'info', 'warn', 'error']),
  namespace: z.string().max(120).default('Client'),
  message: z.string().max(4000),
  data: z.unknown().optional(),
  error: z
    .object({
      name: z.string().max(200),
      message: z.string().max(2000),
      stack: z.string().max(10000).optional(),
    })
    .optional(),
});

export const clientLogBatchSchema = z.object({
  entries: z.array(clientLogEntrySchema).min(1).max(100),
});

export type ClientLogEntry = z.infer<typeof clientLogEntrySchema>;
export type ClientLogBatch = z.infer<typeof clientLogBatchSchema>;
