import { useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Empty,
  Popconfirm,
  Space,
  Table,
  Tag,
  Typography
} from 'antd'
import {
  ClockCircleOutlined,
  DeleteOutlined,
  DiffOutlined,
  FolderOpenOutlined,
  HistoryOutlined,
  SaveOutlined
} from '@ant-design/icons'
import type { BackupMeta } from '@shared/types'
import { api } from '../lib/api'
import { formatBytes, formatDate } from '../lib/format'
import { useAppData } from '../state/AppProvider'
import { PageHeader } from '../components/PageHeader'
import { DiffModal } from '../components/DiffModal'

export function BackupsPage() {
  const { snapshot, refresh, runMutation } = useAppData()
  const { message } = AntApp.useApp()
  const [creating, setCreating] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [diffLoading, setDiffLoading] = useState(false)
  const [diffText, setDiffText] = useState('')
  const [diffChanged, setDiffChanged] = useState(false)
  const [restoreId, setRestoreId] = useState('')
  const [restoring, setRestoring] = useState(false)

  if (!snapshot) return null

  const createBackup = async (): Promise<void> => {
    setCreating(true)
    try {
      await api.createBackup('手动备份')
      await refresh(true)
      message.success('备份已创建')
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
    } finally {
      setCreating(false)
    }
  }

  const inspect = async (backup: BackupMeta): Promise<void> => {
    setRestoreId(backup.id)
    setDiffOpen(true)
    setDiffLoading(true)
    try {
      const result = await api.backupDiff(backup.id)
      setDiffText(result.diff)
      setDiffChanged(result.changed)
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
      setDiffOpen(false)
    } finally {
      setDiffLoading(false)
    }
  }

  const restore = async (): Promise<void> => {
    if (!restoreId) return
    setRestoring(true)
    const result = await runMutation(
      (options) => api.restoreBackup(restoreId, options),
      {
        expectedConfigHash: snapshot.configHash,
        expectedCatalogHash: snapshot.catalogHash
      }
    )
    setRestoring(false)
    if (result) {
      setDiffOpen(false)
      message.success('备份已恢复')
    }
  }

  const remove = async (backup: BackupMeta): Promise<void> => {
    try {
      await api.deleteBackup(backup.id)
      await refresh(true)
      message.success('备份已删除')
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
    }
  }

  const openBackupDir = (): void => {
    void api.openPath(`${snapshot.app.userDataPath}\\backups`)
  }

  const fileSummary = (backup: BackupMeta): string => {
    const parts: string[] = []
    if (backup.files.config) parts.push(`config ${formatBytes(backup.files.config.size)}`)
    if (backup.files.catalog) parts.push(`models ${formatBytes(backup.files.catalog.size)}`)
    return parts.length ? parts.join(' · ') : '-'
  }

  return (
    <Space direction="vertical" size={18} style={{ width: '100%' }}>
      <PageHeader
        title="备份恢复"
        description="每次写入配置前自动创建备份，也可以手动备份；支持查看差异与一键恢复。"
        extra={
          <>
            <Button icon={<FolderOpenOutlined />} onClick={openBackupDir}>
              打开备份目录
            </Button>
            <Button
              type="primary"
              icon={<SaveOutlined />}
              onClick={() => void createBackup()}
              loading={creating}
            >
              立即备份
            </Button>
          </>
        }
      />

      <Alert
        type="warning"
        showIcon
        icon={<HistoryOutlined />}
        message="备份包含 API Key 明文"
        description={`备份保存在 ${snapshot.app.userDataPath}\\backups，文件内容与 config.toml 一致（包含 experimental_bearer_token）。请不要分享该目录。`}
      />

      <Card className="panel-card">
        {snapshot.backups.length === 0 ? (
          <Empty description="还没有备份">
            <Button type="primary" onClick={() => void createBackup()}>
              创建第一个备份
            </Button>
          </Empty>
        ) : (
          <Table<BackupMeta>
            rowKey="id"
            dataSource={snapshot.backups}
            pagination={{ pageSize: 12, showSizeChanger: false }}
            columns={[
              {
                title: '时间',
                dataIndex: 'createdAt',
                width: 180,
                render: (value: string) => (
                  <Space size={6}>
                    <ClockCircleOutlined />
                    {formatDate(value)}
                  </Space>
                )
              },
              {
                title: '原因',
                dataIndex: 'reason',
                render: (value: string) => <Typography.Text>{value}</Typography.Text>
              },
              {
                title: '文件',
                width: 260,
                render: (_value, record) => (
                  <Typography.Text type="secondary">{fileSummary(record)}</Typography.Text>
                )
              },
              {
                title: '来源',
                width: 110,
                render: (_value, record) => (
                  <Tag color={record.codexHome ? 'blue' : 'default'}>
                    {record.codexHome ? 'CODEX_HOME' : '-'}
                  </Tag>
                )
              },
              {
                title: '操作',
                width: 240,
                render: (_value, record) => (
                  <Space size={2}>
                    <Button
                      type="link"
                      size="small"
                      icon={<DiffOutlined />}
                      onClick={() => void inspect(record)}
                    >
                      差异 / 恢复
                    </Button>
                    <Popconfirm title="删除备份？" onConfirm={() => void remove(record)}>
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

      <DiffModal
        open={diffOpen}
        title="恢复备份"
        diff={diffText}
        changed={diffChanged}
        loading={diffLoading}
        onCancel={() => setDiffOpen(false)}
        onOk={() => void restore()}
        okText={restoring ? '恢复中…' : '恢复此备份'}
        danger
      />
    </Space>
  )
}
