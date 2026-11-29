import { useMemo, useRef, useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography
} from 'antd'
import {
  CloudDownloadOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  ImportOutlined,
  PlusOutlined,
  ThunderboltOutlined
} from '@ant-design/icons'
import type { ModelRecord, ProviderTestRequest } from '@shared/types'
import { api } from '../lib/api'
import { normalizeReasoningLevels } from '../lib/format'
import { useAppData } from '../state/AppProvider'
import { PageHeader } from '../components/PageHeader'
import { ModelEditor } from '../components/ModelEditor'
import { ConnectionTestModal } from '../components/ConnectionTestModal'
import { DiffModal } from '../components/DiffModal'

export function ModelsPage() {
  const { snapshot, runMutation } = useAppData()
  const { message } = AntApp.useApp()
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<ModelRecord | null>(null)
  const [copyInitial, setCopyInitial] = useState<ModelRecord | null>(null)
  const [search, setSearch] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [importProviderId, setImportProviderId] = useState('')
  const [testOpen, setTestOpen] = useState(false)
  const [testRequest, setTestRequest] = useState<ProviderTestRequest | null>(null)
  const [testName, setTestName] = useState('')
  const [diffOpen, setDiffOpen] = useState(false)
  const [importCatalogText, setImportCatalogText] = useState('')
  const [importDiff, setImportDiff] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const filtered = useMemo(() => {
    if (!snapshot) return []
    const keyword = search.trim().toLowerCase()
    if (!keyword) return snapshot.models
    return snapshot.models.filter(
      (model) =>
        model.slug.toLowerCase().includes(keyword) ||
        model.display_name.toLowerCase().includes(keyword)
    )
  }, [snapshot, search])

  if (!snapshot) return null

  const openAdd = (): void => {
    setEditing(null)
    setCopyInitial(null)
    setEditorOpen(true)
  }

  const openEdit = (model: ModelRecord): void => {
    setEditing(model)
    setCopyInitial(null)
    setEditorOpen(true)
  }

  const openCopy = (model: ModelRecord): void => {
    const nextPriority =
      snapshot.models.reduce((max, item) => Math.max(max, item.priority ?? 0), 0) + 1
    const baseSlug = `${model.slug}-copy`
    let slug = baseSlug
    let index = 2
    while (snapshot.models.some((item) => item.slug === slug)) {
      slug = `${baseSlug}-${index}`
      index += 1
    }
    setEditing(null)
    setCopyInitial({
      ...model,
      slug,
      display_name: `${model.display_name} 副本`,
      priority: nextPriority
    })
    setEditorOpen(true)
  }

  const remove = async (model: ModelRecord): Promise<void> => {
    const result = await runMutation(
      (options) => api.deleteModel(model.slug, options),
      { expectedCatalogHash: snapshot.catalogHash }
    )
    if (result) message.success(`已删除模型 ${model.display_name}`)
  }

  const setCurrent = async (model: ModelRecord): Promise<void> => {
    const levels = normalizeReasoningLevels(model.supported_reasoning_levels)
    const reasoning =
      (model.default_reasoning_level as string | undefined) || levels[0]?.effort || undefined
    const result = await runMutation(
      (options) =>
        api.applySelection({
          providerId: snapshot.current.provider,
          modelSlug: model.slug,
          reasoningEffort: reasoning,
          options
        }),
      {
        expectedConfigHash: snapshot.configHash,
        expectedCatalogHash: snapshot.catalogHash
      }
    )
    if (result) message.success(`已切换到 ${model.display_name}`)
  }

  const openImport = (): void => {
    const first = snapshot.providers[0]?.id ?? 'openai'
    setImportProviderId(first)
    setImportOpen(true)
  }

  const startImportTest = (): void => {
    const provider = snapshot.providers.find((item) => item.id === importProviderId)
    if (!provider) return
    setImportOpen(false)
    setTestName(provider.name)
    setTestRequest({
      providerId: provider.id,
      baseUrl: provider.baseUrl ?? '',
      authMode:
        provider.authMode === 'env' || provider.authMode === 'none' ? provider.authMode : 'none',
      model: provider.isCurrent ? snapshot.current.model : undefined,
      testResponses: false
    })
    setTestOpen(true)
  }

  const exportJson = (): void => {
    const data = JSON.stringify({ models: snapshot.models }, null, 2)
    const blob = new Blob([data], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'models.json'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const onFilePicked = async (file: File | undefined): Promise<void> => {
    if (!file) return
    const text = await file.text()
    const preview = await api.rawPreview('catalog', text)
    if (!preview.valid) {
      message.error(preview.errors[0] || 'models.json 校验失败')
      return
    }
    setImportCatalogText(text)
    setImportDiff(preview.diff)
    setDiffOpen(true)
  }

  const replaceCatalog = async (): Promise<void> => {
    const result = await runMutation(
      (options) => api.rawSave('catalog', importCatalogText, snapshot.catalogHash, options),
      { expectedCatalogHash: snapshot.catalogHash }
    )
    if (result) {
      message.success('模型目录已替换')
      setDiffOpen(false)
    }
  }

  const reasoningFormatLabel: Record<string, string> = {
    objects: '对象格式',
    strings: '字符串格式',
    mixed: '混合格式',
    none: '未设置'
  }

  return (
    <Space orientation="vertical" size={18} style={{ width: '100%' }}>
      <PageHeader
        title="模型目录"
        description="维护 models.json 中的模型定义。模型与供应商不绑定，切换时自由组合。"
        extra={
          <>
            <Button icon={<ImportOutlined />} onClick={openImport}>
              从供应商导入
            </Button>
            <Button icon={<ExportOutlined />} onClick={exportJson}>
              导出 JSON
            </Button>
            <Button icon={<ImportOutlined />} onClick={() => fileInputRef.current?.click()}>
              导入/替换 JSON
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>
              添加模型
            </Button>
          </>
        }
      />

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={(event) => {
          void onFilePicked(event.target.files?.[0])
          event.currentTarget.value = ''
        }}
      />

      {!snapshot.current.catalogPath ? (
        <Alert
          type="warning"
          showIcon
          title="当前 config.toml 未设置 model_catalog_json"
          description="模型目录文件会保存，但 Codex 不会加载它。请在概览中应用一次模型切换，工具会自动写入目录路径。"
        />
      ) : null}

      <Card className="panel-card">
        <div className="toolbar-row">
          <Input.Search
            placeholder="搜索模型名称或 slug"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            allowClear
            style={{ maxWidth: 360 }}
          />
          <Space wrap>
            <Tag>{snapshot.models.length} 个模型</Tag>
            <Tag color="blue">{reasoningFormatLabel[snapshot.catalogShape.reasoningFormat]}</Tag>
            <Tooltip title={snapshot.catalogPath}>
              <Tag>catalog: {snapshot.catalogPath.split(/[\\/]/).pop()}</Tag>
            </Tooltip>
          </Space>
        </div>

        {snapshot.models.length === 0 ? (
          <Empty description="模型目录为空">
            <Space>
              <Button type="primary" onClick={openAdd}>
                手动添加
              </Button>
              <Button onClick={openImport}>从供应商导入</Button>
            </Space>
          </Empty>
        ) : (
          <Table<ModelRecord>
            rowKey="slug"
            dataSource={filtered}
            pagination={{ pageSize: 10, showSizeChanger: false }}
            scroll={{ x: 1000 }}
            columns={[
              {
                title: '模型',
                dataIndex: 'display_name',
                width: 240,
                render: (_value, record) => (
                  <div>
                    <div className="model-name">
                      {record.display_name}
                      {record.slug === snapshot.current.model ? (
                        <Tag color="green" style={{ marginLeft: 8 }}>
                          当前
                        </Tag>
                      ) : null}
                    </div>
                    <Typography.Text type="secondary" className="mono">
                      {record.slug}
                    </Typography.Text>
                  </div>
                )
              },
              {
                title: '上下文',
                dataIndex: 'context_window',
                width: 110,
                render: (value?: number) => (value ? value.toLocaleString() : '-')
              },
              {
                title: '最大输出',
                dataIndex: 'max_output_tokens',
                width: 110,
                render: (value?: number) => (value ? value.toLocaleString() : '-')
              },
              {
                title: '推理等级',
                dataIndex: 'supported_reasoning_levels',
                width: 230,
                render: (value: ModelRecord['supported_reasoning_levels']) => {
                  const levels = normalizeReasoningLevels(value)
                  if (levels.length === 0) return '-'
                  return (
                    <Space size={4} wrap>
                      {levels.slice(0, 4).map((level) => (
                        <Tag key={level.effort}>{level.effort}</Tag>
                      ))}
                      {levels.length > 4 ? <Tag>+{levels.length - 4}</Tag> : null}
                    </Space>
                  )
                }
              },
              {
                title: '模态',
                dataIndex: 'input_modalities',
                width: 120,
                render: (value?: string[]) =>
                  value?.length ? value.map((item) => <Tag key={item}>{item}</Tag>) : '-'
              },
              {
                title: '优先级',
                dataIndex: 'priority',
                width: 80,
                render: (value?: number) => value ?? '-'
              },
              {
                title: '操作',
                key: 'actions',
                width: 280,
                fixed: 'right',
                render: (_value, record) => (
                  <Space size={2} wrap>
                    <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit(record)}>
                      编辑
                    </Button>
                    <Button
                      type="link"
                      size="small"
                      icon={<ThunderboltOutlined />}
                      onClick={() => void setCurrent(record)}
                      disabled={record.slug === snapshot.current.model}
                    >
                      设为当前
                    </Button>
                    <Button type="link" size="small" icon={<CopyOutlined />} onClick={() => openCopy(record)}>
                      复制
                    </Button>
                    <Popconfirm
                      title="删除模型？"
                      description="会从 models.json 中移除，操作前自动备份。"
                      onConfirm={() => void remove(record)}
                      disabled={record.slug === snapshot.current.model}
                    >
                      <Button
                        type="link"
                        size="small"
                        danger
                        icon={<DeleteOutlined />}
                        disabled={record.slug === snapshot.current.model}
                      >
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

      <ModelEditor
        open={editorOpen}
        model={editing}
        initial={copyInitial}
        onClose={() => setEditorOpen(false)}
      />

      <Modal
        open={importOpen}
        title="从供应商拉取模型"
        onCancel={() => setImportOpen(false)}
        onOk={startImportTest}
        okText="打开连接测试"
        okButtonProps={{ icon: <CloudDownloadOutlined /> }}
      >
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <Alert
            type="info"
            showIcon
            title="先测试 /models，再选择要导入的模型"
            description="导入时会带上上下文窗口、最大输出和模态等元数据；推理等级使用连接测试窗口中的默认值。"
          />
          <div className="field-block">
            <div className="field-label">供应商</div>
            <Select
              value={importProviderId}
              onChange={setImportProviderId}
              style={{ width: '100%' }}
              options={snapshot.providers.map((provider) => ({
                value: provider.id,
                label: `${provider.name} · ${provider.id}`
              }))}
            />
          </div>
        </Space>
      </Modal>

      <ConnectionTestModal
        open={testOpen}
        request={testRequest}
        providerName={testName}
        autoRun
        onClose={() => setTestOpen(false)}
      />

      <DiffModal
        open={diffOpen}
        title="导入并替换 models.json"
        diff={importDiff}
        changed={Boolean(importDiff.trim())}
        onCancel={() => setDiffOpen(false)}
        onOk={() => void replaceCatalog()}
        okText="替换模型目录"
        danger
      />
    </Space>
  )
}
