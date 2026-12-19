import React, { useState, useEffect } from 'react';
import { MoreVertical, Pencil, Trash2, Repeat, ChevronDown } from 'lucide-react';
import { Button } from '@/components/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/primitives/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/primitives/table';
import { formatSignedValue, groupTransactionsByMonth, Transaction } from '@/data/transactions';
import { formatInstallmentLabel } from '@/data/installments';
import { formatRecurringLabel } from '@/data/recurring';
import { formatRecurringCadence } from './recurringLabels';
import { formatRowDate, getToday } from '@/data/dates';
import { useSettings } from '@/state/SettingsContext';
import { CategoryChip } from '@/components/shared/CategoryChip';
import { HighlightedText } from '@/components/shared/HighlightedText';
import { useI18n } from '@/i18n';

const PAGE_SIZE = 50;

export type TransactionsMonthTableProps = {
  transactions: Transaction[];
  onEdit: (transaction: Transaction) => void;
  onDelete: (transaction: Transaction) => void;
  showAccount?: boolean;
  highlightTokens?: string[];
};

export function TransactionsMonthTable({
  transactions,
  onEdit,
  onDelete,
  showAccount = true,
  highlightTokens,
}: TransactionsMonthTableProps) {
  const { findType, findAccount, findMethod } = useSettings();
  const { t, locale } = useI18n();
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    if (transactions.length === 0) {
      setVisibleCount(PAGE_SIZE);
    }
  }, [transactions.length]);

  if (transactions.length === 0) {
    return null;
  }

  const pagedTransactions = transactions.slice(0, visibleCount);
  const remainingCount = Math.max(0, transactions.length - pagedTransactions.length);
  const groups = groupTransactionsByMonth(pagedTransactions, locale);
  const today = getToday();

  return (
    <div className="w-full overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="border-border hover:bg-transparent">
            <TableHead className="text-muted-foreground whitespace-nowrap">{t('transactions.tableDate')}</TableHead>
            <TableHead className="text-muted-foreground">{t('transactions.tableDescription')}</TableHead>
            <TableHead className="text-muted-foreground">{t('transactions.tableCategory')}</TableHead>
            {showAccount && (
              <TableHead className="text-muted-foreground whitespace-nowrap">
                {t('transactions.tableAccount')}
              </TableHead>
            )}
            <TableHead className="text-muted-foreground whitespace-nowrap">{t('transactions.tablePayment')}</TableHead>
            <TableHead className="text-muted-foreground text-right whitespace-nowrap">
              {t('transactions.tableAmount')}
            </TableHead>
            <TableHead className="w-12">
              <span className="sr-only">{t('common.actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map(group => (
            <React.Fragment key={group.key}>
              <TableRow className="bg-foreground/15 hover:bg-foreground/15 border-y border-border">
                <TableCell
                  colSpan={showAccount ? 7 : 6}
                  className="text-xs uppercase tracking-wider text-foreground/80 font-semibold"
                >
                  {group.label}
                </TableCell>
              </TableRow>
              {group.transactions.map((transaction, index) => {
                const isFuture = transaction.date.getTime() > today.getTime();
                const typeConfig = findType(transaction.typeId);
                const accountConfig = findAccount(transaction.accountId);
                const methodConfig = findMethod(transaction.paymentMethodId);
                const rowBgClass = index % 2 === 0 ? 'bg-background/80' : 'bg-muted/40';

                return (
                  <TableRow
                    key={transaction.id}
                    className={`border-border/50 ${rowBgClass} hover:bg-theme-cyan/10 transition-colors group ${
                      isFuture ? 'opacity-60' : ''
                    }`}
                    title={isFuture ? t('transactions.scheduled') : undefined}
                  >
                    <TableCell className="text-foreground whitespace-nowrap">
                      {formatRowDate(transaction.date, locale)}
                    </TableCell>
                    <TableCell className="text-foreground group-hover:text-theme-cyan transition-colors align-middle">
                      <div className="flex items-center gap-2 min-w-0 max-w-xs md:max-w-sm lg:max-w-md">
                        <HighlightedText
                          text={transaction.description}
                          tokens={highlightTokens}
                          className="truncate min-w-0"
                        />
                        {transaction.installment && (
                          <span className="shrink-0 text-xs rounded-md bg-foreground/10 px-1.5 py-0.5 text-muted-foreground">
                            {formatInstallmentLabel(transaction.installment)}
                          </span>
                        )}
                        {transaction.recurring && (
                          <span className="shrink-0 inline-flex items-center gap-1 text-xs rounded-md bg-theme-cyan/15 border border-theme-cyan/30 px-1.5 py-0.5 text-theme-cyan font-medium">
                            <Repeat className="w-3 h-3 shrink-0" />
                            <span>
                              {formatRecurringLabel(
                                transaction.recurring,
                                formatRecurringCadence(
                                  t,
                                  transaction.recurring.frequency,
                                  transaction.recurring.interval,
                                ),
                              )}
                            </span>
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      <CategoryChip typeConfig={typeConfig} label={transaction.typeId} />
                    </TableCell>
                    {showAccount && (
                      <TableCell className="text-muted-foreground whitespace-nowrap">
                        {accountConfig?.name ?? transaction.accountId}
                      </TableCell>
                    )}
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {methodConfig?.name ?? '—'}
                    </TableCell>
                    <TableCell
                      className={`text-right whitespace-nowrap tabular-nums ${
                        transaction.direction === 'income' ? 'text-theme-green' : 'text-theme-red'
                      }`}
                    >
                      <div className="flex items-center justify-end gap-1.5 font-medium">
                        <span>{formatSignedValue(transaction, locale)}</span>
                        <span className="text-[10px] font-mono px-1 py-0.5 rounded bg-foreground/10 text-muted-foreground uppercase">
                          {transaction.currency}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="w-12 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t('transactions.actionsFor', { description: transaction.description })}
                            className="text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                          >
                            <MoreVertical className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-popover border-border text-foreground">
                          <DropdownMenuItem
                            onSelect={() => onEdit(transaction)}
                            className="focus:bg-theme-cyan/20 focus:text-theme-cyan cursor-pointer"
                          >
                            <Pencil className="mr-2 h-4 w-4" />
                            {t('common.edit')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => onDelete(transaction)}
                            className="cursor-pointer"
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            {t('common.exclude')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })}
            </React.Fragment>
          ))}
        </TableBody>
      </Table>
      {remainingCount > 0 && (
        <div className="border-t border-border/50 px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 bg-foreground/5">
          <span className="text-xs text-muted-foreground">
            {t('transactions.showingTransactions', {
              shown: pagedTransactions.length,
              total: transactions.length,
            })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setVisibleCount(prev => prev + PAGE_SIZE)}
            className="border-border bg-foreground/5 text-foreground hover:bg-foreground/10 hover:text-theme-cyan"
          >
            <ChevronDown className="mr-1.5 h-4 w-4 text-theme-cyan" />
            {t('transactions.loadMore', { remaining: remainingCount })}
          </Button>
        </div>
      )}
    </div>
  );
}
