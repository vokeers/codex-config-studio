import { app, BrowserWindow, Menu, safeStorage, session, shell } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { SettingsService } from './services/app-settings'
import { BackupService } from './services/backup-service'
import { SnapshotService } from './services/snapshot-service'
import { ConfigService } from './services/config-service'
import { registerIpcHandlers } from './ipc'

const isDev = !app.isPackaged
if (isDev) {
  app.commandLine.appendSwitch('remote-debugging-port', '9222')
}

const userDataPath = join(app.getPath('appData'), 'codex-config-studio')
mkdirSync(userDataPath, { recursive: true })
app.setPath('userData', userDataPath)

let mainWindow: BrowserWindow | null = null
let settingsService: SettingsService | null = null

async function bootstrap(): Promise<void> {
  await app.whenReady()
  app.setAppUserModelId('com.codexconfig.studio')

  if (!isDev) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'"
          ]
        }
      })
    })
  }

  const settings = new SettingsService(userDataPath)
  await settings.load()
  settingsService = settings

  const encryptionAvailable = await safeStorage.isAsyncEncryptionAvailable()
  settings.setEncryptionAvailable(encryptionAvailable)

  const backups = new BackupService({
    dir: join(userDataPath, 'backups'),
    appVersion: app.getVersion()
  })
  const encryption = {
    isAvailable: () => encryptionAvailable,
    encrypt: (text: string) => safeStorage.encryptString(text),
    decrypt: (buffer: Buffer) => safeStorage.decryptString(buffer)
  }
  const snapshots = new SnapshotService({
    dir: join(userDataPath, 'snapshots'),
    encryption
  })
  const config = new ConfigService({ settings, backups, snapshots })

  registerIpcHandlers({ config, settings })
  createMenu()
  createWindow()
}

function createWindow(): void {
  if (mainWindow) {
    mainWindow.focus()
    return
  }

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 1060,
    minHeight: 720,
    show: false,
    backgroundColor: '#0f1115',
    title: 'Codex Config Studio',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.on('console-message', (details) => {
    if (details.message.includes('[antd:')) return
    if (details.message.includes('Electron Security Warning')) return
    if (details.level === 'error' || details.level === 'warning') {
      console.log(
        `[renderer:${details.level}] ${details.message} (${details.sourceId}:${details.lineNumber})`
      )
    }
  })

  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    console.error(`[did-fail-load] ${code} ${description} ${url}`)
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function createMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [
        {
          label: '打开 Codex 配置目录',
          click: () => {
            const home = settingsService?.getCodexHome()
            if (home) void shell.openPath(home)
          }
        },
        {
          label: '打开应用数据目录',
          click: () => {
            const info = settingsService?.getAppInfo()
            if (info) void shell.openPath(info.userDataPath)
          }
        },
        { type: 'separator' },
        { role: 'quit', label: '退出' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        ...(isDev
          ? ([{ role: 'toggleDevTools', label: '开发者工具' }] as Electron.MenuItemConstructorOptions[])
          : []),
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' }
      ]
    },
    {
      label: '帮助',
      submenu: [
        {
          label: 'Codex 配置参考',
          click: () => {
            void shell.openExternal('https://developers.openai.com/codex/config-reference')
          }
        },
        {
          label: '关于 Codex Config Studio',
          click: () => {
            if (mainWindow) {
              void import('electron').then(({ dialog }) => {
                void dialog.showMessageBox(mainWindow!, {
                  type: 'info',
                  title: '关于',
                  message: 'Codex Config Studio',
                  detail: `版本 ${app.getVersion()}\n安全的 Codex 供应商、模型目录与配置方案管理工具。`
                })
              })
            }
          }
        }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })

  void bootstrap().catch((error) => {
    console.error('[bootstrap]', error)
    app.quit()
  })
}
