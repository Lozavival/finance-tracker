import {
  type NotificationPreferences,
  type ActivityEntry,
  type AlertState,
  DEFAULT_NOTIFICATION_PREFERENCES,
} from '@/data/notifications';
import { logger } from '@/lib/logger';

const storageLogger = logger.child('Storage');

const PREFS_STORAGE_KEY = 'finance-tracker_notifications_prefs';
const ACTIVITY_STORAGE_KEY = 'finance-tracker_notifications_activity';
const ALERTS_STORAGE_KEY = 'finance-tracker_notifications_alerts';

const VALID_ACTIVITY_LEVELS = new Set(['success', 'info', 'warning', 'error']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function loadStoredPreferences(): NotificationPreferences {
  if (typeof window === 'undefined') return DEFAULT_NOTIFICATION_PREFERENCES;
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_NOTIFICATION_PREFERENCES;
    const parsed = JSON.parse(raw) as unknown;
    if (!isPlainRecord(parsed)) return DEFAULT_NOTIFICATION_PREFERENCES;

    const rawKinds = isPlainRecord(parsed.alertKinds) ? parsed.alertKinds : {};
    const validatedAlertKinds = {
      ...DEFAULT_NOTIFICATION_PREFERENCES.alertKinds,
      ...(typeof rawKinds.budgetWarning === 'boolean' ? { budgetWarning: rawKinds.budgetWarning } : {}),
      ...(typeof rawKinds.budgetCritical === 'boolean' ? { budgetCritical: rawKinds.budgetCritical } : {}),
      ...(typeof rawKinds.budgetStreak === 'boolean' ? { budgetStreak: rawKinds.budgetStreak } : {}),
      ...(typeof rawKinds.spendingSpike === 'boolean' ? { spendingSpike: rawKinds.spendingSpike } : {}),
      ...(typeof rawKinds.upcomingBill === 'boolean' ? { upcomingBill: rawKinds.upcomingBill } : {}),
      ...(typeof rawKinds.deficitWarning === 'boolean' ? { deficitWarning: rawKinds.deficitWarning } : {}),
      ...(typeof rawKinds.savingsMilestone === 'boolean' ? { savingsMilestone: rawKinds.savingsMilestone } : {}),
    };

    return {
      successToasts:
        typeof parsed.successToasts === 'boolean'
          ? parsed.successToasts
          : DEFAULT_NOTIFICATION_PREFERENCES.successToasts,
      budgetWarningPercent:
        typeof parsed.budgetWarningPercent === 'number' &&
        Number.isFinite(parsed.budgetWarningPercent) &&
        parsed.budgetWarningPercent >= 0 &&
        parsed.budgetWarningPercent <= 100
          ? parsed.budgetWarningPercent
          : DEFAULT_NOTIFICATION_PREFERENCES.budgetWarningPercent,
      alertKinds: validatedAlertKinds,
    };
  } catch (err) {
    storageLogger.warn('Failed to load notification preferences from localStorage:', err);
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
}

export function saveStoredPreferences(prefs: NotificationPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch (err) {
    storageLogger.warn('Failed to save notification preferences to localStorage:', err);
  }
}

function isValidActivityEntry(entry: unknown): entry is ActivityEntry {
  if (!isPlainRecord(entry)) return false;
  if (typeof entry.id !== 'string' || !entry.id) return false;
  if (typeof entry.level !== 'string' || !VALID_ACTIVITY_LEVELS.has(entry.level)) return false;
  if (typeof entry.messageKey !== 'string' || !entry.messageKey) return false;
  if (typeof entry.createdAt !== 'string' || Number.isNaN(new Date(entry.createdAt).getTime())) return false;
  if (entry.readAt !== undefined && typeof entry.readAt !== 'string') return false;
  if (entry.params !== undefined && !isPlainRecord(entry.params)) return false;
  return true;
}

export function loadStoredActivity(): ActivityEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ACTIVITY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(isValidActivityEntry);
    }
    return [];
  } catch (err) {
    storageLogger.warn('Failed to load notification activity from localStorage:', err);
    return [];
  }
}

export function saveStoredActivity(activity: ActivityEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify(activity));
  } catch (err) {
    storageLogger.warn('Failed to save notification activity to localStorage:', err);
  }
}

function isValidAlertState(state: unknown): state is AlertState {
  if (!isPlainRecord(state)) return false;
  if (typeof state.firstSeenAt !== 'string' || Number.isNaN(new Date(state.firstSeenAt).getTime())) return false;
  if (state.readAt !== undefined && typeof state.readAt !== 'string') return false;
  if (state.dismissedAt !== undefined && typeof state.dismissedAt !== 'string') return false;
  return true;
}

export function loadStoredAlertState(): Record<string, AlertState> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ALERTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (isPlainRecord(parsed)) {
      const sanitized: Record<string, AlertState> = {};
      for (const [key, value] of Object.entries(parsed)) {
        if (isValidAlertState(value)) {
          sanitized[key] = value;
        }
      }
      return sanitized;
    }
    return {};
  } catch (err) {
    storageLogger.warn('Failed to load alert state from localStorage:', err);
    return {};
  }
}

export function saveStoredAlertState(state: Record<string, AlertState>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    storageLogger.warn('Failed to save alert state to localStorage:', err);
  }
}
