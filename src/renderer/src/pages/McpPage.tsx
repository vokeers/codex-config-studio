import { useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Empty,
  Popconfirm,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography
} from 'antd'
import { ApiOutlined, DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import type { McpServerRecord } from '@shared/types'
import { api } from '../lib/api'
import { useAppData } from '../state/AppProvider'
import { PageHeader } from '../components/PageHeader'
import { McpEditor } from '../components/McpEditor'

export function McpPage() {
  const { snapshot, runMutation } = useAppData()
  const { message } = AntApp.useApp()
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<McpServerRecord | null>(null)

  if (!snapshot) return null

  const openAdd = (): void => {
    setEditing(null)
    setEditorOpen(true)
  }

  const toggle = async (record: McpServerRecord, enabled: boolean): Promise<void> => {
    const value = { ...record.raw, enabled }
    const result = await runMutation(
      (options) =>
        api.saveMcpServer(
          { id: record.id, originalId: record.id, value },
          options
        ),
      { expectedConfigHash: snapshot.configHash }
    )
    if (result) message.success(`${enabled ? '已启用' : '已停用'} ${record.id}`)
  }

  const remove = async (record: McpServerRecord): Promise<void> => {
    const result = await runMutation(
      (options) => api.deleteMcpServer(record.id, options),
      { expectedConfigHash: snapshot.configHash }
    )
    if (result) message.success(`已删除 MCP 服务 ${record.id}`)
  }

  return (
    <Space direction="vertical" size={18} style={{ width: '100%' }}>
      <PageHeader
        title="MCP 服务"
        description="可视化管理 mcp_servers 表；保存时会保留该服务未在表单中展示的高级字段。"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>
            添加 MCP 服务
          </Button>
        }
      />

      <Alert
        type="info"
        showIcon
        icon={<ApiOutlined />}
        message="修改 MCP 配置需要退出 Codex"
        description="Codex 启动时读取 MCP 配置；保存后重启 Codex 生效。写入前会自动备份，并在检测到 Codex 运行时拦截。"
      />

      <Card className="panel-card">
        {snapshot.extra.mcpServers.length === 0 ? (
          <Empty description="还没有 MCP 服务">
            <Button type="primary" onClick={openAdd}>
              添加第一个 MCP 服务
            </Button>
          </Empty>
        ) : (
          <Table<McpServerRecord>
            rowKey="id"
            dataSource={snapshot.extra.mcpServers}
            pagination={false}
            columns={[
              {
                title: '服务',
                dataIndex: 'id',
                render: (_value, record) => (
                  <Space direction="vertical" size={2}>
                    <Typography.Text strong>{record.id}</Typography.Text>
                    <Typography.Text type="secondary" className="mono">
                      {record.command || record.url || '未配置启动方式'}
                    </Typography.Text>
                  </Space>
                )
              },
              {
                title: '类型',
                width: 90,
                render: (_value, record) =>
                  record.url ? <Tag color="blue">HTTP</Tag> : <Tag>stdio</Tag>
              },
              {
                title: '环境变量',
                width: 110,
                render: (_value, record) =>
                  record.env ? <Tag>{Object.keys(record.env).length} 个</Tag> : '-'
              },
              {
                title: '工具',
                width: 160,
                render: (_value, record) => (
                  <Space size={4} wrap>
                    {record.enabledTools?.length ? (
                      <Tag color="green">允许 {record.enabledTools.length}</Tag>
                    ) : null}
                    {record.disabledTools?.length ? (
                      <Tag color="red">禁用 {record.disabledTools.length}</Tag>
                    ) : null}
                    {!record.enabledTools?.length && !record.disabledTools?.length ? '-' : null}
                  </Space>
                )
              },
              {
                title: '启用',
                width: 80,
                render: (_value, record) => (
                  <Switch
                    checked={record.enabled}
                    onChange={(checked) => void toggle(record, checked)}
                  />
                )
              },
              {
                title: '操作',
                width: 160,
                render: (_value, record) => (
                  <Space size={2}>
                    <Button
                      type="link"
                      size="small"
                      icon={<EditOutlined />}
                      onClick={() => {
                        setEditing(record)
                        setEditorOpen(true)
                      }}
                    >
                      编辑
                    </Button>
                    <Popconfirm
                      title="删除 MCP 服务？"
                      description="会从 config.toml 中移除该服务表，操作前自动备份。"
                      onConfirm={() => void remove(record)}
                    >
                      <Button type="link" danger size="small" icon={<DeleteOutlined />}>
                        删除
                      </Button>
                    </Popconfirm>
                  </Space>
                )
              }
            ]}
          />
        )}
      </Card>

      <McpEditor
        open={editorOpen}
        record={editing}
        onClose={() => setEditorOpen(false)}
      />
    </Space>
  )
}
