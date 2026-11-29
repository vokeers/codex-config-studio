import { useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Space,
  Table,
  Tag,
  Typography
} from 'antd'
import { AppstoreOutlined, DeleteOutlined, DiffOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons'
import type { SnapshotMeta } from '@shared/types'
import { api } from '../lib/api'
import { formatBytes, formatDate } from '../lib/format'
import { useAppData } from '../state/AppProvider'
import { PageHeader } from '../components/PageHeader'
import { DiffModal } from '../components/DiffModal'

export function SnapshotsPage() {
  const { snapshot, refresh, runMutation } = useAppData()
  const { message } = AntApp.useApp()
  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [diffOpen, setDiffOpen] = useState(false)
  const [diffLoading, setDiffLoading] = useState(false)
  const [diffText, setDiffText] = useState('')
  const [diffChanged, setDiffChanged] = useState(false)
  const [applyId, setApplyId] = useState('')
  const [renameTarget, setRenameTarget] = useState<SnapshotMeta | null>(null)
  const [renameName, setRenameName] = useState('')
  const [renameDescription, setRenameDescription] = useState('')
  const [applying, setApplying] = useState(false)

  if (!snapshot) return null

  const createSnapshot = async (): Promise<void> => {
    if (!name.trim()) return
    try {
      await api.createSnapshot({ name: name.trim(), description: description.trim() || undefined })
      await refresh(true)
      setCreateOpen(false)
      setName('')
      setDescription('')
      message.success('配置方案已保存')
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }

  const inspect = async (item: SnapshotMeta): Promise<void> => {
    setApplyId(item.id)
    setDiffOpen(true)
    setDiffLoading(true)
    try {
      const result = await api.snapshotDiff(item.id)
      setDiffText(result.diff)
      setDiffChanged(result.changed)
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
      setDiffOpen(false)
    } finally {
      setDiffLoading(false)
    }
  }

  const apply = async (): Promise<void> => {
    if (!applyId) return
    setApplying(true)
    const result = await runMutation(
      (options) => api.applySnapshot(applyId, options),
      {
        expectedConfigHash: snapshot.configHash,
        expectedCatalogHash: snapshot.catalogHash
      }
    )
    setApplying(false)
    if (result) {
      setDiffOpen(false)
      message.success('配置方案已应用')
    }
  }

  const rename = async (): Promise<void> => {
    if (!renameTarget || !renameName.trim()) return
    try {
      await api.renameSnapshot({
        id: renameTarget.id,
        name: renameName.trim(),
        description: renameDescription.trim() || undefined
      })
      await refresh(true)
      setRenameTarget(null)
      message.success('方案已重命名')
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }

  const remove = async (item: SnapshotMeta): Promise<void> => {
    try {
      await api.deleteSnapshot(item.id)
      await refresh(true)
      message.success('方案已删除')
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <Space direction="vertical" size={18} style={{ width: '100%' }}>
      <PageHeader
        title="配置方案"
        description="保存完整的 config.toml + models.json 快照，在不同工作环境之间一键切换。"
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateOpen(true)}
          >
            保存当前配置为方案
          </Button>
        }
      />

      <Alert
        type="info"
        showIcon
        icon={<AppstoreOutlined />}
        message="方案是完整配置快照"
        description="应用方案会覆盖当前 config.toml 与 models.json，覆盖前会自动备份当前配置。方案内容包含 API Key，使用 Windows DPAPI 加密保存在应用数据目录；如果系统加密不可用，会以明文保存并标记。"
      />

      <Card className="panel-card">
        {snapshot.snapshots.length === 0 ? (
          <Empty description="还没有配置方案">
            <Button type="primary" onClick={() => setCreateOpen(true)}>
              保存第一个方案
            </Button>
          </Empty>
        ) : (
          <Table<SnapshotMeta>
            rowKey="id"
            dataSource={snapshot.snapshots}
            pagination={false}
            columns={[
              {
                title: '方案',
                dataIndex: 'name',
                render: (_value, record) => (
                  <Space direction="vertical" size={2}>
                    <Typography.Text strong>{record.name}</Typography.Text>
                    <Typography.Text type="secondary">
                      {record.description || record.id}
                    </Typography.Text>
                  </Space>
                )
              },
              {
                title: '模型 / 供应商',
                width: 220,
                render: (_value, record) => (
                  <Space direction="vertical" size={2}>
                    <Typography.Text>{record.model || '-'}</Typography.Text>
                    <Typography.Text type="secondary">{record.provider || '-'}</Typography.Text>
                  </Space>
                )
              },
              {
                title: '保存时间',
                dataIndex: 'createdAt',
                width: 170,
                render: (value: string) => formatDate(value)
              },
              {
                title: '加密',
                dataIndex: 'encrypted',
                width: 90,
                render: (value: boolean) => (
                  <Tag color={value ? 'green' : 'red'}>{value ? 'DPAPI' : '明文'}</Tag>
                )
              },
              {
                title: '大小',
                dataIndex: 'size',
                width: 90,
                render: (value: number) => formatBytes(value)
              },
              {
                title: '操作',
                width: 250,
                render: (_value, record) => (
                  <Space size={2} wrap>
                    <Button
                      type="link"
                      size="small"
                      icon={<SaveOutlined />}
                      onClick={() => void inspect(record)}
                    >
                      应用
                    </Button>
                    <Button
                      type="link"
                      size="small"
                      icon={<DiffOutlined />}
                      onClick={() => void inspect(record)}
                    >
                      差异
                    </Button>
                    <Button
                      type="link"
                      size="small"
                      onClick={() => {
                        setRenameTarget(record)
                        setRenameName(record.name)
                        setRenameDescription(record.description ?? '')
                      }}
                    >
                      重命名
                    </Button>
                    <Popconfirm title="删除方案？" onConfirm={() => void remove(record)}>
                      <Button type="link" size="small" danger icon={<DeleteOutlined />}>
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

      <Modal
        open={createOpen}
        title="保存当前配置为方案"
        onCancel={() => setCreateOpen(false)}
        onOk={() => void createSnapshot()}
        okText="保存方案"
        okButtonProps={{ disabled: !name.trim() }}
      >
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Input
            placeholder="方案名称，例如：Claude 工作流 / 内网网关"
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
          />
          <Input.TextArea
            placeholder="说明（可选）"
            value={description}
            rows={3}
            maxLength={500}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Space>
      </Modal>

      <Modal
        open={Boolean(renameTarget)}
        title="重命名方案"
        onCancel={() => setRenameTarget(null)}
        onOk={() => void rename()}
        okText="保存"
      >
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Input
            value={renameName}
            maxLength={80}
            onChange={(event) => setRenameName(event.target.value)}
          />
          <Input.TextArea
            value={renameDescription}
            rows={3}
            maxLength={500}
            onChange={(event) => setRenameDescription(event.target.value)}
          />
        </Space>
      </Modal>

      <DiffModal
        open={diffOpen}
        title="应用配置方案"
        diff={diffText}
        changed={diffChanged}
        loading={diffLoading}
        onCancel={() => setDiffOpen(false)}
        onOk={() => void apply()}
        okText={applying ? '应用中…' : '应用此方案'}
        danger
      />
    </Space>
  )
}
