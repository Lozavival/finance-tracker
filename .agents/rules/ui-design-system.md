---
trigger: glob
globs: "**/src/app/features/**, **/src/app/components/**, **/src/app/layout/**, **/src/styles/**, **/src/app/i18n/**, **/src/app/state/**"
description: UI design system, semantic color tokens, responsive layout, component architecture, Radix primitives, unified notifications, and bilingual i18n rules.
---

# UI Design System, Components & Notifications

## 1. Design System & Aesthetics
- **Theme**: Dark-mode-first with neon accents (cyan, violet, emerald, amber), integrated with `next-themes` using CSS variables in `src/styles/tokens.css` and `src/styles/palette.css`.
- **Glassmorphism**: Use semi-transparent backdrops (`bg-foreground/5` or `bg-card/50`), blur filters (`backdrop-blur-xl`), and delicate borders (`border-border/40`).
- **Layouts**: Responsive flexbox and CSS grid layouts. Avoid arbitrary absolute positioning unless implementing overlays, floating badges, or tooltip anchors.
- **Icons**: Always import Lucide icons via `src/app/data/icons.ts` or directly from `lucide-react` using consistent sizing (`size-4`, `size-5`).
- **Zero Hardcoded Colors Invariant**: **NEVER** use default Tailwind color palette classes (e.g. `emerald-500`, `cyan-400`, `amber-500`, `red-400`, `blue-600`, `slate-700`, `zinc-800`, etc.). Always use semantic theme tokens:
  - **Theme Accents**: `theme-cyan`, `theme-green`, `theme-blue`, `theme-orange`, `theme-purple`, `theme-red`, `theme-cyan-btn`, `theme-cyan-btn-hover` (e.g., `text-theme-cyan`, `bg-theme-cyan/15`, `border-theme-green/30`).
  - **Semantic UI Tokens**: `primary`, `primary-foreground`, `foreground`, `background`, `card`, `popover`, `muted`, `muted-foreground`, `accent`, `border`, `input`, `destructive` (e.g., `bg-card/50`, `border-border/40`, `text-destructive`).
  - **Dynamic Palette Token Namespace**: Use `--accent-*-raw`, `--accent-*-dot`, and `--accent-*-badge-*` (defined in `palette.css`). Avoid `--color-*-dot` to prevent collisions with Tailwind v4's internal `--color-*` engine.
  - **Color Audit Check**: Before finalizing UI changes, verify no default Tailwind palette scales were introduced:
    ```bash
    git diff | grep -E '\b(emerald|cyan|amber|rose|violet|indigo|sky|blue|red|green|yellow|slate|zinc|gray)-[0-9]{2,3}\b'
    ```

## 2. Responsive Layout & Fluid Design Invariant
- **Full Viewport Range**: Minimum supported viewport is 360px phones (`phone-compact`) up to 4K ultrawide desktop monitors with zero horizontal overflow regressions.
- **Container Queries Over Window Breakpoints in Widgets**: Feature cards and panels (`SpendingBreakdownCard`, `AnalyticsVisualizer`, `GoalAllocationsDonut`, etc.) reside inside the main content column next to the 256px sidebar. Never rely solely on screen media queries (`md:`, `xl:`) for internal card layout, which overflow when sidebar width reduces column space. Always use Tailwind CSS `@container` and container query breakpoints (`@xs:`, `@sm:`, `@md:`, `@lg:`, `@xl:`).
- **Chart Containment**: Recharts responsive containers inside flex/grid items must have `min-w-0` on their immediate wrappers to prevent SVG layout engines from measuring and retaining parent overflow dimensions.
- **Numerical Data & Amounts**: All financial monetary values, rates, and counts in tables and summary cards must use `tabular-nums` for alignment stability and preventing jitter or text overflow.
- **Dialog Viewport Clamping**: Dialogs and alert dialogs must have `max-h-[calc(100dvh-2rem)] overflow-y-auto` to prevent clipping on short or landscape mobile screens.
- **Responsive Topbar & Shell**: Navigation switches adaptively between the persistent desktop `Sidebar` (>=1024px) and the accessible `MobileNavDrawer` sheet (<1024px). Mobile search expands in-place without displacing navigation actions.
- **Zero Unintentional Horizontal Scroll**: Form controls, button strips, and filter bars must use `flex-wrap` and min-w clamping (`w-[min(...,calc(100vw-1rem))]`) to prevent expanding document `scrollWidth` and triggering mobile layout scaling.

## 3. Component Standards & Architecture
- **Dependency Rule**: `features/*` may import from `components/`, `layout/`, `lib/`, `data/`, `state/`, and `i18n/`. `components/*` must never import from `features/*`. Cross-feature reusable widgets belong in `components/shared/`.
- **Repository Pattern**: State contexts communicate with `FinanceRepository` (`httpRepository` in browser via Vite API middleware backed by SQLite, or `inMemoryRepository`).
- **Modularity & Sizing**: Decompose monolithic components or dialogs exceeding ~300 lines into focused subcomponents (e.g. separating chart visualizers, sliders, or selector rows).
- **Pragmatic DRY**: Keep distinct domain dialogs separate when validation or business constraints differ (e.g., `DeleteTypeDialog` vs. `DeleteMethodDialog`); avoid leaky generic wrappers.
- **System Entity Protection**: Never render destructive actions for system records (`transfer`, `cash`, `credit-card`). Require reassigning transactions before completing deletion of in-use entities.
- **Primitive UI Components (shadcn/ui & Radix UI)**: Never rebuild standard interactive UI patterns from scratch using raw HTML tags (`<button>`, `<input>`, `<select>`, custom modal overlays, custom checkboxes/switches). Always compose primitives from `src/app/components/primitives/` (`Button`, `Input`, `Dialog`, `AlertDialog`, `Select`, `Switch`, `Tabs`, `Card`, `Tooltip`, etc.) to guarantee accessibility, focus management, keyboard navigation, and design system cohesion.

## 4. Notifications & User Feedback
- **Unified Notification Architecture**: All user feedback is centralized in `NotificationsContext` and consumed via `useNotify()` or `useNotifications()`. Never invoke third-party toast libraries directly inside components.
- **Three Core Channels**:
  - **Toasts (Sonner)**: Immediate, temporary operational feedback (success, error, undo).
  - **Alerts (Bell & Dashboard Smart Insights)**: Automated financial detection (budget threshold warnings/critical, overspending streaks, spikes, upcoming statement obligations, negative cash flow, offline system state) derived via `useFinancialAlerts()`.
  - **Activity Log**: Persistent 30-day operation log displayed in the Notification Center's Activity tab with unread tracking.
- **Anti-Spam Operation Policy**:
  - **Silent**: In-page interactive adjustments (sliders, reordering, view toggles, currency scope filters) must never trigger toasts.
  - **Success (`notify.success` / `notify.successWhen`)**: Confirms entity creation, editing, or state changes where dialogs close or navigation occurs. For async mutations, use `notify.successWhen(promise, ...)` so confirmation only shows upon successful server persistence.
  - **Undoable (`notify.undoable`)**: **MANDATORY for all deletions and exclusions** (deleting a transaction, canceling/deleting recurring rules, deleting an account, deleting a goal category). Provide an explicit `onUndo` callback that restores the removed entity immediately.
  - **Validation (`notify.validation`)**: Ephemeral warning/error toasts for blocked forms or allocation errors. Never logged to the persistent activity log.
  - **Save & Sync Failures (`reportSyncError`)**: Any repository persistence failure must be reported through `reportSyncError`, triggering debounced error notifications and circuit-broken workspace resynchronization without crashing or silently swallowing errors (`.catch(() => {})` is forbidden).
- **Error Boundaries & Resilient Storage**:
  - Guard rendering at the root and route level using `ErrorBoundary` and `ErrorFallback`.
  - Guard `localStorage` and `sessionStorage` accesses in `try/catch` blocks.
  - Production initial client state must start with clean/empty defaults, never with test fixtures (`SEEDED_*` or `DEV_*`).
- **Single Source of Truth for Financial Alerts**: Both `NotificationCenter` and dashboard `DashboardKpisSection` (`SmartInsightsContent`) must derive active alerts exclusively through `useFinancialAlerts()`.

## 5. Type-Safe Navigation & Bilingual i18n
- **Type-Safe Navigation**: Always use the `PageId` union in `src/app/layout/navigation.ts` for view switching.
- **Internationalization (i18n)**: No hardcoded user-facing strings in UI components. Add all strings symmetrically to `src/app/i18n/locales/en.ts` and `src/app/i18n/locales/pt.ts`. Entities such as transaction types and payment methods are user-editable data with canonical names, not dynamically localized keys.
