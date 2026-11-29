import { useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Col,
  Empty,
  Popconfirm,
  Row,
  Space,
  Tag,
  Tooltip,
  Typography
} from 'antd'
import {
  ApiOutlined,
  CloudServerOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  PlusOutlined,
  ThunderboltOutlined
} from '@ant-design/icons'
import type { ProviderRecord, ProviderTestRequest } from '@shared/types'
import { api } from '../lib/api'
import { useAppData } from '../state/AppProvider'
import { PageHeader } from '../components/PageHeader'
import { ProviderEditor } from '../components/ProviderEditor'
import { ConnectionTestModal } from '../components/ConnectionTestModal'

function authLabel(provider: ProviderRecord): string {
  if (provider.authMode === 'openai') return 'ChatGPT 登录态'
  if (provider.authMode === 'token') return provider.hasToken ? 'Bearer Token' : '缺少 Token'
  if (provider.authMode === 'env') return provider.envKey ?? '环境变量'
  if (provider.authMode === 'command') return '命令鉴权'
  return '无鉴权'
}

export function ProvidersPage() {
  const { snapshot, runMutation } = useAppData()
  const { message } = AntApp.useApp()
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<ProviderRecord | null>(null)
  const [testOpen, setTestOpen] = useState(false)
  const [testRequest, setTestRequest] = useState<ProviderTestRequest | null>(null)
  const [testName, setTestName] = useState('')
  const [autoRun, setAutoRun] = useState(false)

  if (!snapshot) return null

  const openAdd = (): void => {
    setEditing(null)
    setEditorOpen(true)
  }

  const openEdit = (provider: ProviderRecord): void => {
    setEditing(provider)
    setEditorOpen(true)
  }

  const beginTest = (provider: ProviderRecord, auto: boolean, testResponses = true): void => {
    setTestRequest({
      providerId: provider.id,
      baseUrl: provider.baseUrl ?? '',
      authMode:
        provider.authMode === 'env' || provider.authMode === 'none'
          ? provider.authMode
          : 'none',
      model: provider.isCurrent ? snapshot.current.model : undefined,
      testResponses
    })
    setTestName(provider.name)
    setAutoRun(auto)
    setTestOpen(true)
  }

  const remove = async (provider: ProviderRecord): Promise<void> => {
    const result = await runMutation(
      (options) => api.deleteProvider(provider.id, options),
      { expectedConfigHash: snapshot.configHash }
    )
    if (result) message.success(`已删除供应商 ${provider.name}`)
  }

  return (
    <Space orientation="vertical" size={18} style={{ width: '100%' }}>
      <PageHeader
        title="供应商"
        description="Codex 自定义 provider 统一使用 Responses API。官方 Chat-only 厂商需要中转或网关。"
        extra={
          <>
            <Button
              icon={<ExportOutlined />}
              onClick={() =>
                void api.openExternal('https://developers.openai.com/codex/config-reference')
              }
            >
              配置参考
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>
              添加供应商
            </Button>
          </>
        }
      />

      <Alert
        type="info"
        showIcon
        icon={<ApiOutlined />}
        title="Responses 兼容性是硬性条件"
        description="OpenRouter、Command Code、Azure OpenAI 以及自建 Responses 网关通常可直接使用；DeepSeek、Anthropic、Gemini 等官方 Chat 接口需要中转。添加后请先运行连接测试。"
      />

      {snapshot.providers.length === 0 ? (
        <Card className="panel-card">
          <Empty description="还没有供应商">
            <Button type="primary" onClick={openAdd}>
              添加第一个供应商
            </Button>
          </Empty>
        </Card>
      ) : (
        <Row gutter={[16, 16]}>
          {snapshot.providers.map((provider) => (
            <Col xs={24} xl={12} key={provider.id}>
              <Card
                className={`provider-card${provider.isCurrent ? ' provider-card-current' : ''}`}
                title={
                  <Space size={8} wrap>
                    <CloudServerOutlined />
                    <span>{provider.name}</span>
                    {provider.isCurrent ? <Tag color="green">当前</Tag> : null}
                    {provider.isBuiltin ? <Tag color="blue">内置</Tag> : null}
                    {provider.hasAdvancedAuth ? <Tag color="orange">高级鉴权</Tag> : null}
                  </Space>
                }
                extra={<Tag>{provider.id}</Tag>}
                actions={[
                  <Button key="edit" type="text" icon={<EditOutlined />} onClick={() => openEdit(provider)}>
                    {provider.isBuiltin ? 'Base URL' : '编辑'}
                  </Button>,
                  <Button
                    key="test"
                    type="text"
                    icon={<ThunderboltOutlined />}
                    disabled={provider.authMode === 'command' || !provider.baseUrl}
                    onClick={() => beginTest(provider, true)}
                  >
                    测试
                  </Button>,
                  <Button
                    key="models"
                    type="text"
                    icon={<ApiOutlined />}
                    disabled={provider.authMode === 'command' || !provider.baseUrl}
                    onClick={() => beginTest(provider, true, false)}
                  >
                    拉取模型
                  </Button>,
                  provider.isCurrent || provider.isBuiltin ? (
                    <Tooltip key="delete" title="当前供应商或内置供应商不可删除">
                      <Button type="text" disabled icon={<DeleteOutlined />}>
                        删除
                      </Button>
                    </Tooltip>
                  ) : (
                    <Popconfirm
                      key="delete"
                      title="删除供应商？"
                      description="会从 config.toml 中移除该 provider 表，操作前会自动备份。"
                      onConfirm={() => void remove(provider)}
                    >
                      <Button type="text" danger icon={<DeleteOutlined />}>
                        删除
                      </Button>
                    </Popconfirm>
                  )
                ]}
              >
                <div className="provider-url" title={provider.baseUrl}>
                  {provider.baseUrl || '未填写 Base URL'}
                </div>
                <div className="provider-meta">
                  <Space wrap size={6}>
                    <Tag color={provider.wireApi === 'responses' ? 'green' : 'default'}>
                      {provider.wireApi || 'responses'}
                    </Tag>
                    <Tag>{authLabel(provider)}</Tag>
                    {provider.extraKeys.length > 0 ? (
                      <Tooltip title={provider.extraKeys.join(', ')}>
                        <Tag color="purple">{provider.extraKeys.length} 个高级字段</Tag>
                      </Tooltip>
                    ) : null}
                  </Space>
                </div>
                <div className="provider-detail">
                  {provider.hasToken ? (
                    <Typography.Text type="secondary">
                      Token：<code>{provider.tokenPreview}</code>
                    </Typography.Text>
                  ) : provider.authMode === 'env' ? (
                    <Typography.Text type="secondary">
                      环境变量：<code>{provider.envKey}</code>
                    </Typography.Text>
                  ) : provider.authMode === 'openai' ? (
                    <Typography.Text type="secondary">
                      使用 Codex 登录态或 OPENAI_API_KEY
                    </Typography.Text>
                  ) : (
                    <Typography.Text type="secondary">未配置鉴权</Typography.Text>
                  )}
                </div>
              </Card>
            </Col>
          ))}
        </Row>
      )}

      <ProviderEditor
        open={editorOpen}
        provider={editing}
        onClose={() => setEditorOpen(false)}
      />

      <ConnectionTestModal
        open={testOpen}
        request={testRequest}
        providerName={testName}
        autoRun={autoRun}
        onClose={() => setTestOpen(false)}
      />
    </Space>
  )
}
