import { useEffect, useMemo, useState } from 'react'
import { App as AntApp, ConfigProvider, Spin, theme as antdTheme, Typography } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import type { AppSettings } from '@shared/types'
import { api, errorMessage } from './lib/api'
import { AppProvider } from './state/AppProvider'
import { AppShell } from './components/AppShell'

export default function AppRoot() {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches
  )

  useEffect(() => {
    let alive = true
    api
      .getSettings()
      .then((value) => {
        if (alive) setSettings(value)
      })
      .catch((error) => {
        if (alive) setLoadError(errorMessage(error))
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener('change', handler)
    return () => media.removeEventListener('change', handler)
  }, [])

  const themeMode = settings?.theme ?? 'system'
  const isDark = themeMode === 'dark' || (themeMode === 'system' && systemDark)

  useEffect(() => {
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light'
  }, [isDark])

  const themeConfig = useMemo(
    () => ({
      algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: {
        colorPrimary: '#16a37a',
        colorInfo: '#16a37a',
        borderRadius: 10,
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif'
      }
    }),
    [isDark]
  )

  if (loadError) {
    return (
      <div className="boot-screen">
        <div className="boot-card boot-error">
          <Typography.Title level={3}>无法连接主进程</Typography.Title>
          <Typography.Paragraph type="secondary">{loadError}</Typography.Paragraph>
          <Typography.Paragraph type="secondary">
            请重新启动 Codex Config Studio。如果问题持续，请查看应用日志。
          </Typography.Paragraph>
        </div>
      </div>
    )
  }

  if (!settings) {
    return (
      <div className="boot-screen">
        <div className="boot-loading">
          <Spin size="large" />
          <span>正在加载配置中心…</span>
        </div>
      </div>
    )
  }

  return (
    <ConfigProvider locale={zhCN} theme={themeConfig}>
      <AntApp>
        <AppProvider settings={settings} onSettingsChange={setSettings}>
          <AppShell />
        </AppProvider>
      </AntApp>
    </ConfigProvider>
  )
}
