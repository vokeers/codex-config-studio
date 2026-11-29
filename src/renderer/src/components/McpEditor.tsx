import { useEffect, useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Drawer,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  Tabs,
  Typography
} from 'antd'
import type { McpServerRecord } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { useAppData } from '../state/AppProvider'
import { KeyValueEditor } from './KeyValueEditor'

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

function cleanRecord(value: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined || item === null) continue
    if (typeof item === 'string' && item.trim() === '') continue
    if (Array.isArray(item) && item.length === 0) continue
    if (typeof item === 'object' && !Array.isArray(item) && Object.keys(item).length === 0) {
      continue
    }
    result[key] = item
  }
  return result
}

export function McpEditor({
  open,
  record,
  onClose
}: {
  open: boolean
  record: McpServerRecord | null
  onClose: () => void
}) {
  const { snapshot, runMutation } = useAppData()
  const { message } = AntApp.useApp()
  const [id, setId] = useState('')
  const [enabled, setEnabled] = useState(true)
  const [command, setCommand] = useState('')
  const [url, setUrl] = useState('')
  const [args, setArgs] = useState<string[]>([])
  const [env, setEnv] = useState<Record<string, string>>({})
  const [envVars, setEnvVars] = useState<string[]>([])
  const [httpHeaders, setHttpHeaders] = useState<Record<string, string>>({})
  const [startupTimeout, setStartupTimeout] = useState<number | undefined>()
  const [toolTimeout, setToolTimeout] = useState<number | undefined>()
  const [enabledTools, setEnabledTools] = useState<string[]>([])
  const [disabledTools, setDisabledTools] = useState<string[]>([])
  const [extra, setExtra] = useState<Record<string, unknown>>({})
  const [advancedText, setAdvancedText] = useState('{}')
  const [advancedError, setAdvancedError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState('basic')

  useEffect(() => {
    if (!open) return
    setTab('basic')
    setAdvancedError(null)
    if (record) {
      setId(record.id)
      setEnabled(record.enabled)
      setCommand(record.command ?? '')
      setUrl(record.url ?? '')
      setArgs(record.args ?? [])
      setEnv(record.env ?? {})
      setEnvVars(record.envVars ?? [])
      setHttpHeaders(record.httpHeaders ?? {})
      setStartupTimeout(record.startupTimeoutSec)
      setToolTimeout(record.toolTimeoutSec)
      setEnabledTools(record.enabledTools ?? [])
      setDisabledTools(record.disabledTools ?? [])
      setExtra(record.raw ?? {})
      setAdvancedText(JSON.stringify(record.raw ?? {}, null, 2))
    } else {
      setId('')
      setEnabled(true)
      setCommand('')
      setUrl('')
      setArgs([])
      setEnv({})
      setEnvVars([])
      setHttpHeaders({})
      setStartupTimeout(120)
      setToolTimeout(60)
      setEnabledTools([])
      setDisabledTools([])
      setExtra({})
      setAdvancedText('{}')
    }
  }, [open, record])

  const save = async (): Promise<void> => {
    if (!id.trim()) {
      message.warning('请填写服务 ID')
      return
    }
    if (!command.trim() && !url.trim()) {
      message.warning('请填写 stdio 命令或 HTTP URL')
      return
    }
    setSaving(true)
    const base: Record<string, unknown> = { ...extra }
    const common: Record<string, unknown> = {
      enabled,
      command,
      url,
      args,
      env,
      env_vars: envVars,
      http_headers: httpHeaders,
      startup_timeout_sec: startupTimeout,
      tool_timeout_sec: toolTimeout,
      enabled_tools: enabledTools,
      disabled_tools: disabledTools
    }
    for (const [key, value] of Object.entries(common)) {
      if (value === undefined) delete base[key]
      else base[key] = value
    }
    const cleaned = cleanRecord(base)
    const result = await runMutation(
      (options) =>
        api.saveMcpServer(
          {
            id: id.trim(),
            originalId: record?.id,
            value: cleaned
          },
          options
        ),
      { expectedConfigHash: snapshot?.configHash }
    )
    setSaving(false)
    if (result) {
      message.success('MCP 服务已保存')
      onClose()
    }
  }

  const applyAdvanced = (): void => {
    try {
      const parsed = JSON.parse(advancedText) as Record<string, unknown>
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('JSON 顶层必须是对象')
      }
      setExtra(parsed)
      setEnabled(parsed.enabled !== false)
      setCommand(typeof parsed.command === 'string' ? parsed.command : '')
      setUrl(typeof parsed.url === 'string' ? parsed.url : '')
      setArgs(
        Array.isArray(parsed.args)
          ? parsed.args.filter((item): item is string => typeof item === 'string')
          : []
      )
      setEnv(
        parsed.env && typeof parsed.env === 'object' && !Array.isArray(parsed.env)
          ? Object.fromEntries(
              Object.entries(parsed.env as Record<string, unknown>).filter(
                (entry): entry is [string, string] => typeof entry[1] === 'string'
              )
            )
          : {}
      )
      setEnvVars(
        Array.isArray(parsed.env_vars)
          ? parsed.env_vars.filter((item): item is string => typeof item === 'string')
          : []
      )
      setHttpHeaders(
        parsed.http_headers &&
          typeof parsed.http_headers === 'object' &&
          !Array.isArray(parsed.http_headers)
          ? Object.fromEntries(
              Object.entries(parsed.http_headers as Record<string, unknown>).filter(
                (entry): entry is [string, string] => typeof entry[1] === 'string'
              )
            )
          : {}
      )
      setStartupTimeout(
        typeof parsed.startup_timeout_sec === 'number' ? parsed.startup_timeout_sec : undefined
      )
      setToolTimeout(
        typeof parsed.tool_timeout_sec === 'number' ? parsed.tool_timeout_sec : undefined
      )
      setEnabledTools(
        Array.isArray(parsed.enabled_tools)
          ? parsed.enabled_tools.filter((item): item is string => typeof item === 'string')
          : []
      )
      setDisabledTools(
        Array.isArray(parsed.disabled_tools)
          ? parsed.disabled_tools.filter((item): item is string => typeof item === 'string')
          : []
      )
      setAdvancedError(null)
      message.success('已把 JSON 应用到表单')
    } catch (error) {
      setAdvancedError(errorMessage(error))
    }
  }

  const refreshAdvanced = (): void => {
    const base: Record<string, unknown> = {
      ...extra,
      enabled,
      command,
      url,
      args,
      env,
      env_vars: envVars,
      http_headers: httpHeaders,
      startup_timeout_sec: startupTimeout,
      tool_timeout_sec: toolTimeout,
      enabled_tools: enabledTools,
      disabled_tools: disabledTools
    }
    setAdvancedText(JSON.stringify(cleanRecord(base), null, 2))
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={760}
      title={record ? `编辑 MCP · ${record.id}` : '添加 MCP 服务'}
      extra={
        <Space>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" onClick={() => void save()} loading={saving}>
            保存
          </Button>
        </Space>
      }
    >
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: 'basic',
            label: '基础',
            children: (
              <Card size="small" className="inner-card">
                <Space orientation="vertical" size={14} style={{ width: '100%' }}>
                  <div className="two-col">
                    <Field label="服务 ID" hint="创建后不可修改，建议使用 node_repl、context7 这种短标识。">
                      <Input
                        value={id}
                        disabled={Boolean(record)}
                        placeholder="my-mcp-server"
                        onChange={(event) => setId(event.target.value)}
                      />
                    </Field>
                    <Field label="启用">
                      <Switch checked={enabled} onChange={setEnabled} />
                    </Field>
                  </div>
                  <Field label="stdio 命令" hint="与 URL 二选一；stdio 服务使用 command + args。">
                    <Input
                      value={command}
                      placeholder="C:\\path\\to\\server.exe"
                      onChange={(event) => setCommand(event.target.value)}
                    />
                  </Field>
                  <Field label="HTTP URL" hint="Streamable HTTP MCP 服务使用 URL。">
                    <Input
                      value={url}
                      placeholder="https://example.com/mcp"
                      onChange={(event) => setUrl(event.target.value)}
                    />
                  </Field>
                  <Field label="命令参数">
                    <Select
                      mode="tags"
                      value={args}
                      onChange={setArgs}
                      placeholder="输入后回车"
                      tokenSeparators={[',']}
                      style={{ width: '100%' }}
                    />
                  </Field>
                  <Field label="环境变量">
                    <KeyValueEditor
                      value={env}
                      onChange={setEnv}
                      keyPlaceholder="变量名"
                      valuePlaceholder="变量值"
                    />
                  </Field>
                  <Field label="额外透传环境变量名">
                    <Select
                      mode="tags"
                      value={envVars}
                      onChange={setEnvVars}
                      placeholder="输入后回车"
                      tokenSeparators={[',']}
                      style={{ width: '100%' }}
                    />
                  </Field>
                  <Field label="HTTP Headers">
                    <KeyValueEditor
                      value={httpHeaders}
                      onChange={setHttpHeaders}
                      keyPlaceholder="Header"
                      valuePlaceholder="值"
                    />
                  </Field>
                  <div className="two-col">
                    <Field label="启动超时（秒）">
                      <InputNumber
                        min={0}
                        value={startupTimeout}
                        onChange={(value) => setStartupTimeout(value ?? undefined)}
                        style={{ width: '100%' }}
                      />
                    </Field>
                    <Field label="工具超时（秒）">
                      <InputNumber
                        min={0}
                        value={toolTimeout}
                        onChange={(value) => setToolTimeout(value ?? undefined)}
                        style={{ width: '100%' }}
                      />
                    </Field>
                  </div>
                  <div className="two-col">
                    <Field label="允许的工具">
                      <Select
                        mode="tags"
                        value={enabledTools}
                        onChange={setEnabledTools}
                        placeholder="留空表示全部"
                        tokenSeparators={[',']}
                        style={{ width: '100%' }}
                      />
                    </Field>
                    <Field label="禁用的工具">
                      <Select
                        mode="tags"
                        value={disabledTools}
                        onChange={setDisabledTools}
                        placeholder="输入后回车"
                        tokenSeparators={[',']}
                        style={{ width: '100%' }}
                      />
                    </Field>
                  </div>
                </Space>
              </Card>
            )
          },
          {
            key: 'advanced',
            label: '高级 JSON',
            children: (
              <Card size="small" className="inner-card">
                <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                  <Alert
                    type="info"
                    showIcon
                    title="完整对象"
                    description="用于编辑该 MCP 服务在 config.toml 中的完整表，包括未知字段。"
                  />
                  {advancedError ? <Alert type="error" showIcon title={advancedError} /> : null}
                  <Input.TextArea
                    className="code-textarea"
                    rows={18}
                    value={advancedText}
                    spellCheck={false}
                    onChange={(event) => setAdvancedText(event.target.value)}
                  />
                  <Space>
                    <Button onClick={refreshAdvanced}>从表单刷新</Button>
                    <Button type="primary" onClick={applyAdvanced}>
                      应用到表单
                    </Button>
                  </Space>
                </Space>
              </Card>
            )
          }
        ]}
      />
    </Drawer>
  )
}
