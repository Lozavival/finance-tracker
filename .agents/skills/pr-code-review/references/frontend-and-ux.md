# Frontend, UX, Accessibility & Design System

Use this checklist whenever changes touch `src/app/` (pages, features, components, layout, state, styles, or i18n).

---

## 1. React Correctness & Component Design Anti-Patterns

Look past visual styling for subtle React bugs and maintainability traps:

- **Derived state in `useEffect`**: Flag copying props or context values into `useState` via `useEffect` when the value can be derived during render (or reset cleanly via a `key` prop). Syncing via `useEffect` causes stale intermediate renders and subtle desync bugs.
- **Dialog & form state lifecycle**: When a modal/dialog closes and reopens for a different entity (e.g., editing Transaction A, closing, then creating a new transaction or editing Transaction B), verify form state resets cleanly and never leaks stale values from the previous entity.
- **Controlled vs. uncontrolled inputs**: Flag inputs whose `value` can transition between `undefined` and a string/number across renders.
- **Unstable list `key`s**: Flag using array index (`key={i}`) on lists that can be filtered, reordered, inserted into, or deleted from—this corrupts focus, animations, and child component state.
- **Boolean flag explosion**: Flag components or hooks accumulating tangled boolean flags (`isEditing`, `isTransfer`, `isInstallment`, `isRecurring`) where a discriminated union mode would eliminate impossible states.
- **StrictMode & unmount safety**: Async callbacks updating state after unmount, or effects without cleanup, should not cause leaks or duplicate side effects in React 18 StrictMode.

---

## 2. UX Completeness & Domain Edge States

- **All UI states handled**: Verify loading, empty (first-run / zero-data production defaults), error (`ErrorFallback`), and offline (`OfflineBanner`) states render cleanly with clear recovery actions.
- **Form validation & preservation**: Invalid submissions must surface actionable feedback (`notify.validation` or inline errors) and preserve the user's entered values so they can correct and resubmit without retyping.
- **System entity protection**: System records (`systemTag: 'transfer'`, `'cash'`, `'credit-card'`) must never expose delete actions. Deleting user-created categories or payment methods that are in use must require transaction reassignment first.
- **Destructive confirmation**: Permanent or bulk actions (account deletion, clearing data, canceling recurring series) require explicit confirmation (`AlertDialog`) with clear impact copy.

---

## 3. Accessibility (a11y) & Keyboard UX

- **Keyboard navigation & focus management**:
  - Dialogs, sheets, popovers, and dropdowns must trap/manage focus properly, close on `Escape`, and restore focus to the trigger on close (use Radix primitives from `@/components/primitives/*`).
  - Interactive actions must be real `<button>`/`<a>` elements—flag clickable `<div>`/`<span>` elements lacking keyboard (`Enter`/`Space`) and `role` semantics.
- **Shortcut safety**: Global keyboard shortcuts (`KeyboardShortcutsDialog` / `App.tsx` listeners) must ignore keystrokes when focus is inside `<input>`, `<textarea>`, `<select>`, or `[contenteditable]`, and avoid hijacking standard browser/OS shortcuts (copy/paste/select-all/reload).
- **Accessible names & associations**:
  - Icon-only buttons (edit, delete, close, copy, filter, sort) must have a localized `aria-label` or visually hidden text.
  - Form controls must pair with `<Label htmlFor={...}>`, and validation errors should be programmatically associated (`aria-invalid` / `aria-describedby` where appropriate).
- **Theme contrast**: Verify text, muted text, badges, focus rings, and borders remain legible in both **dark** and **light** themes (`:root` and `.dark` in `tokens.css` / `palette.css`).

---

## 4. Notifications, Alerts & Error Resilience

- **Centralized notification channel**: Always use `useNotify()` / `useNotifications()` from `NotificationsContext`. Never import or invoke `sonner` (`toast`) directly in components.
- **Anti-spam operation policy**:
  - **Silent**: In-page sliders, reordering, view toggles, filter pills, and currency scope changes must never emit toasts.
  - **Success**: Use `notify.success` or `notify.successWhen(promise, ...)` for async mutations so confirmation only appears after persistence succeeds.
  - **Undoable (Mandatory for deletions)**: Every deletion or exclusion (transaction, recurring rule, account, goal category) must use `notify.undoable` with a working `onUndo` callback that restores the removed entity.
  - **Validation**: Use `notify.validation` for blocked forms/allocations (ephemeral, never written to the 30-day activity log).
  - **Sync failures**: Persistence failures must call `reportSyncError` (never `.catch(() => {})`).
- **Single source of truth for alerts**: Both `NotificationCenter` and dashboard `SmartInsightsContent` must derive alerts solely from `useFinancialAlerts()`.
- **Error boundaries**: Top-level and route-level sections must remain wrapped in `ErrorBoundary` / `ErrorFallback`.

---

## 5. Design System, Primitives & Responsive Layout

- **Zero hardcoded Tailwind palette colors**: Classes like `emerald-500`, `cyan-400`, `amber-500`, `red-400`, `blue-600`, `slate-700`, `zinc-800` are strictly forbidden. Use semantic tokens (`theme-cyan`, `theme-green`, `theme-blue`, `theme-orange`, `theme-purple`, `theme-red`, `theme-cyan-btn`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border/40`, `text-destructive`) and `--accent-*-raw` / `--accent-*-dot` / `--accent-*-badge-*` (never `--color-*-dot` due to Tailwind v4 collision).
- **Radix / shadcn primitives**: Never reimplement buttons, inputs, selects, dialogs, alert dialogs, switches, tabs, cards, or tooltips using raw HTML `<button>` / `<input>` / `<select>` / custom modal divs when a primitive exists in `@/components/primitives/*`.
- **Responsive layout (360px mobile to 4K desktop)**:
  - **Container queries inside cards/widgets**: Use `@container` and `@xs:` / `@sm:` / `@md:` / `@lg:` / `@xl:` inside cards and dashboard panels instead of screen breakpoints (`md:`, `xl:`), because the 256px sidebar narrows the main column.
  - **Recharts containment**: Immediate flex/grid wrappers around `ResponsiveContainer` must include `min-w-0` (and `min-h-0` where applicable) to prevent SVG overflow locks.
  - **Tabular numbers & truncation**: Monetary amounts, rates, and counts must use `tabular-nums`. Dense row labels/titles must use `truncate min-w-0`.
  - **Dialog & popover clamping**: `DialogContent` / `AlertDialogContent` must include `max-h-[calc(100dvh-2rem)] overflow-y-auto`; popovers/dropdowns must clamp width (`w-[min(...,calc(100vw-1rem))]`).
  - **Zero horizontal overflow**: Filter bars and button strips must use `flex-wrap`.
- **Glassmorphism & icons**: Keep `bg-foreground/5` or `bg-card/50`, `backdrop-blur-xl`, `border-border/40`, and consistent Lucide icon sizing (`size-3.5`, `size-4`, `size-5`) imported via `lucide-react` or `src/app/data/icons.ts`.

---

## 6. Architecture, Types & Internationalization

- **One-way dependency boundary**: `features/*` may import from `components/`, `layout/`, `lib/`, `data/`, `state/`, and `i18n/`. `components/*` (`primitives/` and `shared/`) must **never** import from `features/*`. Cross-feature widgets belong in `components/shared/`.
- **Pure domain separation**: Financial math, forecasting, statement cycles, and filtering logic belong in `src/app/data/`, not embedded inside React components.
- **Component decomposition & pragmatic DRY**: Split components/dialogs exceeding ~300 lines into focused subcomponents, while keeping distinct domain dialogs separate (`DeleteTypeDialog` vs `DeleteMethodDialog`) rather than forcing leaky generic wrappers.
- **Strict TypeScript**: Zero `any`, zero `@ts-ignore`/`@ts-nocheck`. View switching must use the `PageId` union (`src/app/layout/navigation.ts`).
- **Symmetric i18n & locale formatting**:
  - Zero hardcoded user-facing strings in JSX. Every new key must exist identically in both `src/app/i18n/locales/en.ts` and `src/app/i18n/locales/pt.ts` with matching interpolation placeholders (`{count}`, `{name}`, `{amount}`).
  - Verify currency, number, and date formatting respects the active locale (`en` vs `pt`) rather than hardcoding `$` or `MM/DD/YYYY` formats, and check that longer Portuguese translations do not clip or overflow tight buttons/badges.
