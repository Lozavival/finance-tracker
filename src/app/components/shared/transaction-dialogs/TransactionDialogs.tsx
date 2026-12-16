import { TransactionFormDialog } from './TransactionFormDialog';
import { DeleteTransactionDialog, type DeletionScope } from './DeleteTransactionDialog';
import { type Transaction, type TransactionDraft, type EditingTarget } from '@/data/transactions';
import { type RecurringScope } from '@/data/recurring';

export type TransactionDialogsProps = {
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
  editingTarget: EditingTarget | null;
  setEditingTarget: (target: EditingTarget | null) => void;
  deleteTarget: Transaction | null;
  setDeleteTarget: (target: Transaction | null) => void;
  defaultDate: Date;
  defaultAccount?: string;
  initialRecurring?: boolean;
  stacked?: boolean;
  onSave: (draft: TransactionDraft, scope?: RecurringScope) => void;
  onDelete: (scope?: DeletionScope) => void;
};

export function TransactionDialogs({
  dialogOpen,
  setDialogOpen,
  editingTarget,
  setEditingTarget,
  deleteTarget,
  setDeleteTarget,
  defaultDate,
  defaultAccount,
  initialRecurring,
  stacked,
  onSave,
  onDelete,
}: TransactionDialogsProps) {
  return (
    <>
      <TransactionFormDialog
        open={dialogOpen}
        editing={editingTarget}
        defaultDate={defaultDate}
        defaultAccount={defaultAccount}
        initialRecurring={initialRecurring}
        stacked={stacked}
        onOpenChange={open => {
          setDialogOpen(open);
          if (!open) setEditingTarget(null);
        }}
        onSave={onSave}
      />

      <DeleteTransactionDialog
        target={deleteTarget}
        onOpenChange={open => {
          if (!open) setDeleteTarget(null);
        }}
        onConfirm={onDelete}
      />
    </>
  );
}
