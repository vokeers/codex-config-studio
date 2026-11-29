import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import type { AppInfo, AppSettings, SettingsPatch, ThemeMode } from '../../shared/types'

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  backupRetention: 30
}

export class SettingsService {
  private readonly filePath: string
  private settings: AppSettings = { ...DEFAULT_SETTINGS }
  private encryptionAvailable = false

  constructor(private readonly userDataPath: string) {
    this.filePath = join(userDataPath, 'settings.json')
  }

  setEncryptionAvailable(value: boolean): void {
    this.encryptionAvailable = value
  }

  async load(): Promise<AppSettings> {
    try {
      const text = await readFile(this.filePath, 'utf8')
      const parsed = JSON.parse(text) as Partial<AppSettings>
      this.settings = sanitizeSettings({ ...DEFAULT_SETTINGS, ...parsed })
    } catch {
      this.settings = { ...DEFAULT_SETTINGS }
    }
    return { ...this.settings }
  }

  get(): AppSettings {
    return { ...this.settings }
  }

  async update(patch: SettingsPatch): Promise<AppSettings> {
    const next: AppSettings = { ...this.settings }
    if (patch.theme !== undefined) next.theme = patch.theme
    if (patch.backupRetention !== undefined) next.backupRetention = patch.backupRetention
    if (patch.codexHomeOverride !== undefined) {
      if (patch.codexHomeOverride === null || patch.codexHomeOverride.trim() === '') {
        delete next.codexHomeOverride
      } else {
        const target = patch.codexHomeOverride.trim()
        if (!(await isDirectory(target))) {
          throw new Error(`CODEX_HOME 目录不存在：${target}`)
        }
        next.codexHomeOverride = target
      }
    }
    this.settings = sanitizeSettings(next)
    await mkdir(this.userDataPath, { recursive: true })
    await writeFile(this.filePath, JSON.stringify(this.settings, null, 2), 'utf8')
    return { ...this.settings }
  }

  getDefaultCodexHome(): string {
    return process.env.CODEX_HOME?.trim() || join(homedir(), '.codex')
  }

  getCodexHome(): string {
    return this.settings.codexHomeOverride || this.getDefaultCodexHome()
  }

  getAppInfo(): AppInfo {
    return {
      version: app.getVersion(),
      electron: process.versions.electron ?? '',
      chrome: process.versions.chrome ?? '',
      node: process.versions.node ?? '',
      platform: process.platform,
      userDataPath: this.userDataPath,
      defaultCodexHome: this.getDefaultCodexHome(),
      codexHomeOverride: this.settings.codexHomeOverride,
      encryptionAvailable: this.encryptionAvailable
    }
  }
}

function sanitizeSettings(settings: AppSettings): AppSettings {
  const theme: ThemeMode =
    settings.theme === 'light' || settings.theme === 'dark' || settings.theme === 'system'
      ? settings.theme
      : 'system'
  const backupRetention = Number.isFinite(settings.backupRetention)
    ? Math.max(1, Math.min(200, Math.floor(settings.backupRetention)))
    : DEFAULT_SETTINGS.backupRetention
  const result: AppSettings = { theme, backupRetention }
  if (settings.codexHomeOverride && settings.codexHomeOverride.trim() !== '') {
    result.codexHomeOverride = settings.codexHomeOverride.trim()
  }
  return result
}

async function isDirectory(path: string): Promise<boolean> {
  if (!existsSync(path)) return false
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}
