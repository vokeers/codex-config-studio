import { useEffect, useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Descriptions,
  InputNumber,
  Segmented,
  Space,
  Tag,
  Typography
} from 'antd'
import {
  FolderOpenOutlined,
  ReloadOutlined,
  SettingOutlined
} from '@ant-design/icons'
import { api, errorMessage } from '../lib/api'
import { shortPath } from '../lib/format'
import { useAppData } from '../state/AppProvider'
import { PageHeader } from '../components/PageHeader'

export function SettingsPage() {
  const { snapshot, settings, updateTheme, updateSettings } = useAppData()
  const { message } = AntApp.useApp()
  const [retention, setRetention] = useState(settings.backupRetention)
  const [savingRetention, setSavingRetention] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setRetention(settings.backupRetention)
  }, [settings.backupRetention])

  if (!snapshot) return null

  const chooseHome = async (): Promise<void> => {
    const path = await api.pickCodexHome()
    if (!path) return
    setBusy(true)
    try {
      await updateSettings({ codexHomeOverride: path })
      message.success('CODEX_HOME 已更新')
    } catch (error) {
      message.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const resetHome = async (): Promise<void> => {
    setBusy(true)
    try {
      await updateSettings({ codexHomeOverride: null })
      message.success('已恢复默认 CODEX_HOME')
    } catch (error) {
      message.error(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const saveRetention = async (): Promise<void> => {
    setSavingRetention(true)
    try {
      await updateSettings({ backupRetention: retention })
      message.success('备份保留策略已保存')
    } catch (error) {
      message.error(errorMessage(error))
    } finally {
      setSavingRetention(false)
    }
  }

  return (
    <Space orientation="vertical" size={18} style={{ width: '100%' }}>
      <PageHeader
        title="设置"
        description="CODEX_HOME、主题、备份保留与安全说明"
      />

      <Card className="panel-card" title="CODEX_HOME">
        <Space orientation="vertical" size={14} style={{ width: '100%' }}>
          <Descriptions column={1} size="small">
            <Descriptions.Item label="当前目录">
              <Space>
                <Typography.Text copyable className="mono">
                  {snapshot.codexHome}
                </Typography.Text>
                <Button
                  size="small"
                  icon={<FolderOpenOutlined />}
                  onClick={() => void api.openPath(snapshot.codexHome)}
                >
                  打开
                </Button>
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label="默认目录">
              <Typography.Text type="secondary" className="mono">
                {snapshot.app.defaultCodexHome}
              </Typography.Text>
            </Descriptions.Item>
            <Descriptions.Item label="当前来源">
              {settings.codexHomeOverride ? (
                <Tag color="blue">设置覆盖</Tag>
              ) : (
                <Tag>CODEX_HOME 环境变量 / ~/.codex</Tag>
              )}
            </Descriptions.Item>
          </Descriptions>
          <Space wrap>
            <Button onClick={() => void chooseHome()} loading={busy}>
              选择目录
            </Button>
            <Button onClick={() => void resetHome()} loading={busy} disabled={!settings.codexHomeOverride}>
              恢复默认
            </Button>
            <Button
              icon={<ReloadOutlined />}
              onClick={() => {
                void api
                  .checkCodexProcess()
                  .then((status) => {
                    message.info(
                      status.running
                        ? `Codex 正在运行：${status.processes.length} 个进程`
                        : '未检测到 Codex 进程'
                    )
                  })
                  .catch((error) => {
                    message.error(errorMessage(error))
                  })
              }}
            >
              检测 Codex 进程
            </Button>
          </Space>
          <Alert
            type="info"
            showIcon
            title="测试模式"
            description="选择另一个 CODEX_HOME 可以安全地试用本工具，不会修改默认 ~/.codex。测试完成后切回默认目录即可。"
          />
        </Space>
      </Card>

      <Card className="panel-card" title="外观">
        <Space orientation="vertical" size={12}>
          <Typography.Text type="secondary">主题</Typography.Text>
          <Segmented
            value={settings.theme}
            onChange={(value) => void updateTheme(value as 'system' | 'light' | 'dark')}
            options={[
              { label: '跟随系统', value: 'system' },
              { label: '浅色', value: 'light' },
              { label: '深色', value: 'dark' }
            ]}
          />
        </Space>
      </Card>

      <Card className="panel-card" title="备份">
        <Space orientation="vertical" size={14} style={{ width: '100%' }}>
          <Space wrap>
            <Typography.Text>最多保留</Typography.Text>
            <InputNumber
              min={1}
              max={200}
              value={retention}
              onChange={(value) => setRetention(value ?? 30)}
            />
            <Typography.Text>个备份</Typography.Text>
            <Button type="primary" onClick={() => void saveRetention()} loading={savingRetention}>
              保存
            </Button>
          </Space>
          <Descriptions column={1} size="small">
            <Descriptions.Item label="应用数据目录">
              <Space>
                <Typography.Text copyable className="mono">
                  {snapshot.app.userDataPath}
                </Typography.Text>
                <Button
                  size="small"
                  icon={<FolderOpenOutlined />}
                  onClick={() => void api.openPath(snapshot.app.userDataPath)}
                >
                  打开
                </Button>
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label="备份目录">
              <Typography.Text type="secondary" className="mono">
                {snapshot.app.userDataPath}\backups
              </Typography.Text>
            </Descriptions.Item>
          </Descriptions>
          <Alert
            type="warning"
            showIcon
            title="备份包含明文 API Key"
            description="备份是 config.toml 的原始副本，不会脱敏。请妥善保管应用数据目录，不要分享备份文件。"
          />
        </Space>
      </Card>

      <Card className="panel-card" title="关于与安全">
        <Space orientation="vertical" size={14} style={{ width: '100%' }}>
          <Descriptions column={2} size="small">
            <Descriptions.Item label="版本">{snapshot.app.version}</Descriptions.Item>
            <Descriptions.Item label="平台">{snapshot.app.platform}</Descriptions.Item>
            <Descriptions.Item label="Electron">{snapshot.app.electron}</Descriptions.Item>
            <Descriptions.Item label="Node">{snapshot.app.node}</Descriptions.Item>
            <Descriptions.Item label="Chrome">{snapshot.app.chrome}</Descriptions.Item>
            <Descriptions.Item label="快照加密">
              <Tag color={snapshot.app.encryptionAvailable ? 'green' : 'red'}>
                {snapshot.app.encryptionAvailable ? 'Windows DPAPI 可用' : '不可用，快照为明文'}
              </Tag>
            </Descriptions.Item>
          </Descriptions>
          <Alert
            type="info"
            showIcon
            icon={<SettingOutlined />}
            title="安全策略"
            description={
              <ul className="security-list">
                <li>供应商 Token 默认只显示掩码；编辑时留空表示保持不变。</li>
                <li>写 config.toml 前检测 Codex 进程，运行中会拦截并要求退出。</li>
                <li>每次写入自动备份，并在写入前校验文件哈希，防止覆盖外部修改。</li>
                <li>原始编辑器显示明文需要二次确认；保存前必须预览差异。</li>
                <li>仅修改目标段落，插件、MCP、项目等无关配置逐字节保留。</li>
              </ul>
            }
          />
          <Typography.Text type="secondary">
            当前配置文件：<code>{shortPath(snapshot.configPath, 20, 30)}</code>
          </Typography.Text>
        </Space>
      </Card>
    </Space>
  )
}
