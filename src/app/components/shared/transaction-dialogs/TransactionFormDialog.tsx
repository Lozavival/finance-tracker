import { useEffect, useState, useMemo, useRef, type FormEvent } from 'react';
import { Check, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/primitives/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/primitives/alert-dialog';
import { Input } from '@/components/primitives/input';
import { Label } from '@/components/primitives/label';
import { RadioGroup, RadioGroupItem } from '@/components/primitives/radio-group';
import { DirectionToggle, DialogMode } from './DirectionToggle';
import { OptionSelect } from '@/components/shared/OptionSelect';
import { DateField, type DateFieldValidationState } from '@/components/shared/DateField';
import { InstallmentsField } from './InstallmentsField';
import { RecurringField } from './RecurringField';
import { MAX_INSTALLMENTS } from '@/data/installments';
import {
  DEFAULT_RECURRENCE_INTERVAL,
  MAX_RECURRENCE_INTERVAL,
  MAX_RECURRING_COUNT,
  advanceRecurringDate,
  isRecurringRuleEnded,
  type RecurrenceFrequency,
  type RecurrenceLimit,
  type RecurringScope,
} from '@/data/recurring';
import { type TransactionDraft, type EditingTarget } from '@/data/transactions';
import { useSettings } from '@/state/SettingsContext';
import { cn } from '@/lib/utils';
import { logger } from '@/lib/logger';

const formLogger = logger.child('TransactionForm');
import { CategoryChip } from '@/components/shared/CategoryChip';
import { InlineAlert } from '@/components/shared/InlineAlert';
import { getIcon } from '@/data/icons';
import { TRANSFER_TYPE_ID, getAccountCurrencies } from '@/data/settings';
import { formatFull, getToday, toLocalDateString } from '@/data/dates';
import { normalizeCalendarDate } from '@/data/dateInput';
import { convertAmount, centsToDollars, dollarsToCents, parseDecimalInput } from '@/data/currency';
import { type SupportedCurrency } from '@/i18n/types';
import { useI18n } from '@/i18n';

export type { EditingTarget };

export type TransactionFormDialogProps = {
  open: boolean;
  editing: EditingTarget | null;
  defaultDate: Date;
  defaultAccount?: string;
  initialRecurring?: boolean;
  stacked?: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (draft: TransactionDraft, scope?: RecurringScope) => void;
};

const NO_PAYMENT_METHOD = '__none__';

type FormErrors = Partial<
  Record<
    | 'description'
    | 'value'
    | 'toValue'
    | 'date'
    | 'banks'
    | 'account'
    | 'type'
    | 'installments'
    | 'recurringCount'
    | 'recurringInterval'
    | 'recurringUntil',
    string
  >
>;

export function TransactionFormDialog({
  open,
  editing,
  defaultDate,
  defaultAccount,
  initialRecurring,
  stacked = false,
  onOpenChange,
  onSave,
}: TransactionFormDialogProps) {
  const { settings, typesByDirection, findAccount, isCreditCard, getAllowedPaymentMethodIds } = useSettings();
  const { t, locale } = useI18n();

  const [mode, setMode] = useState<DialogMode>('expense');
  const [description, setDescription] = useState('');
  const [value, setValue] = useState('');
  const [currency, setCurrency] = useState<SupportedCurrency>('USD');
  const [date, setDate] = useState<Date | undefined>(defaultDate);
  const [typeId, setTypeId] = useState<string>('');
  const [accountId, setAccountId] = useState<string>('');
  const [paymentMethodId, setPaymentMethodId] = useState<string>(NO_PAYMENT_METHOD);
  const [installments, setInstallments] = useState<number | ''>(1);

  // Recurrence
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurringFrequency, setRecurringFrequency] = useState<RecurrenceFrequency>('monthly');
  const [recurringInterval, setRecurringInterval] = useState<number | ''>(DEFAULT_RECURRENCE_INTERVAL);
  const [recurringLimitKind, setRecurringLimitKind] = useState<RecurrenceLimit['kind']>('infinite');
  const [recurringCount, setRecurringCount] = useState<number | ''>(3);
  const [recurringUntil, setRecurringUntil] = useState<Date | undefined>(undefined);

  // Convert confirmation when disabling recurrence on editing
  const [showConvertConfirm, setShowConvertConfirm] = useState(false);
  // Scope confirmation when editing an existing recurring series
  const [showScopeConfirm, setShowScopeConfirm] = useState(false);
  const [editScope, setEditScope] = useState<RecurringScope>('only-this');
  const [pendingDraft, setPendingDraft] = useState<TransactionDraft | null>(null);

  // Transfer specific
  const [fromAccountId, setFromAccountId] = useState<string>('');
  const [fromCurrency, setFromCurrency] = useState<SupportedCurrency>('USD');
  const [toAccountId, setToAccountId] = useState<string>('');
  const [toCurrency, setToCurrency] = useState<SupportedCurrency>('USD');
  const [toValue, setToValue] = useState<string>('');

  const [errors, setErrors] = useState<FormErrors>({});
  const [dateInputState, setDateInputState] = useState<DateFieldValidationState>({
    isValid: Boolean(defaultDate),
    status: defaultDate ? 'valid' : 'empty',
    error: null,
  });
  const [untilDateInputState, setUntilDateInputState] = useState<DateFieldValidationState>({
    isValid: false,
    status: 'empty',
    error: null,
  });

  const selectedAccount = useMemo(() => findAccount(accountId), [findAccount, accountId]);

  const fromAccount = useMemo(() => findAccount(fromAccountId), [findAccount, fromAccountId]);
  const toAccount = useMemo(() => findAccount(toAccountId), [findAccount, toAccountId]);

  const accountCurrencies = useMemo<SupportedCurrency[]>(() => {
    return selectedAccount ? getAccountCurrencies(selectedAccount) : (['USD'] as SupportedCurrency[]);
  }, [selectedAccount]);

  const fromAccountCurrencies = useMemo<SupportedCurrency[]>(() => {
    return fromAccount ? getAccountCurrencies(fromAccount) : (['USD'] as SupportedCurrency[]);
  }, [fromAccount]);

  const toAccountCurrencies = useMemo<SupportedCurrency[]>(() => {
    return toAccount ? getAccountCurrencies(toAccount) : (['USD'] as SupportedCurrency[]);
  }, [toAccount]);

  useEffect(() => {
    if (!accountCurrencies.includes(currency)) {
      setCurrency(accountCurrencies[0] || 'USD');
    }
  }, [accountCurrencies, currency]);

  useEffect(() => {
    if (!fromAccountCurrencies.includes(fromCurrency)) {
      setFromCurrency(fromAccountCurrencies[0] || 'USD');
    }
  }, [fromAccountCurrencies, fromCurrency]);

  useEffect(() => {
    if (!toAccountCurrencies.includes(toCurrency)) {
      setToCurrency(toAccountCurrencies[0] || 'USD');
    }
  }, [toAccountCurrencies, toCurrency]);

  const isCrossTransfer = mode === 'transfer' && fromCurrency !== toCurrency;

  const effectiveRateDisplay = useMemo(() => {
    if (!isCrossTransfer) return null;
    const numSent = parseDecimalInput(value);
    const numReceived = parseDecimalInput(toValue);
    if (!Number.isFinite(numSent) || !Number.isFinite(numReceived) || numSent <= 0 || numReceived <= 0) return null;

    if (fromCurrency === 'BRL' && toCurrency === 'USD') {
      return (numSent / numReceived).toFixed(2);
    }
    if (fromCurrency === 'USD' && toCurrency === 'BRL') {
      return (numReceived / numSent).toFixed(2);
    }
    return (numSent / numReceived).toFixed(2);
  }, [isCrossTransfer, value, toValue, fromCurrency, toCurrency]);

  function handleApplyLiveRate() {
    if (!settings.exchangeRate.rate) return;
    const numSent = parseDecimalInput(value);
    if (!Number.isFinite(numSent) || numSent <= 0) return;
    const converted = convertAmount(numSent, fromCurrency, toCurrency, settings.exchangeRate.rate);
    if (converted !== null) {
      setToValue(converted.toFixed(2));
    }
  }

  // Filter payment methods: only allow methods configured for this account
  const availablePaymentMethods = useMemo(() => {
    if (!selectedAccount) return settings.paymentMethods;
    const allowedIds = getAllowedPaymentMethodIds(selectedAccount);
    return settings.paymentMethods.filter(m => allowedIds.includes(m.id));
  }, [selectedAccount, settings.paymentMethods, getAllowedPaymentMethodIds]);

  const canUseInstallments = mode === 'expense' && isCreditCard(paymentMethodId);
  const isInstallmentsValid =
    typeof installments === 'number' &&
    Number.isInteger(installments) &&
    installments >= 1 &&
    installments <= MAX_INSTALLMENTS;
  const effectiveInstallments = canUseInstallments && !isRecurring && isInstallmentsValid ? installments : 1;

  const prevOpenRef = useRef(false);
  const prevEditingRef = useRef<EditingTarget | null>(null);

  useEffect(() => {
    if (!open) {
      prevOpenRef.current = false;
      return;
    }

    const isOpening = !prevOpenRef.current;
    const isTargetChange = editing !== prevEditingRef.current;
    prevOpenRef.current = true;
    prevEditingRef.current = editing;

    if (!isOpening && !isTargetChange) {
      return;
    }

    setErrors({});
    setShowConvertConfirm(false);
    setShowScopeConfirm(false);
    setEditScope('only-this');
    setPendingDraft(null);
    const activeAccounts = settings.accounts.filter(a => !a.archived);
    const firstAcc = activeAccounts[0]?.id || settings.accounts[0]?.id || '';
    const secondAcc = activeAccounts[1]?.id || activeAccounts[0]?.id || firstAcc;
    const initialAcc = defaultAccount || firstAcc;

    if (!editing) {
      setMode('expense');
      setDescription('');
      setValue('');
      setToValue('');
      setDate(defaultDate);
      setTypeId(typesByDirection.expense.find(t => !t.system)?.id || '');
      setAccountId(initialAcc);
      const acc = findAccount(initialAcc);
      const accCurrs = getAccountCurrencies(acc);
      setCurrency(accCurrs[0] || 'USD');
      const allowedIds = getAllowedPaymentMethodIds(acc);
      const allowedMethods = settings.paymentMethods.filter(m => allowedIds.includes(m.id));
      setPaymentMethodId(allowedMethods[0]?.id || NO_PAYMENT_METHOD);
      setInstallments(1);
      setIsRecurring(Boolean(initialRecurring));
      setRecurringFrequency('monthly');
      setRecurringInterval(DEFAULT_RECURRENCE_INTERVAL);
      setRecurringLimitKind('infinite');
      setRecurringCount(3);
      setRecurringUntil(undefined);
      setUntilDateInputState({ isValid: false, status: 'empty', error: null });
      setFromAccountId(firstAcc);
      setFromCurrency(getAccountCurrencies(findAccount(firstAcc))[0] || 'USD');
      setToAccountId(secondAcc);
      setToCurrency(getAccountCurrencies(findAccount(secondAcc))[0] || 'USD');
      return;
    }

    const resolveDefaultMethodForAccount = (targetAccId: string): string => {
      const targetAcc = findAccount(targetAccId);
      const allowed = getAllowedPaymentMethodIds(targetAcc);
      return settings.paymentMethods.find(m => allowed.includes(m.id))?.id || NO_PAYMENT_METHOD;
    };

    if (editing.kind === 'transfer') {
      setMode('transfer');
      setValue(String(centsToDollars(editing.outgoing.value)));
      setToValue(String(centsToDollars(editing.incoming.value)));
      setDate(editing.outgoing.date);
      setFromAccountId(editing.outgoing.accountId);
      setFromCurrency(editing.outgoing.currency);
      setToAccountId(editing.incoming.accountId);
      setToCurrency(editing.incoming.currency);
      setDescription('');
      setTypeId(TRANSFER_TYPE_ID);
      setAccountId(editing.outgoing.accountId);
      setCurrency(editing.outgoing.currency);
      setPaymentMethodId(NO_PAYMENT_METHOD);
      setInstallments(1);
      setIsRecurring(false);
      setRecurringFrequency('monthly');
      setRecurringInterval(DEFAULT_RECURRENCE_INTERVAL);
      setRecurringLimitKind('infinite');
      setRecurringCount(3);
      setRecurringUntil(undefined);
      setUntilDateInputState({ isValid: false, status: 'empty', error: null });
    } else if (editing.kind === 'installments') {
      const first = editing.series[0];
      if (!first) return;
      setMode('expense');
      setDescription(first.description);
      const totalCents = editing.series.reduce((sum, tx) => sum + tx.value, 0);
      setValue(centsToDollars(totalCents).toFixed(2));
      setToValue('');
      setDate(first.date);
      setTypeId(first.typeId);
      setAccountId(first.accountId);
      setCurrency(first.currency);
      setPaymentMethodId(first.paymentMethodId ?? NO_PAYMENT_METHOD);
      setInstallments(editing.series.length);
      setIsRecurring(false);
      setRecurringFrequency('monthly');
      setRecurringInterval(DEFAULT_RECURRENCE_INTERVAL);
      setRecurringLimitKind('infinite');
      setRecurringCount(3);
      setRecurringUntil(undefined);
      setUntilDateInputState({ isValid: false, status: 'empty', error: null });
      setFromAccountId(firstAcc);
      setFromCurrency(getAccountCurrencies(findAccount(firstAcc))[0] || 'USD');
      setToAccountId(secondAcc);
      setToCurrency(getAccountCurrencies(findAccount(secondAcc))[0] || 'USD');
    } else if (editing.kind === 'recurring') {
      const anchor = editing.anchorTransaction ?? editing.series[0];
      if (!anchor) return;
      const recurringMeta = anchor.recurring ?? editing.series[0]?.recurring;
      setMode(anchor.direction);
      setDescription(anchor.description);
      setValue(String(centsToDollars(anchor.value)));
      setToValue('');
      setDate(anchor.date);
      setTypeId(anchor.typeId);
      setAccountId(anchor.accountId);
      setCurrency(anchor.currency);
      setPaymentMethodId(
        anchor.direction === 'expense'
          ? (anchor.paymentMethodId ?? NO_PAYMENT_METHOD)
          : resolveDefaultMethodForAccount(anchor.accountId),
      );
      setInstallments(1);
      setIsRecurring(true);
      setRecurringFrequency(recurringMeta?.frequency ?? 'monthly');
      setRecurringInterval(recurringMeta?.interval ?? DEFAULT_RECURRENCE_INTERVAL);
      if (recurringMeta?.total) {
        setRecurringLimitKind('count');
        setRecurringCount(recurringMeta.total);
        setRecurringUntil(undefined);
        setUntilDateInputState({ isValid: false, status: 'empty', error: null });
      } else if (recurringMeta?.until) {
        setRecurringLimitKind('until');
        setRecurringUntil(recurringMeta.until);
        setRecurringCount(3);
        setUntilDateInputState({ isValid: true, status: 'valid', error: null });
      } else {
        setRecurringLimitKind('infinite');
        setRecurringCount(3);
        setRecurringUntil(undefined);
        setUntilDateInputState({ isValid: false, status: 'empty', error: null });
      }
      setFromAccountId(firstAcc);
      setFromCurrency(getAccountCurrencies(findAccount(firstAcc))[0] || 'USD');
      setToAccountId(secondAcc);
      setToCurrency(getAccountCurrencies(findAccount(secondAcc))[0] || 'USD');
    } else {
      const tx = editing.transaction;
      setMode(tx.direction);
      setDescription(tx.description);
      setValue(String(centsToDollars(tx.value)));
      setToValue('');
      setDate(tx.date);
      setTypeId(tx.typeId);
      setAccountId(tx.accountId);
      setCurrency(tx.currency);
      setPaymentMethodId(
        tx.direction === 'expense'
          ? (tx.paymentMethodId ?? NO_PAYMENT_METHOD)
          : resolveDefaultMethodForAccount(tx.accountId),
      );
      setInstallments(1);
      setIsRecurring(Boolean(tx.recurring));
      setRecurringFrequency(tx.recurring?.frequency ?? 'monthly');
      setRecurringInterval(tx.recurring?.interval ?? DEFAULT_RECURRENCE_INTERVAL);
      if (tx.recurring?.total) {
        setRecurringLimitKind('count');
        setRecurringCount(tx.recurring.total);
        setRecurringUntil(undefined);
        setUntilDateInputState({ isValid: false, status: 'empty', error: null });
      } else if (tx.recurring?.until) {
        setRecurringLimitKind('until');
        setRecurringUntil(tx.recurring.until);
        setRecurringCount(3);
        setUntilDateInputState({ isValid: true, status: 'valid', error: null });
      } else {
        setRecurringLimitKind('infinite');
        setRecurringCount(3);
        setRecurringUntil(undefined);
        setUntilDateInputState({ isValid: false, status: 'empty', error: null });
      }
      setFromAccountId(firstAcc);
      setFromCurrency(getAccountCurrencies(findAccount(firstAcc))[0] || 'USD');
      setToAccountId(secondAcc);
      setToCurrency(getAccountCurrencies(findAccount(secondAcc))[0] || 'USD');
    }
  }, [
    open,
    editing,
    defaultDate,
    defaultAccount,
    initialRecurring,
    settings,
    typesByDirection,
    findAccount,
    getAllowedPaymentMethodIds,
  ]);

  // Adjust paymentMethodId if selected account changes and current method is not allowed
  useEffect(() => {
    if (
      paymentMethodId &&
      paymentMethodId !== NO_PAYMENT_METHOD &&
      !availablePaymentMethods.some(m => m.id === paymentMethodId)
    ) {
      const fallback = availablePaymentMethods[0]?.id || NO_PAYMENT_METHOD;
      setPaymentMethodId(fallback);
    }
  }, [paymentMethodId, availablePaymentMethods]);

  function handleModeChange(nextMode: DialogMode) {
    setMode(nextMode);
    if (nextMode === 'income') {
      const isCurrentIncome = typesByDirection.income.some(t => t.id === typeId);
      if (!isCurrentIncome) {
        setTypeId(typesByDirection.income[0]?.id || '');
      }
    } else if (nextMode === 'expense') {
      const isCurrentExpense = typesByDirection.expense.some(t => t.id === typeId && !t.system);
      if (!isCurrentExpense) {
        setTypeId(typesByDirection.expense.find(t => !t.system)?.id || typesByDirection.expense[0]?.id || '');
      }
    }
  }

  const isUncheckingRecurrence = editing?.kind === 'recurring' && !isRecurring;
  const isEditingRule = editing?.kind === 'recurring' && Boolean(editing.isRuleEdit);
  const isEditingEndedRule = useMemo(() => {
    if (editing?.kind !== 'recurring' || !editing.isRuleEdit) return false;
    const anchor = editing.anchorTransaction;
    const info = anchor?.recurring;
    if (!anchor || !info) return false;
    const limit: RecurrenceLimit =
      info.total !== undefined
        ? { kind: 'count', count: info.total }
        : info.until
          ? { kind: 'until', until: info.until }
          : { kind: 'infinite' };
    return isRecurringRuleEnded({
      id: editing.ruleId,
      description: anchor.description,
      value: anchor.value,
      currency: anchor.currency,
      direction: anchor.direction,
      typeId: anchor.typeId,
      accountId: anchor.accountId,
      paymentMethodId: anchor.paymentMethodId,
      startDate: anchor.date,
      frequency: info.frequency,
      interval: info.interval ?? 1,
      limit,
      status: 'active',
      createdAt: anchor.date,
    });
  }, [editing]);
  const isEditingInstallments = editing?.kind === 'installments';

  const minTransactionDate = useMemo(() => {
    if (mode === 'transfer') {
      const fromOpening = findAccount(fromAccountId)?.openingDate;
      const toOpening = findAccount(toAccountId)?.openingDate;
      if (fromOpening && toOpening) {
        return fromOpening.getTime() >= toOpening.getTime() ? fromOpening : toOpening;
      }
      return fromOpening ?? toOpening;
    }
    return selectedAccount?.openingDate;
  }, [mode, findAccount, fromAccountId, toAccountId, selectedAccount]);

  const isFutureDate = date ? normalizeCalendarDate(date).getTime() > getToday().getTime() : false;

  const beforeOpeningAccount = useMemo(() => {
    if (!date) return null;
    if (mode === 'transfer') {
      const fromAcc = findAccount(fromAccountId);
      if (fromAcc && date.getTime() < fromAcc.openingDate.getTime()) return fromAcc;
      const toAcc = findAccount(toAccountId);
      if (toAcc && date.getTime() < toAcc.openingDate.getTime()) return toAcc;
      return null;
    }
    if (selectedAccount && date.getTime() < selectedAccount.openingDate.getTime()) {
      return selectedAccount;
    }
    return null;
  }, [date, mode, findAccount, fromAccountId, toAccountId, selectedAccount]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: FormErrors = {};
    const normalizedDescription = description.trim();
    const normalizedValue = parseDecimalInput(value);
    const normalizedToValue = isCrossTransfer ? parseDecimalInput(toValue) : normalizedValue;

    const validatePositiveAmount = (raw: string, parsed: number): string | undefined => {
      if (!raw.trim()) return t('transactions.errors.enterValue');
      if (!Number.isFinite(parsed)) return t('transactions.errors.invalidFormat');
      if (parsed <= 0) return t('transactions.errors.enterValue');
      if (!Number.isSafeInteger(dollarsToCents(parsed))) return t('transactions.errors.valueTooLarge');
      return undefined;
    };

    if (mode !== 'transfer' && !normalizedDescription) {
      nextErrors.description = t('transactions.errors.enterDescription');
    }
    const valueError = validatePositiveAmount(value, normalizedValue);
    if (valueError) {
      nextErrors.value = valueError;
    }
    if (isCrossTransfer) {
      const toValueError = validatePositiveAmount(toValue, normalizedToValue);
      if (toValueError) {
        nextErrors.toValue = toValueError;
      }
    }
    if (canUseInstallments && !isRecurring && !isInstallmentsValid) {
      nextErrors.installments = t('transactions.errors.invalidInstallments', { max: MAX_INSTALLMENTS });
    }
    const isRecurringIntervalValid =
      typeof recurringInterval === 'number' &&
      Number.isInteger(recurringInterval) &&
      recurringInterval >= 1 &&
      recurringInterval <= MAX_RECURRENCE_INTERVAL;
    if (mode !== 'transfer' && isRecurring && !isRecurringIntervalValid) {
      nextErrors.recurringInterval = t('transactions.errors.invalidRecurringInterval', {
        max: MAX_RECURRENCE_INTERVAL,
      });
    }
    const isRecurringCountValid =
      typeof recurringCount === 'number' &&
      Number.isInteger(recurringCount) &&
      recurringCount >= 1 &&
      recurringCount <= MAX_RECURRING_COUNT;
    if (mode !== 'transfer' && isRecurring && recurringLimitKind === 'count' && !isRecurringCountValid) {
      nextErrors.recurringCount = t('transactions.errors.invalidRecurringCount', { max: MAX_RECURRING_COUNT });
    }
    if (mode !== 'transfer' && isRecurring && recurringLimitKind === 'until') {
      if (!recurringUntil) {
        if (!untilDateInputState.error) {
          nextErrors.recurringUntil = t('transactions.errors.chooseRecurringUntil');
        }
      } else if (untilDateInputState.error) {
        // DateField already displays the active inline error alert (e.g., invalid date or dateUnavailable)
      } else if (untilDateInputState.status === 'empty') {
        nextErrors.recurringUntil = t('transactions.errors.chooseRecurringUntil');
      } else if (untilDateInputState.status === 'incomplete') {
        nextErrors.recurringUntil = t('datePicker.invalidFormat', { format: t('datePicker.formatPattern') });
      } else if (date && toLocalDateString(recurringUntil) < toLocalDateString(date)) {
        nextErrors.recurringUntil = t('transactions.errors.recurringUntilBeforeStart');
      }
    }
    if (
      effectiveInstallments > 1 &&
      Number.isFinite(normalizedValue) &&
      normalizedValue > 0 &&
      normalizedValue < effectiveInstallments * 0.01
    ) {
      nextErrors.value = t('transactions.errors.valueTooSmall');
    }
    if (!date) {
      if (!dateInputState.error) {
        nextErrors.date = t('transactions.errors.chooseDate');
      }
    } else if (dateInputState.error) {
      // DateField already displays the active inline error alert (e.g., invalid day/month or dateUnavailable)
    } else if (dateInputState.status === 'empty') {
      nextErrors.date = t('transactions.errors.chooseDate');
    } else if (dateInputState.status === 'incomplete') {
      nextErrors.date = t('datePicker.invalidFormat', { format: t('datePicker.formatPattern') });
    } else if (beforeOpeningAccount) {
      nextErrors.date = t('transactions.errors.beforeOpeningDate', {
        account: beforeOpeningAccount.name,
        date: formatFull(beforeOpeningAccount.openingDate, locale),
      });
    }
    if (mode === 'transfer') {
      if (!fromAccountId || !toAccountId) {
        nextErrors.banks = t('transactions.errors.selectAccount');
      } else if (fromAccountId === toAccountId && fromCurrency === toCurrency) {
        nextErrors.banks = t('transactions.errors.differentAccounts');
      }
    } else {
      if (!accountId) {
        nextErrors.account = t('transactions.errors.selectAccount');
      }
      if (!typeId) {
        nextErrors.type = t('transactions.errors.selectCategory');
      }
    }

    const hasDateBlockingError =
      !date ||
      !dateInputState.isValid ||
      (mode !== 'transfer' && isRecurring && recurringLimitKind === 'until' && !untilDateInputState.isValid);

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || hasDateBlockingError) {
      formLogger.warn('TransactionForm submission rejected by validation', {
        errors: nextErrors,
        hasDate: Boolean(date),
        dateInputState,
        mode,
        value,
      });
      return;
    }

    const valueCents = dollarsToCents(normalizedValue);
    const toValueCents = dollarsToCents(normalizedToValue);
    const resolvedPaymentMethodId =
      mode === 'expense' && paymentMethodId && paymentMethodId !== NO_PAYMENT_METHOD ? paymentMethodId : undefined;

    let draft: TransactionDraft;
    if (mode === 'transfer') {
      draft = {
        kind: 'transfer',
        date,
        value: valueCents,
        toValue: toValueCents,
        fromAccountId,
        fromCurrency,
        toAccountId,
        toCurrency,
      };
    } else if (isRecurring) {
      draft = {
        kind: 'recurring',
        transaction: {
          description: normalizedDescription,
          direction: mode,
          typeId,
          accountId,
          currency,
          ...(resolvedPaymentMethodId ? { paymentMethodId: resolvedPaymentMethodId } : {}),
        },
        startDate: date,
        value: valueCents,
        frequency: recurringFrequency,
        interval: typeof recurringInterval === 'number' ? recurringInterval : DEFAULT_RECURRENCE_INTERVAL,
        limit:
          recurringLimitKind === 'count'
            ? { kind: 'count', count: Math.max(1, Number(recurringCount) || 1) }
            : recurringLimitKind === 'until' && recurringUntil
              ? { kind: 'until', until: recurringUntil }
              : { kind: 'infinite' },
      };
    } else if (effectiveInstallments > 1) {
      draft = {
        kind: 'installments',
        transaction: {
          description: normalizedDescription,
          direction: mode,
          typeId,
          accountId,
          currency,
          paymentMethodId,
        },
        firstDate: date,
        totalValue: valueCents,
        count: effectiveInstallments,
      };
    } else {
      draft = {
        kind: 'single',
        transaction: {
          description: normalizedDescription,
          value: valueCents,
          currency,
          date,
          direction: mode,
          typeId,
          accountId,
          ...(resolvedPaymentMethodId ? { paymentMethodId: resolvedPaymentMethodId } : {}),
        },
      };
    }

    if (isUncheckingRecurrence) {
      setPendingDraft(draft);
      setShowConvertConfirm(true);
      return;
    }

    if (editing?.kind === 'recurring' && draft.kind === 'recurring') {
      setPendingDraft(draft);
      setEditScope(editing.isRuleEdit ? (isEditingEndedRule ? 'all' : 'this-and-future') : 'only-this');
      setShowScopeConfirm(true);
      return;
    }

    formLogger.info('TransactionForm draft submitted', { kind: draft.kind });
    onSave(draft);
  }

  const isTransfer = mode === 'transfer';

  const typeOptions = useMemo(() => {
    const list = mode === 'income' ? typesByDirection.income : typesByDirection.expense.filter(t => !t.system);
    return list.map(t => ({
      value: t.id,
      label: t.name,
      customContent: <CategoryChip typeConfig={t} size="sm" />,
    }));
  }, [mode, typesByDirection]);

  const accountOptions = useMemo(() => {
    return settings.accounts
      .filter(a => !a.archived || a.id === accountId)
      .map(a => ({
        value: a.id,
        label: a.archived ? `${a.name} (${t('accounts.archivedBadge')})` : a.name,
      }));
  }, [settings.accounts, accountId, t]);

  const transferAccountOptions = useMemo(() => {
    return settings.accounts
      .filter(a => !a.archived || a.id === fromAccountId || a.id === toAccountId)
      .map(a => ({
        value: a.id,
        label: a.archived ? `${a.name} (${t('accounts.archivedBadge')})` : a.name,
      }));
  }, [settings.accounts, fromAccountId, toAccountId, t]);

  const paymentOptions = useMemo(() => {
    const allowed = availablePaymentMethods.map(m => {
      const Icon = getIcon(m.icon);
      return {
        value: m.id,
        label: m.name,
        icon: <Icon className="w-3.5 h-3.5 text-muted-foreground" />,
      };
    });
    return [
      ...allowed,
      {
        value: NO_PAYMENT_METHOD,
        label: t('transactions.noPaymentMethod'),
        icon: <Minus className="w-3.5 h-3.5 text-muted-foreground" />,
      },
    ];
  }, [availablePaymentMethods, t]);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          overlayClassName={stacked ? 'bg-transparent animate-none' : undefined}
          className="gap-0 overflow-hidden border-border bg-popover p-0 text-foreground shadow-2xl sm:max-w-2xl max-h-[calc(100dvh-2rem)] flex flex-col"
        >
          <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0 overflow-hidden">
            <DialogHeader className="border-b border-border p-6 pr-14 shrink-0">
              <DialogTitle>
                {isEditingRule
                  ? t('transactions.editRecurringRule')
                  : editing
                    ? t('transactions.editTransaction')
                    : t('transactions.addTransaction')}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {isTransfer
                  ? t('transactions.moveMoneyDesc')
                  : isEditingRule
                    ? t('transactions.editRecurringRuleDesc')
                    : editing
                      ? t('transactions.updateTxDesc')
                      : t('transactions.recordTxDesc')}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-6 p-6 overflow-y-auto flex-1 min-h-0 custom-scrollbar">
              <DirectionToggle value={mode} onChange={handleModeChange} disableTransfer={isEditingRule} />

              <div className="grid gap-5 sm:grid-cols-2">
                {!isTransfer && (
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor="transaction-description" className="text-foreground">
                      {t('common.description')}
                    </Label>
                    <Input
                      id="transaction-description"
                      value={description}
                      onChange={event => setDescription(event.target.value)}
                      placeholder={t('transactions.descPlaceholder')}
                      aria-invalid={Boolean(errors.description)}
                      className="h-11 border-border bg-foreground/5 text-foreground placeholder:text-muted-foreground"
                    />
                    {errors.description && <div className="text-destructive text-sm">{errors.description}</div>}
                  </div>
                )}

                {!isTransfer ? (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="transaction-date" className="text-foreground">
                        {isRecurring
                          ? t('transactions.startDate')
                          : effectiveInstallments > 1
                            ? t('transactions.firstInstallment')
                            : t('common.date')}
                      </Label>
                      <DateField
                        id="transaction-date"
                        placeholder={t('transactions.chooseDate')}
                        value={date}
                        onChange={d => {
                          setDate(d);
                          setErrors(prev => (prev.date ? { ...prev, date: undefined } : prev));
                        }}
                        onValidationChange={state => {
                          setDateInputState(state);
                          if (state.isValid || state.error) {
                            setErrors(prev => (prev.date ? { ...prev, date: undefined } : prev));
                          }
                        }}
                        minDate={minTransactionDate}
                        hasError={Boolean(errors.date)}
                        className="h-11"
                      />
                      {errors.date && <div className="text-destructive text-sm">{errors.date}</div>}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="transaction-value" className="text-foreground">
                        {isRecurring
                          ? `${t('transactions.valuePerOccurrence')} (${currency === 'BRL' ? 'R$' : '$'})`
                          : effectiveInstallments > 1
                            ? `${t('common.totalValue')} (${currency === 'BRL' ? 'R$' : '$'})`
                            : `${t('common.value')} (${currency === 'BRL' ? 'R$' : '$'})`}
                      </Label>
                      <Input
                        id="transaction-value"
                        type="text"
                        inputMode="decimal"
                        value={value}
                        onChange={event => setValue(event.target.value)}
                        placeholder={t('transactions.amountPlaceholder')}
                        aria-invalid={Boolean(errors.value)}
                        className="h-11 border-border bg-foreground/5 text-foreground placeholder:text-muted-foreground"
                      />
                      {errors.value && <div className="text-destructive text-sm">{errors.value}</div>}
                    </div>

                    <OptionSelect
                      label={t('common.category')}
                      value={typeId}
                      options={typeOptions}
                      onChange={setTypeId}
                      error={errors.type}
                    />

                    <div className="space-y-2">
                      <OptionSelect
                        label={t('common.account')}
                        value={accountId}
                        options={accountOptions}
                        onChange={setAccountId}
                        error={errors.account}
                      />
                      {accountCurrencies.length > 1 ? (
                        <div className="flex items-center gap-2 pt-1">
                          <span className="text-xs text-muted-foreground">
                            {t('dialogs.transaction.currencyLabel')}:
                          </span>
                          <div className="flex gap-1.5">
                            {accountCurrencies.map(curr => (
                              <Button
                                key={curr}
                                type="button"
                                size="sm"
                                variant={currency === curr ? 'cyan' : 'outline'}
                                onClick={() => setCurrency(curr)}
                                className="h-7 px-2.5 text-xs"
                              >
                                {curr} ({curr === 'BRL' ? 'R$' : '$'})
                              </Button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 pt-1 text-xs text-muted-foreground">
                          <span>{t('dialogs.transaction.currencyLabel')}:</span>
                          <span className="font-semibold text-foreground uppercase">
                            {currency} ({currency === 'BRL' ? 'R$' : '$'})
                          </span>
                        </div>
                      )}
                    </div>

                    {mode === 'expense' && (
                      <>
                        <OptionSelect
                          label={t('transactions.formOfPayment')}
                          value={paymentMethodId}
                          options={paymentOptions}
                          onChange={val => {
                            setPaymentMethodId(val);
                            setErrors(prev => (prev.installments ? { ...prev, installments: undefined } : prev));
                          }}
                        />
                        {canUseInstallments && !isRecurring && (
                          <InstallmentsField
                            value={installments}
                            onChange={val => {
                              setInstallments(val);
                              setErrors(prev => (prev.installments ? { ...prev, installments: undefined } : prev));
                            }}
                            totalValue={(() => {
                              const parsed = parseDecimalInput(value);
                              return Number.isFinite(parsed) && parsed > 0 ? dollarsToCents(parsed) : 0;
                            })()}
                            currency={currency}
                            error={errors.installments}
                          />
                        )}
                      </>
                    )}

                    {effectiveInstallments <= 1 && (
                      <RecurringField
                        isRecurring={isRecurring}
                        onRecurringChange={checked => {
                          setIsRecurring(checked);
                          if (checked) {
                            setInstallments(1);
                            setErrors(prev => (prev.installments ? { ...prev, installments: undefined } : prev));
                          } else {
                            setErrors(prev =>
                              prev.recurringCount || prev.recurringInterval || prev.recurringUntil
                                ? {
                                    ...prev,
                                    recurringCount: undefined,
                                    recurringInterval: undefined,
                                    recurringUntil: undefined,
                                  }
                                : prev,
                            );
                          }
                        }}
                        frequency={recurringFrequency}
                        onFrequencyChange={setRecurringFrequency}
                        interval={recurringInterval}
                        onIntervalChange={val => {
                          setRecurringInterval(val);
                          setErrors(prev =>
                            prev.recurringInterval ? { ...prev, recurringInterval: undefined } : prev,
                          );
                        }}
                        limitKind={recurringLimitKind}
                        onLimitKindChange={kind => {
                          setRecurringLimitKind(kind);
                          setErrors(prev =>
                            prev.recurringCount || prev.recurringUntil
                              ? { ...prev, recurringCount: undefined, recurringUntil: undefined }
                              : prev,
                          );
                        }}
                        count={recurringCount}
                        onCountChange={val => {
                          setRecurringCount(val);
                          setErrors(prev => (prev.recurringCount ? { ...prev, recurringCount: undefined } : prev));
                        }}
                        untilDate={recurringUntil}
                        onUntilDateChange={nextDate => {
                          setRecurringUntil(nextDate);
                          setErrors(prev => (prev.recurringUntil ? { ...prev, recurringUntil: undefined } : prev));
                        }}
                        onUntilValidationChange={setUntilDateInputState}
                        minUntilDate={date}
                        intervalError={errors.recurringInterval}
                        countError={errors.recurringCount}
                        untilError={errors.recurringUntil}
                        untilHint={
                          isRecurring &&
                          recurringLimitKind === 'until' &&
                          date &&
                          recurringUntil &&
                          typeof recurringInterval === 'number' &&
                          recurringInterval >= 1 &&
                          toLocalDateString(
                            advanceRecurringDate(date, recurringFrequency, recurringInterval, MAX_RECURRING_COUNT),
                          ) <= toLocalDateString(recurringUntil)
                            ? t('transactions.untilTruncatedHint', { max: MAX_RECURRING_COUNT })
                            : undefined
                        }
                        disabled={isEditingRule}
                      />
                    )}
                  </>
                ) : (
                  <>
                    <div className="space-y-2">
                      <OptionSelect
                        label={t('transactions.fromAccount')}
                        value={fromAccountId}
                        options={transferAccountOptions}
                        onChange={setFromAccountId}
                        error={errors.banks}
                      />
                      {fromAccountCurrencies.length > 1 && (
                        <div className="flex items-center gap-2 pt-1">
                          <span className="text-xs text-muted-foreground">
                            {t('dialogs.transaction.currencyLabel')}:
                          </span>
                          <div className="flex gap-1.5">
                            {fromAccountCurrencies.map(curr => (
                              <Button
                                key={curr}
                                type="button"
                                size="sm"
                                variant={fromCurrency === curr ? 'cyan' : 'outline'}
                                onClick={() => setFromCurrency(curr)}
                                className="h-7 px-2.5 text-xs"
                              >
                                {curr} ({curr === 'BRL' ? 'R$' : '$'})
                              </Button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <OptionSelect
                        label={t('transactions.toAccount')}
                        value={toAccountId}
                        options={transferAccountOptions}
                        onChange={setToAccountId}
                        error={errors.banks}
                      />
                      {toAccountCurrencies.length > 1 && (
                        <div className="flex items-center gap-2 pt-1">
                          <span className="text-xs text-muted-foreground">
                            {t('dialogs.transaction.currencyLabel')}:
                          </span>
                          <div className="flex gap-1.5">
                            {toAccountCurrencies.map(curr => (
                              <Button
                                key={curr}
                                type="button"
                                size="sm"
                                variant={toCurrency === curr ? 'cyan' : 'outline'}
                                onClick={() => setToCurrency(curr)}
                                className="h-7 px-2.5 text-xs"
                              >
                                {curr} ({curr === 'BRL' ? 'R$' : '$'})
                              </Button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="transaction-date" className="text-foreground">
                        {t('common.date')}
                      </Label>
                      <DateField
                        id="transaction-date"
                        placeholder={t('transactions.chooseDate')}
                        value={date}
                        onChange={d => {
                          setDate(d);
                          setErrors(prev => (prev.date ? { ...prev, date: undefined } : prev));
                        }}
                        onValidationChange={state => {
                          setDateInputState(state);
                          if (state.isValid || state.error) {
                            setErrors(prev => (prev.date ? { ...prev, date: undefined } : prev));
                          }
                        }}
                        minDate={minTransactionDate}
                        hasError={Boolean(errors.date)}
                        className="h-11"
                      />
                      {errors.date && <div className="text-destructive text-sm">{errors.date}</div>}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="transaction-value" className="text-foreground">
                        {isCrossTransfer
                          ? `${t('dialogs.transaction.sendAmountLabel')} (${fromCurrency === 'BRL' ? 'R$' : '$'})`
                          : `${t('common.value')} (${fromCurrency === 'BRL' ? 'R$' : '$'})`}
                      </Label>
                      <Input
                        id="transaction-value"
                        type="text"
                        inputMode="decimal"
                        value={value}
                        onChange={event => setValue(event.target.value)}
                        placeholder={t('transactions.amountPlaceholder')}
                        aria-invalid={Boolean(errors.value)}
                        className="h-11 border-border bg-foreground/5 text-foreground placeholder:text-muted-foreground"
                      />
                      {errors.value && <div className="text-destructive text-sm">{errors.value}</div>}
                    </div>

                    {isCrossTransfer && (
                      <div className="space-y-2">
                        <Label htmlFor="transaction-to-value" className="text-foreground">
                          {`${t('dialogs.transaction.receiveAmountLabel')} (${toCurrency === 'BRL' ? 'R$' : '$'})`}
                        </Label>
                        <Input
                          id="transaction-to-value"
                          type="text"
                          inputMode="decimal"
                          value={toValue}
                          onChange={event => setToValue(event.target.value)}
                          placeholder={t('transactions.amountPlaceholder')}
                          aria-invalid={Boolean(errors.toValue)}
                          className="h-11 border-border bg-foreground/5 text-foreground placeholder:text-muted-foreground"
                        />
                        {errors.toValue && <div className="text-destructive text-sm">{errors.toValue}</div>}
                      </div>
                    )}

                    {isCrossTransfer && (
                      <div className="sm:col-span-2 rounded-lg border border-border/40 bg-foreground/5 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-muted-foreground">{t('dialogs.transaction.effectiveRate')}:</span>
                          <span className="font-mono text-foreground font-medium">
                            {effectiveRateDisplay ? `1 USD = R$ ${effectiveRateDisplay}` : '—'}
                          </span>
                        </div>
                        {settings.exchangeRate.rate && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleApplyLiveRate}
                            className="h-7 text-xs border-border hover:bg-foreground/10 text-theme-cyan"
                          >
                            {t('dialogs.transaction.useLiveRate')} (1 USD = {settings.exchangeRate.rate.toFixed(2)} BRL)
                          </Button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
              {isEditingInstallments && !canUseInstallments && (
                <InlineAlert variant="warning">{t('transactions.installmentsHint')}</InlineAlert>
              )}
              {isEditingRule && (
                <InlineAlert variant="warning">
                  {t(
                    isEditingEndedRule
                      ? 'transactions.editEndedRuleSeriesWarning'
                      : 'transactions.editRuleSeriesWarning',
                  )}
                </InlineAlert>
              )}
              {isUncheckingRecurrence && (
                <InlineAlert variant="warning">{t('transactions.disableRecurrenceWarning')}</InlineAlert>
              )}
              {beforeOpeningAccount && !dateInputState.error && !errors.date && (
                <InlineAlert variant="warning">
                  {t('transactions.errors.beforeOpeningDate', {
                    account: beforeOpeningAccount.name,
                    date: formatFull(beforeOpeningAccount.openingDate, locale),
                  })}
                </InlineAlert>
              )}
              {isFutureDate && dateInputState.isValid && !beforeOpeningAccount && !errors.date && date && (
                <InlineAlert variant="info">
                  {t('transactions.futureDateNotice', {
                    date: formatFull(date, locale),
                  })}
                </InlineAlert>
              )}
            </div>

            <DialogFooter className="border-t border-border p-6 shrink-0 sm:justify-between">
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
                className="text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
              >
                {t('common.cancel')}
              </Button>
              <Button variant="cyan" type="submit">
                {editing ? <Check className="mr-2 h-4 w-4" /> : <Plus className="mr-2 h-4 w-4" />}
                {editing ? t('transactions.saveChanges') : t('transactions.addTransaction')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={showConvertConfirm} onOpenChange={setShowConvertConfirm}>
        <AlertDialogContent className="border-border bg-popover text-foreground sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('transactions.confirmConvertToSingleTitle')}</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              {t('transactions.confirmConvertToSingleDesc', { description })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-foreground/5 text-foreground hover:bg-foreground/10 hover:text-foreground">
              {t('transactions.keepRecurring')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingDraft) {
                  onSave(pendingDraft);
                  setShowConvertConfirm(false);
                  setPendingDraft(null);
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t('transactions.convertToSingle')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showScopeConfirm} onOpenChange={setShowScopeConfirm}>
        <AlertDialogContent className="bg-popover border-border text-foreground sm:max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('transactions.editRecurringTitle')}</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              {t('transactions.editRecurringDesc', { description })}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <RadioGroup
            value={editScope}
            onValueChange={val => setEditScope(val as RecurringScope)}
            className="space-y-2 py-2"
          >
            {!isEditingRule && (
              <label
                htmlFor="edit-recurring-scope-only-this"
                className={cn(
                  'flex items-center gap-3 p-3 rounded-xl border text-sm cursor-pointer transition-all',
                  editScope === 'only-this'
                    ? 'bg-theme-cyan/10 border-theme-cyan/50 text-foreground'
                    : 'border-border/60 bg-foreground/5 text-muted-foreground hover:bg-foreground/10',
                )}
              >
                <RadioGroupItem
                  id="edit-recurring-scope-only-this"
                  value="only-this"
                  className="text-theme-cyan border-border/80"
                />
                <div>
                  <div className="font-medium text-foreground">{t('transactions.scopeOnlyThis')}</div>
                  <div className="text-xs text-muted-foreground">{t('transactions.editScopeOnlyThisDesc')}</div>
                </div>
              </label>
            )}

            {!isEditingEndedRule && (
              <label
                htmlFor="edit-recurring-scope-this-and-future"
                className={cn(
                  'flex items-center gap-3 p-3 rounded-xl border text-sm cursor-pointer transition-all',
                  editScope === 'this-and-future'
                    ? 'bg-theme-cyan/10 border-theme-cyan/50 text-foreground'
                    : 'border-border/60 bg-foreground/5 text-muted-foreground hover:bg-foreground/10',
                )}
              >
                <RadioGroupItem
                  id="edit-recurring-scope-this-and-future"
                  value="this-and-future"
                  className="text-theme-cyan border-border/80"
                />
                <div>
                  <div className="font-medium text-foreground">{t('transactions.scopeThisAndFuture')}</div>
                  <div className="text-xs text-muted-foreground">
                    {isEditingRule
                      ? t('transactions.editRuleScopeThisAndFutureDesc')
                      : t('transactions.editScopeThisAndFutureDesc')}
                  </div>
                </div>
              </label>
            )}

            <label
              htmlFor="edit-recurring-scope-all"
              className={cn(
                'flex items-center gap-3 p-3 rounded-xl border text-sm cursor-pointer transition-all',
                editScope === 'all'
                  ? 'bg-theme-cyan/10 border-theme-cyan/50 text-foreground'
                  : 'border-border/60 bg-foreground/5 text-muted-foreground hover:bg-foreground/10',
              )}
            >
              <RadioGroupItem id="edit-recurring-scope-all" value="all" className="text-theme-cyan border-border/80" />
              <div>
                <div className="font-medium text-foreground">{t('transactions.scopeAll')}</div>
                <div className="text-xs text-muted-foreground">{t('transactions.editScopeAllDesc')}</div>
              </div>
            </label>
          </RadioGroup>

          <AlertDialogFooter>
            <AlertDialogCancel className="border-border bg-foreground/5 text-foreground hover:bg-foreground/10 hover:text-foreground">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingDraft) {
                  formLogger.info('TransactionForm recurring edit scope confirmed', {
                    kind: pendingDraft.kind,
                    scope: editScope,
                  });
                  onSave(pendingDraft, editScope);
                  setShowScopeConfirm(false);
                  setPendingDraft(null);
                }
              }}
              className="bg-theme-cyan-btn text-primary-foreground font-semibold hover:bg-theme-cyan-btn-hover"
            >
              {t('transactions.saveChanges')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
