import { test, expect } from '@playwright/test';
import { resetTestDatabase, navigateTo } from '../helpers/e2e-helper';

test.describe('Flow 5: Recurring Subscriptions & Cancellation Cutoff', () => {
  test.beforeEach(async ({ request }) => {
    await resetTestDatabase(request, 'development');
  });

  test('views recurring rules dialog, creates a recurring subscription, and cancels active rule', async ({
    page,
  }) => {
    await navigateTo(page, '/transactions');

    // 1. Open Recurring Rules Dialog
    await page.getByRole('button', { name: /recurring rules/i }).click();
    const rulesDialog = page.getByRole('dialog').filter({ hasText: /recurring rules/i });
    await expect(rulesDialog).toBeVisible();

    // 2. Verify seeded recurring rules exist
    await expect(rulesDialog.getByText(/salary deposit/i).first()).toBeVisible();

    // 3. Click "New rule" to open Transaction Form in recurring mode
    await rulesDialog.getByRole('button', { name: /new rule/i }).click();
    await expect(rulesDialog).not.toBeVisible();

    const txDialog = page.getByRole('dialog').filter({ hasText: /add transaction/i });
    await expect(txDialog).toBeVisible();

    // 4. Fill form for Netflix Subscription and Submit via Enter
    await txDialog.getByRole('textbox', { name: /description/i }).fill('Netflix Subscription');
    const valueInput = txDialog.getByRole('textbox', { name: /value/i });
    await valueInput.fill('19.99');
    await valueInput.press('Enter');

    // 5. Verify Dialog Closes
    await expect(txDialog).not.toBeVisible();

    // 6. Reopen Recurring Rules Dialog and verify Netflix Subscription is active
    await page.getByRole('button', { name: /recurring rules/i }).click();
    await expect(rulesDialog).toBeVisible();
    await expect(rulesDialog.getByText(/netflix subscription/i)).toBeVisible();

    // 7. Stop Recurrence for active rule
    const stopButton = rulesDialog.getByRole('button', { name: /stop recurrence/i }).first();
    await stopButton.click();

    // Confirm stop in alert dialog
    const alertDialog = page.getByRole('alertdialog');
    await expect(alertDialog).toBeVisible();
    await alertDialog.getByRole('button', { name: /stop recurrence/i }).click();
    await expect(alertDialog).not.toBeVisible();
  });

  test('edits a recurring occurrence with only-this scope', async ({ page }) => {
    await navigateTo(page, '/transactions');

    // Find a recurring transaction row in the ledger (e.g., Rent) and open edit
    const recurringRow = page.getByRole('row', { name: /\brent\b/i }).first();
    await expect(recurringRow).toBeVisible();
    await recurringRow.getByRole('button', { name: /actions for rent/i }).click();
    await page.getByRole('menuitem', { name: /edit/i }).click();

    const editDialog = page.getByRole('dialog').filter({ hasText: /edit transaction/i });
    await expect(editDialog).toBeVisible();

    await editDialog.getByRole('textbox', { name: /description/i }).fill('Rent (Adjusted)');
    await editDialog.getByRole('button', { name: /save changes/i }).click();

    // Scope confirmation dialog opens with "Only this occurrence" selected by default
    const scopeDialog = page.getByRole('alertdialog').filter({ hasText: /edit recurring transaction/i });
    await expect(scopeDialog).toBeVisible();
    await expect(scopeDialog.getByRole('radio', { name: /only this occurrence/i })).toBeChecked();
    await scopeDialog.getByRole('button', { name: /save changes/i }).click();

    await expect(scopeDialog).not.toBeVisible();
    await expect(editDialog).not.toBeVisible();
    const updatedRow = page.getByRole('row', { name: /rent \(adjusted\)/i }).first();
    await expect(updatedRow).toBeVisible();
    await expect(updatedRow.getByText(/monthly/i)).toBeVisible();
  });

  test('edits all occurrences of a recurring series and restores via undo toast', async ({ page }) => {
    await navigateTo(page, '/transactions');

    const recurringRow = page.getByRole('row', { name: /\brent\b/i }).first();
    await expect(recurringRow).toBeVisible();
    await recurringRow.getByRole('button', { name: /actions for rent/i }).click();
    await page.getByRole('menuitem', { name: /edit/i }).click();

    const editDialog = page.getByRole('dialog').filter({ hasText: /edit transaction/i });
    await expect(editDialog).toBeVisible();

    await editDialog.getByRole('textbox', { name: /description/i }).fill('Apartment Lease');
    await editDialog.getByRole('button', { name: /save changes/i }).click();

    const scopeDialog = page.getByRole('alertdialog').filter({ hasText: /edit recurring transaction/i });
    await expect(scopeDialog).toBeVisible();
    await scopeDialog.getByRole('radio', { name: /all occurrences in this series/i }).click();
    await scopeDialog.getByRole('button', { name: /save changes/i }).click();

    await expect(scopeDialog).not.toBeVisible();
    await expect(editDialog).not.toBeVisible();
    await expect(page.getByRole('row', { name: /apartment lease/i }).first()).toBeVisible();

    // Click Undo in the toast and verify original description is restored
    const undoButton = page.getByRole('button', { name: /undo/i });
    await expect(undoButton).toBeVisible();
    await undoButton.click();

    await expect(page.getByRole('row', { name: /\brent\b/i }).first()).toBeVisible();
    await expect(page.getByRole('row', { name: /apartment lease/i })).toHaveCount(0);
  });
});
