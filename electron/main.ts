import { app, BrowserWindow, shell, ipcMain, nativeTheme } from 'electron';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DEV_DATABASE_FILENAME, PROD_DATABASE_FILENAME } from '../src/db/client';
import type { SeedMode } from '../src/db/seedDatabase';
import { startServer } from './server';

// On Linux Wayland (e.g. GNOME), ensure client-side window decorations (title bar / controls) are enabled
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-features', 'WaylandWindowDecorations');
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
}

let mainWindow: BrowserWindow | null = null;

interface EmbeddedServerHandle {
  port: number;
  close: () => void;
}

let activeServerHandle: EmbeddedServerHandle | null = null;

let currentThemePreference: 'system' | 'light' | 'dark' = 'system';

function detectSystemTheme(): 'dark' | 'light' {
  if (nativeTheme.shouldUseDarkColors) {
    return 'dark';
  }

  // On Linux (GNOME/Ubuntu), theme changes or portals may not automatically
  // reflect in Chromium's nativeTheme. Query gsettings as a fallback.
  if (process.platform === 'linux') {
    try {
      const colorSchemeRes = spawnSync('gsettings', ['get', 'org.gnome.desktop.interface', 'color-scheme'], {
        encoding: 'utf-8',
        timeout: 1000,
      });

      if (colorSchemeRes.status === 0 && colorSchemeRes.stdout) {
        const colorScheme = colorSchemeRes.stdout.trim().replace(/['"]/g, '');
        if (colorScheme === 'prefer-dark') {
          return 'dark';
        }
        if (colorScheme === 'prefer-light') {
          return 'light';
        }
      } else if (colorSchemeRes.error) {
        // eslint-disable-next-line no-console
        console.warn('gsettings color-scheme query failed:', colorSchemeRes.error.message);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('Failed to query GNOME color-scheme via gsettings:', err instanceof Error ? err.message : String(err));
    }

    try {
      const gtkThemeRes = spawnSync('gsettings', ['get', 'org.gnome.desktop.interface', 'gtk-theme'], {
        encoding: 'utf-8',
        timeout: 1000,
      });

      if (gtkThemeRes.status === 0 && gtkThemeRes.stdout) {
        const gtkTheme = gtkThemeRes.stdout.trim().replace(/['"]/g, '').toLowerCase();
        if (gtkTheme.includes('dark')) {
          return 'dark';
        }
      } else if (gtkThemeRes.error) {
        // eslint-disable-next-line no-console
        console.warn('gsettings gtk-theme query failed:', gtkThemeRes.error.message);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('Failed to query GNOME gtk-theme via gsettings:', err instanceof Error ? err.message : String(err));
    }
  }

  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
}

function broadcastThemeChange(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (currentThemePreference !== 'system') {
      return;
    }
    const currentTheme = detectSystemTheme();
    mainWindow.webContents.send('system-theme-updated', currentTheme);
    mainWindow.setBackgroundColor(currentTheme === 'dark' ? '#07090e' : '#f8fafc');
  }
}

function getDistDir(): string {
  const direct = path.resolve(__dirname, '../dist');
  if (fs.existsSync(direct)) {
    return direct;
  }
  const appPath = path.join(process.resourcesPath ?? '', 'app', 'dist');
  if (fs.existsSync(appPath)) {
    return appPath;
  }
  return direct;
}

function resolveMode(): SeedMode {
  if (process.env.SEED_MODE === 'production' || process.env.SEED_MODE === 'development') {
    return process.env.SEED_MODE;
  }
  if (process.env.NODE_ENV === 'production') {
    return 'production';
  }
  // When running unpackaged (e.g. `pnpm electron:dev`), default strictly to development
  if (!app.isPackaged) {
    return 'development';
  }
  return 'production';
}

function getDatabasePath(mode: SeedMode): string {
  if (process.env.DATABASE_PATH) {
    return process.env.DATABASE_PATH;
  }
  if (mode === 'development') {
    if (process.env.DEV_DATABASE_PATH) {
      return process.env.DEV_DATABASE_PATH;
    }
    return path.resolve(process.cwd(), 'data', DEV_DATABASE_FILENAME);
  }

  // Production mode
  if (process.env.PROD_DATABASE_PATH) {
    return process.env.PROD_DATABASE_PATH;
  }
  if (!app.isPackaged) {
    return path.resolve(process.cwd(), 'data', PROD_DATABASE_FILENAME);
  }
  const userDir = path.join(app.getPath('userData'), 'data');
  if (!fs.existsSync(userDir)) {
    fs.mkdirSync(userDir, { recursive: true });
  }
  return path.join(userDir, PROD_DATABASE_FILENAME);
}

export interface DesktopPreferences {
  theme?: 'system' | 'light' | 'dark';
  locale?: string;
  currency?: string;
  includePrereleases?: boolean;
}

const DEFAULT_DESKTOP_PORT = 24180;

const VALID_THEME_SOURCES = new Set<'system' | 'light' | 'dark'>(['system', 'light', 'dark']);

function parseThemeSource(value: unknown): 'system' | 'light' | 'dark' {
  if (typeof value === 'string' && VALID_THEME_SOURCES.has(value as 'system' | 'light' | 'dark')) {
    return value as 'system' | 'light' | 'dark';
  }
  return 'system';
}

function isValidExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isTrustedIpcSender(event: Electron.IpcMainInvokeEvent): boolean {
  if (!activeServerHandle) return false;
  const senderUrl = event.senderFrame?.url;
  if (!senderUrl) return false;
  try {
    const parsed = new URL(senderUrl);
    return parsed.origin === `http://127.0.0.1:${activeServerHandle.port}`;
  } catch {
    return false;
  }
}

function getPreferencesFilePath(): string {
  return path.join(app.getPath('userData'), 'preferences.json');
}

function loadDesktopPreferences(): DesktopPreferences {
  try {
    const file = getPreferencesFilePath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as unknown;
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        return {
          ...(record.theme !== undefined ? { theme: parseThemeSource(record.theme) } : {}),
          ...(typeof record.locale === 'string' ? { locale: record.locale } : {}),
          ...(typeof record.currency === 'string' ? { currency: record.currency } : {}),
          ...(typeof record.includePrereleases === 'boolean'
            ? { includePrereleases: record.includePrereleases }
            : {}),
        };
      }
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('Failed to load desktop preferences from disk:', err);
  }
  return {};
}

function saveDesktopPreferences(prefs: Partial<DesktopPreferences>): void {
  try {
    const file = getPreferencesFilePath();
    const existing = loadDesktopPreferences();
    const merged = { ...existing, ...prefs };
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(file, JSON.stringify(merged, null, 2), 'utf-8');
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('Failed to save desktop preferences to disk:', err);
  }
}

function setupLoggingDirectory(): void {
  if (process.env.LOG_DIR || process.env.LOG_FILE_PATH) {
    return;
  }
  const logDir = app.isPackaged ? path.join(app.getPath('userData'), 'logs') : path.resolve(process.cwd(), 'logs');
  process.env.LOG_DIR = logDir;
}

function startEmbeddedServer(dbPath: string, mode: SeedMode): Promise<EmbeddedServerHandle> {
  const distDir = getDistDir();
  const targetPort = process.env.PORT ? parseInt(process.env.PORT, 10) : DEFAULT_DESKTOP_PORT;

  return startServer({
    dbPath,
    mode,
    distDir,
    port: targetPort,
  }).then(({ port, close }) => ({
    port,
    close,
  }));
}

async function createWindow(port: number): Promise<void> {
  const preloadPath = path.join(__dirname, 'preload.cjs');
  const prefs = loadDesktopPreferences();
  currentThemePreference = parseThemeSource(prefs.theme);
  nativeTheme.themeSource = currentThemePreference;
  const effectiveTheme = currentThemePreference === 'system' ? detectSystemTheme() : currentThemePreference;
  const allowedOrigin = `http://127.0.0.1:${port}`;

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: effectiveTheme === 'dark' ? '#07090e' : '#f8fafc',
    title: 'Finance Tracker',
    frame: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  mainWindow.on('maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window-maximized-state', true);
    }
  });

  mainWindow.on('unmaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window-maximized-state', false);
    }
  });

  mainWindow.on('focus', () => {
    if (currentThemePreference === 'system') {
      broadcastThemeChange();
    }
  });

  // Intercept Ctrl+Q / Cmd+Q to prompt for quit confirmation in the UI,
  // and disable Ctrl+W / Cmd+W since the app runs in a single window.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.control || input.meta) && !input.alt && !input.shift) {
      const key = input.key.toLowerCase();
      if (key === 'q') {
        event.preventDefault();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('confirm-quit-requested');
        }
      } else if (key === 'w') {
        event.preventDefault();
      }
    }
  });

  // Restrict top-level navigation to the embedded loopback origin
  mainWindow.webContents.on('will-navigate', (event, url) => {
    try {
      const parsed = new URL(url);
      if (parsed.origin === allowedOrigin) {
        return;
      }
      event.preventDefault();
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        void shell.openExternal(url);
      }
    } catch {
      event.preventDefault();
    }
  });

  // Open external links in user's default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isValidExternalHttpUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  await mainWindow.loadURL(allowedOrigin);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Window control IPC handlers
ipcMain.handle('window-minimize', event => {
  if (!isTrustedIpcSender(event)) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.minimize();
  }
});

ipcMain.handle('window-maximize', event => {
  if (!isTrustedIpcSender(event)) return false;
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    return false;
  }
  mainWindow.maximize();
  return true;
});

ipcMain.handle('window-close', event => {
  if (!isTrustedIpcSender(event)) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.close();
  }
});

ipcMain.handle('app-quit', event => {
  if (!isTrustedIpcSender(event)) return;
  app.quit();
});

ipcMain.handle('window-is-maximized', event => {
  if (!isTrustedIpcSender(event)) return false;
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMaximized() : false;
});

// Theme detection & synchronization IPC handlers
ipcMain.handle('get-system-theme', event => {
  if (!isTrustedIpcSender(event)) return 'dark';
  return detectSystemTheme();
});

ipcMain.handle('set-theme-source', (event, source: unknown) => {
  if (!isTrustedIpcSender(event)) return detectSystemTheme();
  const safeSource = parseThemeSource(source);
  currentThemePreference = safeSource;
  saveDesktopPreferences({ theme: safeSource });
  nativeTheme.themeSource = safeSource;
  const effective = safeSource === 'system' ? detectSystemTheme() : safeSource;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBackgroundColor(effective === 'dark' ? '#07090e' : '#f8fafc');
  }
  return effective;
});

ipcMain.handle('get-desktop-preferences', event => {
  if (!isTrustedIpcSender(event)) return {};
  return loadDesktopPreferences();
});

ipcMain.handle('set-desktop-preference', (event, key: string, value: unknown) => {
  if (!isTrustedIpcSender(event)) return;
  if (key === 'locale' && typeof value === 'string') {
    saveDesktopPreferences({ locale: value });
  } else if (key === 'currency' && typeof value === 'string') {
    saveDesktopPreferences({ currency: value });
  } else if (key === 'theme' && VALID_THEME_SOURCES.has(value as 'system' | 'light' | 'dark')) {
    saveDesktopPreferences({ theme: value as 'system' | 'light' | 'dark' });
  } else if (key === 'includePrereleases' && typeof value === 'boolean') {
    saveDesktopPreferences({ includePrereleases: value });
  }
});

nativeTheme.on('updated', () => {
  if (currentThemePreference === 'system') {
    broadcastThemeChange();
  }
});

const singleInstanceLock = app.requestSingleInstanceLock();

if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  app
    .whenReady()
    .then(async () => {
      setupLoggingDirectory();
      const mode = resolveMode();
      const dbPath = getDatabasePath(mode);
      activeServerHandle = await startEmbeddedServer(dbPath, mode);
      await createWindow(activeServerHandle.port);

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0 && activeServerHandle) {
          void createWindow(activeServerHandle.port);
        }
      });
    })
    .catch(err => {
      // eslint-disable-next-line no-console
      console.error('Failed to initialize Electron application:', err);
      app.quit();
    });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    if (activeServerHandle) {
      activeServerHandle.close();
      activeServerHandle = null;
    }
  });
}
