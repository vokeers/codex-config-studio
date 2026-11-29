import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Checkbox,
  Collapse,
  Drawer,
  Input,
  InputNumber,
  Segmented,
  Select,
  Space,
  Switch,
  Tag,
  Typography
} from 'antd'
import type { ProviderDraft, ProviderRecord, ProviderTestRequest } from '@shared/types'
import { PROVIDER_PRESETS } from '@shared/constants'
import { api } from '../lib/api'
import { useAppData } from '../state/AppProvider'
import { KeyValueEditor } from './KeyValueEditor'
import { ConnectionTestModal } from './ConnectionTestModal'

function Field({
  label,
  hint,
  children
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="field-block">
      <div className="field-label">{label}</div>
      {children}
      {hint ? (
        <Typography.Text type="secondary" className="field-hint">
          {hint}
        </Typography.Text>
      ) : null}
    </div>
  )
}

const EMPTY_DRAFT: ProviderDraft = {
  id: '',
  name: '',
  baseUrl: '',
  wireApi: 'responses',
  authMode: 'token',
  httpHeaders: {},
  queryParams: {}
}

export function ProviderEditor({
  open,
  provider,
  onClose,
  onSaved
}: {
  open: boolean
  provider: ProviderRecord | null
  onClose: () => void
  onSaved?: () => void
}) {
  const { snapshot, runMutation } = useAppData()
  const { message } = AntApp.useApp()
  const [draft, setDraft] = useState<ProviderDraft>(EMPTY_DRAFT)
  const [presetId, setPresetId] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (provider) {
      setDraft({
        id: provider.id,
        name: provider.name,
        baseUrl: provider.baseUrl ?? '',
        wireApi: 'responses',
        authMode:
          provider.authMode === 'token'
            ? 'token'
            : provider.authMode === 'env'
              ? 'env'
              : 'none',
        envKey: provider.envKey,
        requiresOpenaiAuth: provider.requiresOpenaiAuth,
        httpHeaders: provider.httpHeaders ?? {},
        queryParams: provider.queryParams ?? {},
        requestMaxRetries: provider.requestMaxRetries,
        streamMaxRetries: provider.streamMaxRetries,
        streamIdleTimeoutMs: provider.streamIdleTimeoutMs,
        supportsWebsockets: provider.supportsWebsockets,
        supportsStandaloneWebSearch: provider.supportsStandaloneWebSearch
      })
      setPresetId('')
    } else {
      setDraft(EMPTY_DRAFT)
      setPresetId('')
    }
  }, [open, provider])

  const isBuiltin = Boolean(provider?.isBuiltin || draft.id === 'openai')
  const isCommandAuth = provider?.hasAuthCommand === true
  const hasAdvancedAuth = provider?.hasAdvancedAuth === true
  const canSave = !hasAdvancedAuth && !isCommandAuth
  const selectedPreset = useMemo(
    () => PROVIDER_PRESETS.find((preset) => preset.id === presetId),
    [presetId]
  )

  const patch = (value: Partial<ProviderDraft>): void => {
    setDraft((current) => ({ ...current, ...value }))
  }

  const applyPreset = (id: string): void => {
    setPresetId(id)
    const preset = PROVIDER_PRESETS.find((item) => item.id === id)
    if (!preset) return
    setDraft((current) => ({
      ...current,
      id: preset.id === 'custom' ? current.id : preset.id,
      name: preset.label,
      baseUrl: preset.baseUrl,
      authMode:
        preset.authMode === 'env'
          ? 'env'
          : preset.authMode === 'none' || preset.authMode === 'openai'
            ? 'none'
            : 'token',
      envKey: preset.envKey,
      queryParams: preset.queryParams ?? {},
      token: '',
      clearToken: false
    }))
  }

  const save = async (setActive: boolean): Promise<void> => {
    setSaving(true)
    const result = await runMutation(
      (options) => api.saveProvider({ ...draft, setActive }, options),
      { expectedConfigHash: snapshot?.configHash }
    )
    setSaving(false)
    if (result) {
      message.success(setActive ? '供应商已保存并设为当前' : '供应商已保存')
      onSaved?.()
      onClose()
    }
  }

  const buildTestRequest = (): ProviderTestRequest => ({
    providerId: provider?.id,
    baseUrl: draft.baseUrl,
    authMode: isBuiltin ? 'none' : draft.authMode,
    token: draft.token,
    envKey: draft.envKey,
    httpHeaders: draft.httpHeaders,
    queryParams: draft.queryParams,
    model: provider?.isCurrent ? snapshot?.current.model : undefined,
    testResponses: true
  })

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        width={640}
        title={provider ? `编辑供应商 · ${provider.name}` : '添加供应商'}
        extra={
          <Space>
            <Button
              onClick={() => setTesting(true)}
              disabled={!draft.baseUrl || isCommandAuth}
            >
              连接测试
            </Button>
            <Button
              type="primary"
              onClick={() => void save(false)}
              loading={saving}
              disabled={!canSave}
            >
              保存
            </Button>
            <Button
              onClick={() => void save(true)}
              loading={saving}
              disabled={!canSave || !draft.name || !draft.baseUrl}
            >
              保存并设为当前
            </Button>
          </Space>
        }
      >
        <Space orientation="vertical" size={16} style={{ width: '100%' }}>
          {!provider ? (
            <Card size="small" title="从预设开始" className="inner-card">
              <Select
                value={presetId || undefined}
                onChange={applyPreset}
                placeholder="选择厂商或自定义网关"
                style={{ width: '100%' }}
                options={PROVIDER_PRESETS.filter((preset) => !preset.builtin).map((preset) => ({
                  value: preset.id,
                  label: `${preset.protocol === 'responses' ? '✓' : '⚠'} ${preset.label}`
                }))}
              />
              {selectedPreset?.note ? (
                <Alert
                  style={{ marginTop: 12 }}
                  type={selectedPreset.protocol === 'responses' ? 'info' : 'warning'}
                  showIcon
                  title={selectedPreset.label}
                  description={
                    <Space orientation="vertical" size={6}>
                      <span>{selectedPreset.note}</span>
                      {selectedPreset.docsUrl ? (
                        <Button
                          type="link"
                          size="small"
                          style={{ padding: 0 }}
                          onClick={() => void api.openExternal(selectedPreset.docsUrl!)}
                        >
                          查看官方文档
                        </Button>
                      ) : null}
                    </Space>
                  }
                />
              ) : null}
            </Card>
          ) : null}

          {isBuiltin ? (
            <Alert
              type="info"
              showIcon
              title="内置 OpenAI 供应商"
              description="它使用 Codex 的 ChatGPT 登录态或 OPENAI_API_KEY，不会写入 [model_providers.openai]。这里只允许修改 openai_base_url。"
            />
          ) : null}

          {hasAdvancedAuth ? (
            <Alert
              type="warning"
              showIcon
              title="包含高级鉴权配置"
              description="该供应商存在 auth / gateway_oauth 表。为避免破坏鉴权，结构化编辑器已禁用，请使用“原始配置”页面修改。"
            />
          ) : null}

          {isCommandAuth ? (
            <Alert
              type="warning"
              showIcon
              title="命令鉴权供应商"
              description="auth.command 鉴权暂不支持结构化编辑与连接测试，请使用原始配置页面修改。"
            />
          ) : null}

          {provider?.requiresOpenaiAuth ? (
            <Alert
              type="info"
              showIcon
              title="使用 OpenAI 登录态"
              description="该供应商已开启 requires_openai_auth，保存时会原样保留；如需关闭请使用“原始配置”页面。"
            />
          ) : null}

          <Card size="small" title="基本信息" className="inner-card">
            <Space orientation="vertical" size={14} style={{ width: '100%' }}>
              <Field label="供应商 ID" hint="创建后不可修改，只能使用小写字母、数字、下划线和短横线。">
                <Input
                  value={draft.id}
                  disabled={Boolean(provider)}
                  placeholder="例如 openrouter"
                  onChange={(event) => patch({ id: event.target.value })}
                />
              </Field>
              <Field label="显示名称">
                <Input
                  value={draft.name}
                  disabled={isBuiltin}
                  placeholder="例如 OpenRouter"
                  onChange={(event) => patch({ name: event.target.value })}
                />
              </Field>
              <Field label="Base URL" hint="Codex 会在其后追加 /responses。">
                <Input
                  value={draft.baseUrl}
                  placeholder="https://openrouter.ai/api/v1"
                  onChange={(event) => patch({ baseUrl: event.target.value })}
                />
              </Field>
              <Field label="Wire API">
                <Space>
                  <Tag color="green">responses</Tag>
                  <Typography.Text type="secondary">
                    当前 Codex 自定义 provider 仅支持 Responses API
                  </Typography.Text>
                </Space>
              </Field>
            </Space>
          </Card>

          {!isBuiltin ? (
            <Card size="small" title="鉴权" className="inner-card">
              <Space orientation="vertical" size={14} style={{ width: '100%' }}>
                <Segmented
                  block
                  value={draft.authMode}
                  onChange={(value) =>
                    patch({ authMode: value as ProviderDraft['authMode'] })
                  }
                  options={[
                    { label: 'Bearer Token', value: 'token' },
                    { label: '环境变量', value: 'env' },
                    { label: '无鉴权', value: 'none' }
                  ]}
                />
                {draft.authMode === 'token' ? (
                  <>
                    <Field
                      label="API Key"
                      hint="写入 config.toml 的 experimental_bearer_token；界面只显示掩码。"
                    >
                      <Input.Password
                        value={draft.token ?? ''}
                        placeholder={
                          provider?.tokenPreview
                            ? `已保存 ${provider.tokenPreview}，留空保持不变`
                            : '粘贴 API Key'
                        }
                        onChange={(event) => patch({ token: event.target.value })}
                      />
                    </Field>
                    {provider?.hasToken ? (
                      <Checkbox
                        checked={draft.clearToken}
                        onChange={(event) => patch({ clearToken: event.target.checked })}
                      >
                        清除已保存的 Token
                      </Checkbox>
                    ) : null}
                  </>
                ) : null}
                {draft.authMode === 'env' ? (
                  <Field label="环境变量名" hint="Codex 启动时必须能读取该变量，修改后需要重启 Codex。">
                    <Input
                      value={draft.envKey ?? ''}
                      placeholder="OPENROUTER_API_KEY"
                      onChange={(event) => patch({ envKey: event.target.value })}
                    />
                  </Field>
                ) : null}
                {draft.authMode === 'none' ? (
                  <Typography.Text type="secondary">
                    不写入任何鉴权字段，适用于本地 Ollama / LM Studio 或无需 Key 的网关。
                  </Typography.Text>
                ) : null}
              </Space>
            </Card>
          ) : null}

          {!isBuiltin ? (
            <Collapse
              ghost
              items={[
                {
                  key: 'advanced',
                  label: '高级选项：Headers、Query 参数、重试与超时',
                  children: (
                    <Space orientation="vertical" size={14} style={{ width: '100%' }}>
                      <Field label="HTTP Headers">
                        <KeyValueEditor
                          value={draft.httpHeaders}
                          onChange={(value) => patch({ httpHeaders: value })}
                          keyPlaceholder="Header 名称"
                          valuePlaceholder="Header 值"
                        />
                      </Field>
                      <Field label="Query 参数">
                        <KeyValueEditor
                          value={draft.queryParams}
                          onChange={(value) => patch({ queryParams: value })}
                          keyPlaceholder="参数名"
                          valuePlaceholder="参数值"
                        />
                      </Field>
                      <div className="two-col">
                        <Field label="请求重试次数">
                          <InputNumber
                            min={0}
                            max={100}
                            value={draft.requestMaxRetries}
                            onChange={(value) =>
                              patch({ requestMaxRetries: value ?? undefined })
                            }
                            style={{ width: '100%' }}
                          />
                        </Field>
                        <Field label="流重试次数">
                          <InputNumber
                            min={0}
                            max={100}
                            value={draft.streamMaxRetries}
                            onChange={(value) =>
                              patch({ streamMaxRetries: value ?? undefined })
                            }
                            style={{ width: '100%' }}
                          />
                        </Field>
                      </div>
                      <Field label="流空闲超时（毫秒）">
                        <InputNumber
                          min={0}
                          max={3600000}
                          value={draft.streamIdleTimeoutMs}
                          onChange={(value) =>
                            patch({ streamIdleTimeoutMs: value ?? undefined })
                          }
                          style={{ width: '100%' }}
                        />
                      </Field>
                      <Space size={24} wrap>
                        <Space>
                          <Switch
                            checked={draft.supportsWebsockets}
                            onChange={(checked) => patch({ supportsWebsockets: checked })}
                          />
                          <Typography.Text>支持 WebSocket 传输</Typography.Text>
                        </Space>
                        <Space>
                          <Switch
                            checked={draft.supportsStandaloneWebSearch}
                            onChange={(checked) =>
                              patch({ supportsStandaloneWebSearch: checked })
                            }
                          />
                          <Typography.Text>独立 Web Search 端点</Typography.Text>
                        </Space>
                      </Space>
                    </Space>
                  )
                }
              ]}
            />
          ) : null}
        </Space>
      </Drawer>

      <ConnectionTestModal
        open={testing}
        request={testing ? buildTestRequest() : null}
        providerName={draft.name || draft.id}
        autoRun
        onClose={() => setTesting(false)}
        onImported={() => onSaved?.()}
      />
    </>
  )
}
