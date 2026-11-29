import { useEffect, useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Empty,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Typography
} from 'antd'
import { DeleteOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons'
import type { PluginRecord, ProjectRecord } from '@shared/types'
import { api } from '../lib/api'
import { useAppData } from '../state/AppProvider'
import { PageHeader } from '../components/PageHeader'

export function PluginsProjectsPage() {
  const { snapshot, runMutation } = useAppData()
  const { message } = AntApp.useApp()
  const [tab, setTab] = useState('plugins')
  const [pluginModalOpen, setPluginModalOpen] = useState(false)
  const [newPluginId, setNewPluginId] = useState('')
  const [newPluginEnabled, setNewPluginEnabled] = useState(true)
  const [projectModalOpen, setProjectModalOpen] = useState(false)
  const [newProjectPath, setNewProjectPath] = useState('')
  const [newProjectTrust, setNewProjectTrust] = useState<'trusted' | 'untrusted'>('trusted')
  const [desktop, setDesktop] = useState<Record<string, unknown>>({})
  const [desktopSaving, setDesktopSaving] = useState(false)

  useEffect(() => {
    if (snapshot) setDesktop({ ...snapshot.extra.desktop })
  }, [snapshot?.loadedAt])

  if (!snapshot) return null

  const togglePlugin = async (plugin: PluginRecord, enabled: boolean): Promise<void> => {
    const result = await runMutation(
      (options) => api.savePlugin({ id: plugin.id, enabled }, options),
      { expectedConfigHash: snapshot.configHash }
    )
    if (result) message.success(`${enabled ? '已启用' : '已停用'} ${plugin.id}`)
  }

  const addPlugin = async (): Promise<void> => {
    if (!newPluginId.trim()) return
    const result = await runMutation(
      (options) =>
        api.savePlugin({ id: newPluginId.trim(), enabled: newPluginEnabled }, options),
      { expectedConfigHash: snapshot.configHash }
    )
    if (result) {
      message.success('插件配置已保存')
      setPluginModalOpen(false)
      setNewPluginId('')
      setNewPluginEnabled(true)
    }
  }

  const saveProject = async (
    project: Pick<ProjectRecord, 'path' | 'trustLevel'>,
    originalPath?: string
  ): Promise<boolean> => {
    const result = await runMutation(
      (options) =>
        api.saveProject(
          {
            path: project.path,
            trustLevel: project.trustLevel as 'trusted' | 'untrusted',
            originalPath
          },
          options
        ),
      { expectedConfigHash: snapshot.configHash }
    )
    if (!result) return false
    message.success('项目信任已保存')
    return true
  }

  const addProject = async (): Promise<void> => {
    if (!newProjectPath.trim()) return
    const saved = await saveProject({
      path: newProjectPath.trim(),
      trustLevel: newProjectTrust
    })
    if (!saved) return
    setProjectModalOpen(false)
    setNewProjectPath('')
    setNewProjectTrust('trusted')
  }

  const removeProject = async (project: ProjectRecord): Promise<void> => {
    const result = await runMutation(
      (options) => api.deleteProject(project.path, options),
      { expectedConfigHash: snapshot.configHash }
    )
    if (result) message.success('已删除项目信任')
  }

  const saveDesktop = async (): Promise<void> => {
    setDesktopSaving(true)
    const result = await runMutation(
      (options) =>
        api.saveDesktop(
          {
            values: desktop
          },
          options
        ),
      { expectedConfigHash: snapshot.configHash }
    )
    setDesktopSaving(false)
    if (result) message.success('桌面设置已保存')
  }

  const patchDesktop = (key: string, value: unknown): void => {
    setDesktop((current) => ({ ...current, [key]: value }))
  }

  const pluginsTab = (
    <Card className="panel-card" title="插件" extra={<Button icon={<PlusOutlined />} onClick={() => setPluginModalOpen(true)}>添加插件</Button>}>
      {snapshot.extra.plugins.length === 0 ? (
        <Empty description="没有插件配置" />
      ) : (
        <Table<PluginRecord>
          rowKey="id"
          dataSource={snapshot.extra.plugins}
          pagination={false}
          columns={[
            {
              title: '插件 ID',
              dataIndex: 'id',
              render: (value: string) => <Typography.Text className="mono">{value}</Typography.Text>
            },
            {
              title: '状态',
              width: 100,
              render: (_value, record) => (
                <Switch
                  checked={record.enabled}
                  onChange={(checked) => void togglePlugin(record, checked)}
                />
              )
            }
          ]}
        />
      )}
    </Card>
  )

  const projectsTab = (
    <Card className="panel-card" title="项目信任" extra={<Button icon={<PlusOutlined />} onClick={() => setProjectModalOpen(true)}>添加项目</Button>}>
      <Alert
        style={{ marginBottom: 12 }}
        type="info"
        showIcon
        title="trust_level = trusted 时，Codex 会加载该项目的 .codex/config.toml 与项目级规则。"
      />
      {snapshot.extra.projects.length === 0 ? (
        <Empty description="没有项目信任配置" />
      ) : (
        <Table<ProjectRecord>
          rowKey="path"
          dataSource={snapshot.extra.projects}
          pagination={false}
          columns={[
            {
              title: '路径',
              dataIndex: 'path',
              render: (value: string) => <Typography.Text className="mono">{value}</Typography.Text>
            },
            {
              title: '信任级别',
              width: 180,
              render: (_value, record) => (
                <Select
                  value={record.trustLevel}
                  style={{ width: 150 }}
                  onChange={(value) =>
                    void saveProject({ path: record.path, trustLevel: value }, record.path)
                  }
                  options={[
                    { value: 'trusted', label: 'trusted' },
                    { value: 'untrusted', label: 'untrusted' }
                  ]}
                />
              )
            },
            {
              title: '操作',
              width: 100,
              render: (_value, record) => (
                <Popconfirm
                  title="删除项目信任？"
                  onConfirm={() => void removeProject(record)}
                >
                  <Button type="link" danger size="small" icon={<DeleteOutlined />}>
                    删除
                  </Button>
                </Popconfirm>
              )
            }
          ]}
        />
      )}
    </Card>
  )

  const marketplacesTab = (
    <Card className="panel-card" title="插件市场">
      <Alert
        style={{ marginBottom: 12 }}
        type="info"
        showIcon
        title="市场定义只读展示"
        description="如需新增或修改 source / source_type，请使用“原始配置”页面。"
      />
      <Table
        rowKey="id"
        dataSource={snapshot.extra.marketplaces}
        pagination={false}
        columns={[
          { title: '市场 ID', dataIndex: 'id' },
          { title: '类型', dataIndex: 'sourceType', render: (value?: string) => value ?? '-' },
          {
            title: '来源',
            dataIndex: 'source',
            render: (value?: string) => <Typography.Text className="mono">{value ?? '-'}</Typography.Text>
          },
          { title: 'Ref', dataIndex: 'ref', render: (value?: string) => value ?? '-' }
        ]}
      />
    </Card>
  )

  const desktopTab = (
    <Card
      className="panel-card"
      title="桌面设置"
      extra={
        <Button
          type="primary"
          icon={<SaveOutlined />}
          onClick={() => void saveDesktop()}
          loading={desktopSaving}
        >
          保存桌面设置
        </Button>
      }
    >
      <Space orientation="vertical" size={16} style={{ width: '100%', maxWidth: 720 }}>
        <Alert
          type="info"
          showIcon
          title="更新 [desktop] 表"
          description="这里只展示常用字段；其他桌面字段请使用“原始配置”页面修改。"
        />
        <div className="field-block">
          <div className="field-label">会话详情模式</div>
          <Select
            value={desktop.conversationDetailMode as string | undefined}
            onChange={(value) => patchDesktop('conversationDetailMode', value)}
            options={['STEPS_PROSE', 'STEPS', 'PROSE'].map((value) => ({
              value,
              label: value
            }))}
            style={{ maxWidth: 320 }}
          />
        </div>
        <div className="two-col">
          <div className="field-block">
            <div className="field-label">界面字体大小</div>
            <InputNumber
              min={10}
              max={24}
              value={desktop.sansFontSize as number | undefined}
              onChange={(value) => patchDesktop('sansFontSize', value)}
              style={{ width: '100%' }}
            />
          </div>
          <div className="field-block">
            <div className="field-label">代码字体大小</div>
            <InputNumber
              min={10}
              max={24}
              value={desktop.codeFontSize as number | undefined}
              onChange={(value) => patchDesktop('codeFontSize', value)}
              style={{ width: '100%' }}
            />
          </div>
        </div>
        <Space size={24} wrap>
          <Space>
            <Switch
              checked={desktop['ambient-suggestions-enabled'] !== false}
              onChange={(checked) => patchDesktop('ambient-suggestions-enabled', checked)}
            />
            <Typography.Text>显示环境建议</Typography.Text>
          </Space>
          <Space>
            <Switch
              checked={desktop['show-context-window-usage'] !== false}
              onChange={(checked) => patchDesktop('show-context-window-usage', checked)}
            />
            <Typography.Text>显示上下文用量</Typography.Text>
          </Space>
        </Space>
      </Space>
    </Card>
  )

  return (
    <Space orientation="vertical" size={18} style={{ width: '100%' }}>
      <PageHeader
        title="插件与项目"
        description="管理插件开关、项目信任级别、插件市场与常用桌面设置。"
      />
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'plugins', label: `插件（${snapshot.extra.plugins.length}）`, children: pluginsTab },
          { key: 'projects', label: `项目（${snapshot.extra.projects.length}）`, children: projectsTab },
          {
            key: 'marketplaces',
            label: `市场（${snapshot.extra.marketplaces.length}）`,
            children: marketplacesTab
          },
          { key: 'desktop', label: '桌面设置', children: desktopTab }
        ]}
      />

      <Modal
        open={pluginModalOpen}
        title="添加插件配置"
        onCancel={() => setPluginModalOpen(false)}
        onOk={() => void addPlugin()}
        okText="保存"
      >
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <Alert
            type="info"
            showIcon
            title="插件 ID 通常形如 documents@openai-primary-runtime"
            description={'只会写入 [plugins."<id>"] enabled 配置，不会安装插件本身。'}
          />
          <Input
            placeholder="插件 ID"
            value={newPluginId}
            onChange={(event) => setNewPluginId(event.target.value)}
          />
          <Space>
            <Switch checked={newPluginEnabled} onChange={setNewPluginEnabled} />
            <Typography.Text>启用</Typography.Text>
          </Space>
        </Space>
      </Modal>

      <Modal
        open={projectModalOpen}
        title="添加项目信任"
        onCancel={() => setProjectModalOpen(false)}
        onOk={() => void addProject()}
        okText="保存"
      >
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <Alert
            type="warning"
            showIcon
            title="项目路径必须是绝对路径"
            description="trusted 会允许 Codex 加载该项目的 .codex 配置，仅对可信项目使用。"
          />
          <Input
            placeholder="d:\\work2\\my-project"
            value={newProjectPath}
            onChange={(event) => setNewProjectPath(event.target.value)}
          />
          <Select
            value={newProjectTrust}
            onChange={(value) => setNewProjectTrust(value as 'trusted' | 'untrusted')}
            options={[
              { value: 'trusted', label: 'trusted' },
              { value: 'untrusted', label: 'untrusted' }
            ]}
            style={{ width: '100%' }}
          />
        </Space>
      </Modal>
    </Space>
  )
}
