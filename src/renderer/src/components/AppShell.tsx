import { useEffect, useMemo, useState } from 'react'
import {
  Badge,
  Button,
  Card,
  Layout,
  Menu,
  Space,
  Spin,
  Tooltip,
  Typography,
  theme as antdTheme
} from 'antd'
import type { MenuProps } from 'antd'
import {
  ApiOutlined,
  AppstoreOutlined,
  CloudServerOutlined,
  CodeOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  DeploymentUnitOutlined,
  FolderOpenOutlined,
  HistoryOutlined,
  MoonOutlined,
  ReloadOutlined,
  SettingOutlined,
  SunOutlined
} from '@ant-design/icons'
import { api } from '../lib/api'
import { shortPath } from '../lib/format'
import { PAGE_INFO, type PageId } from '../navigation'
import { useAppData } from '../state/AppProvider'
import { OverviewPage } from '../pages/OverviewPage'
import { ProvidersPage } from '../pages/ProvidersPage'
import { ModelsPage } from '../pages/ModelsPage'
import { SnapshotsPage } from '../pages/SnapshotsPage'
import { McpPage } from '../pages/McpPage'
import { PluginsProjectsPage } from '../pages/PluginsProjectsPage'
import { BackupsPage } from '../pages/BackupsPage'
import { RawConfigPage } from '../pages/RawConfigPage'
import { SettingsPage } from '../pages/SettingsPage'

const ICONS: Record<PageId, React.ReactNode> = {
  overview: <DashboardOutlined />,
  providers: <CloudServerOutlined />,
  models: <DatabaseOutlined />,
  snapshots: <AppstoreOutlined />,
  mcp: <ApiOutlined />,
  plugins: <DeploymentUnitOutlined />,
  backups: <HistoryOutlined />,
  raw: <CodeOutlined />,
  settings: <SettingOutlined />
}

const MENU_ITEMS: MenuProps['items'] = (Object.keys(PAGE_INFO) as PageId[]).map((key) => ({
  key,
  icon: ICONS[key],
  label: PAGE_INFO[key].title
}))

export function AppShell() {
  const { snapshot, loading, busy, refresh, settings, updateTheme } = useAppData()
  const { token } = antdTheme.useToken()
  const [page, setPage] = useState<PageId>('overview')
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches
  )

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener('change', handler)
    return () => media.removeEventListener('change', handler)
  }, [])

  const isDark =
    settings.theme === 'dark' || (settings.theme === 'system' && systemDark)
  const info = PAGE_INFO[page]

  useEffect(() => {
    const content = document.querySelector('.app-content')
    if (content) content.scrollTop = 0
  }, [page])

  const pageComponent = useMemo(() => {
    switch (page) {
      case 'overview':
        return <OverviewPage onNavigate={setPage} />
      case 'providers':
        return <ProvidersPage />
      case 'models':
        return <ModelsPage />
      case 'snapshots':
        return <SnapshotsPage />
      case 'mcp':
        return <McpPage />
      case 'plugins':
        return <PluginsProjectsPage />
      case 'backups':
        return <BackupsPage />
      case 'raw':
        return <RawConfigPage />
      case 'settings':
        return <SettingsPage />
      default:
        return null
    }
  }, [page])

  return (
    <Layout className="app-shell">
      <Layout.Sider width={238} className="app-sider" theme="dark">
        <div className="brand">
          <div className="brand-mark">{'>_'}</div>
          <div className="brand-text">
            <div className="brand-title">Codex Config Studio</div>
            <div className="brand-subtitle">配置中心</div>
          </div>
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[page]}
          items={MENU_ITEMS}
          onClick={({ key }) => setPage(key as PageId)}
          className="app-menu"
        />
        <div className="sider-footer">
          <div className="sider-status">
            <span className={`status-dot ${snapshot?.codexRunning.running ? 'warn' : 'ok'}`} />
            {snapshot?.codexRunning.running ? 'Codex 运行中' : 'Codex 已退出'}
          </div>
          <div className="sider-model" title={snapshot?.current.model}>
            {snapshot?.current.model || '未选择模型'}
          </div>
          <div className="sider-provider">
            {snapshot?.current.provider || 'openai'} · {snapshot?.providers.length ?? 0} 个供应商
          </div>
        </div>
      </Layout.Sider>

      <Layout>
        <Layout.Header
          className="app-header"
          style={{
            background: token.colorBgContainer,
            borderColor: token.colorBorderSecondary
          }}
        >
          <div className="header-left">
            <div className="header-icon">{ICONS[page]}</div>
            <div>
              <div className="header-title">{info.title}</div>
              <div className="header-subtitle">{info.description}</div>
            </div>
          </div>
          <Space wrap size={10} className="header-actions">
            <Tooltip title={snapshot?.codexHome ?? 'CODEX_HOME'}>
              <Button
                className="path-chip"
                icon={<FolderOpenOutlined />}
                onClick={() => snapshot && void api.openPath(snapshot.codexHome)}
                disabled={!snapshot}
              >
                {shortPath(snapshot?.codexHome, 12, 20)}
              </Button>
            </Tooltip>
            <Badge
              status={snapshot?.codexRunning.running ? 'processing' : 'success'}
              text={snapshot?.codexRunning.running ? 'Codex 运行中' : 'Codex 已退出'}
            />
            {busy > 0 ? <Spin size="small" /> : null}
            <Tooltip title="重新读取配置">
              <Button
                icon={<ReloadOutlined />}
                onClick={() => void refresh()}
                loading={loading}
              />
            </Tooltip>
            <Tooltip title={isDark ? '切换到浅色主题' : '切换到深色主题'}>
              <Button
                icon={isDark ? <SunOutlined /> : <MoonOutlined />}
                onClick={() => void updateTheme(isDark ? 'light' : 'dark')}
              />
            </Tooltip>
          </Space>
        </Layout.Header>

        <Layout.Content className="app-content">
          {!snapshot && loading ? (
            <div className="center-block">
              <Spin size="large" />
            </div>
          ) : !snapshot ? (
            <Card className="panel-card">
              <Space orientation="vertical" size={12}>
                <Typography.Title level={4}>无法读取 Codex 配置</Typography.Title>
                <Typography.Text type="secondary">
                  请检查 CODEX_HOME 是否存在，或点击“设置”指定另一个目录。
                </Typography.Text>
                <Space>
                  <Button type="primary" onClick={() => void refresh()}>
                    重新读取
                  </Button>
                  <Button onClick={() => setPage('settings')}>打开设置</Button>
                </Space>
              </Space>
            </Card>
          ) : (
            pageComponent
          )}
        </Layout.Content>
      </Layout>
    </Layout>
  )
}
