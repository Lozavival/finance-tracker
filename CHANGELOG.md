# Changelog

All notable user-facing changes to this project will be documented in this file.

## [1.0.0-beta.2]

### Added

- **Recurring Transaction Edit Scopes**: Choose between *only this*, *this and future*, or *all* occurrences when editing a recurring transaction. Bulk edits are undoable and preserve prior per-occurrence overrides and deleted gaps.
- **Edit Active Recurring Rules**: Edit active rules directly from the Recurring Rules dialog with *this and future* or *all* scope options, returning cleanly to the rules list afterward.
- **Multi-Frequency Recurring Rules**: Support daily, weekly, monthly, and yearly cadences with custom intervals (`1–99`), projected over a 24-month horizon (up to 732 occurrences).
- **Recurring Rule End Date**: Stop recurring rules on an inclusive chosen end date (`On date`), with validation requiring the end date to be on or after the start date and clean cancellation if a *this and future* edit moves past it.
- **Day/Month Date Autofill**: Type only the day and month into any date field and press `Enter`, `Tab`, or leave the field to automatically fill in the current year while keeping full custom year entry and calendar/range validation intact.
- **Inline Searchable Selectors**: Converted category, account, payment method, transfer account, and deletion reassignment dropdowns into inline searchable combobox inputs with accent-insensitive filtering, prefix-first ranking, first-match highlighting, and `Enter`/`Tab`/click confirmation (`Escape` or unconfirmed blur reverts).

### Changed

- **Recurring Rules Dialog**: Separated active and inactive (canceled or naturally ended) rules into distinct sections with the inactive section collapsed by default, added `Ended` and `Canceled` badges inside the inactive section, kept **Edit** available on naturally ended rules (hiding **Stop recurrence**), and simplified rule card layout.

### Fixed

- **Notification Toasts Over Dialogs**: Rendered notification toasts above open dialogs so alerts and Undo buttons remain clickable without dismissing the dialog.
- **Transaction Table Search Accented Input**: Preserved accented characters typed via dead keys or IME composition in the Transactions search bar by keeping local synchronous draft state while syncing with URL query parameters.

## [1.0.0-beta.1] - 2026-12-13

First beta release of **Finance Tracker**, a personal finance and cash flow dashboard available on both web and Electron desktop (Linux and Windows).

### Added

- **Dashboard & Analytics**: Executive KPI cards with sparklines, interactive revenue area chart (`7D`, `1M`, `1Y`), spending-by-category breakdown, and recent transactions ledger.
- **Transactions, Installments & Recurring Rules**: Full lifecycle for income, expenses, linked dual-leg account transfers, cent-exact installment splitting (up to 48 months), recurring transaction rules, optional expense payment methods, and comprehensive multi-criteria filtering.
- **Accounts & Cash Flow Forecasting**: Multi-account and multi-currency pockets (`USD`, `BRL`) with daily balance projections across selectable horizons and negative balance indicators.
- **Credit Card Statement Engine**: Automated billing cycle tracking, closing/due dates, statement statuses, credit limit utilization card, and upcoming bill settlements.
- **Goals & Budget Management**: Monthly budget overview, interactive allocation sliders, goal visualizations, and dynamic transaction type-to-goal mapping.
- **Desktop Packaging & Updates**: Electron desktop application for Linux (`.AppImage`, `.deb`) and Windows (NSIS, portable) with custom window controls, theme sync, quit confirmation (`Ctrl+Q`), and GitHub Release update checker.
- **Localization & Accessibility**: Bilingual support (`en` / `pt`), collapsible desktop sidebar (`Ctrl+B`), keyboard shortcuts reference dialog, global search, and unified notification center.
- **Persistence & Security**: Local SQLite database via Drizzle ORM and `better-sqlite3` with FTS5 search triggers, isolated dev/prod databases, and dev-only workspace reset/fixtures.
- **CI/CD & Documentation**: GitHub Actions CD pipeline for automated tagging, cross-platform Electron packaging, and GitHub Releases, plus documentation suite under `docs/`.

### Fixed

- Disabled implicit publish and skipped native `better-sqlite3` rebuild during Electron packaging builds.
- Standardized dialog validation, installment count guards, comma decimal separators, masked date input with account-opening date guard, and large currency overflow handling.
- Hardened runtime error handling against uncaught errors, UI hangs, and Electron drag-region blocking dialog close buttons.
- Fixed dashboard live trends and initial load scoping, notification unread badge visibility when confirmations are off, and mobile direction toggle responsiveness.
