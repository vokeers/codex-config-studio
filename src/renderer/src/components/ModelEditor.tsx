import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Checkbox,
  Drawer,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  Tabs,
  Tag,
  Typography
} from 'antd'
import type { ModelDraft, ModelRecord, ReasoningLevel } from '@shared/types'
import { DEFAULT_MODEL_TEMPLATE, REASONING_LEVELS } from '@shared/constants'
import { api, errorMessage } from '../lib/api'
import { normalizeReasoningLevels } from '../lib/format'
import { useAppData } from '../state/AppProvider'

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

export function ModelEditor({
  open,
  model,
  initial,
  onClose,
  onSaved
}: {
  open: boolean
  model?: ModelRecord | null
  initial?: ModelRecord | null
  onClose: () => void
  onSaved?: () => void
}) {
  const { snapshot, runMutation } = useAppData()
  const { message } = AntApp.useApp()
  const [draft, setDraft] = useState<ModelDraft>({ slug: '', display_name: '' })
  const [advancedText, setAdvancedText] = useState('{}')
  const [advancedError, setAdvancedError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState('basic')

  useEffect(() => {
    if (!open) return
    setTab('basic')
    setAdvancedError(null)
    const source = initial ?? model
    const nextPriority =
      (snapshot?.models.reduce((max, item) => Math.max(max, item.priority ?? 0), 0) ?? 0) + 1
    if (source) {
      const copy = { ...source } as ModelRecord
      if (initial) {
        delete (copy as { slug?: string }).slug
        copy.slug = initial.slug
      }
      const levels = normalizeReasoningLevels(copy.supported_reasoning_levels)
      const draftValue: ModelDraft = {
        ...copy,
        supported_reasoning_levels: levels.length ? levels : DEFAULT_MODEL_TEMPLATE.supported_reasoning_levels,
        originalSlug: initial ? undefined : model?.slug,
        priority: initial?.priority ?? copy.priority ?? nextPriority
      }
      if (initial) {
        draftValue.slug = initial.slug
        draftValue.display_name = initial.display_name
      }
      setDraft(draftValue)
      setAdvancedText(JSON.stringify(draftValue, null, 2))
    } else {
      const draftValue: ModelDraft = {
        ...DEFAULT_MODEL_TEMPLATE,
        slug: '',
        display_name: '',
        description: '',
        priority: nextPriority,
        supported_reasoning_levels: DEFAULT_MODEL_TEMPLATE.supported_reasoning_levels.map(
          (level) => ({ ...level })
        )
      }
      setDraft(draftValue)
      setAdvancedText(JSON.stringify(draftValue, null, 2))
    }
  }, [open, model, initial, snapshot?.models])

  const levels = useMemo(
    () => normalizeReasoningLevels(draft.supported_reasoning_levels),
    [draft.supported_reasoning_levels]
  )

  const patch = (value: Partial<ModelDraft>): void => {
    setDraft((current) => ({ ...current, ...value }))
  }

  const updateLevels = (next: ReasoningLevel[]): void => {
    const defaultLevel = next.some((level) => level.effort === draft.default_reasoning_level)
      ? draft.default_reasoning_level
      : next[0]?.effort
    patch({ supported_reasoning_levels: next, default_reasoning_level: defaultLevel })
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    const result = await runMutation(
      (options) => api.saveModel(draft, options),
      { expectedCatalogHash: snapshot?.catalogHash }
    )
    setSaving(false)
    if (result) {
      message.success(model ? '模型已保存' : '模型已添加')
      onSaved?.()
      onClose()
    }
  }

  const applyAdvanced = (): void => {
    try {
      const parsed = JSON.parse(advancedText) as ModelRecord
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('JSON 顶层必须是对象')
      }
      if (!parsed.slug || !parsed.display_name) {
        throw new Error('JSON 中必须包含 slug 与 display_name')
      }
      setDraft({
        ...parsed,
        originalSlug: model?.slug,
        supported_reasoning_levels:
          normalizeReasoningLevels(parsed.supported_reasoning_levels).length > 0
            ? normalizeReasoningLevels(parsed.supported_reasoning_levels)
            : DEFAULT_MODEL_TEMPLATE.supported_reasoning_levels
      })
      setAdvancedError(null)
      message.success('已把 JSON 应用到表单')
    } catch (error) {
      setAdvancedError(errorMessage(error))
    }
  }

  const refreshAdvancedFromForm = (): void => {
    setAdvancedText(JSON.stringify(draft, null, 2))
    setAdvancedError(null)
  }

  const baseTab = (
    <Card size="small" className="inner-card">
      <Space orientation="vertical" size={14} style={{ width: '100%' }}>
        <div className="two-col">
          <Field label="模型 slug" hint={model ? '已有模型的 slug 不可修改，可复制后删除旧模型。' : '例如 openai/gpt-5.2 或 deepseek/flash'}>
            <Input
              value={draft.slug}
              disabled={Boolean(model)}
              placeholder="vendor/model-name"
              onChange={(event) => patch({ slug: event.target.value })}
            />
          </Field>
          <Field label="显示名称">
            <Input
              value={draft.display_name}
              placeholder="DeepSeek V4 Pro"
              onChange={(event) => patch({ display_name: event.target.value })}
            />
          </Field>
        </div>
        <Field label="描述">
          <Input.TextArea
            value={draft.description ?? ''}
            rows={2}
            placeholder="用于在模型选择器中展示"
            onChange={(event) => patch({ description: event.target.value })}
          />
        </Field>
        <div className="two-col">
          <Field label="上下文窗口（tokens）">
            <InputNumber
              min={1}
              max={100_000_000}
              value={draft.context_window}
              onChange={(value) => patch({ context_window: value ?? undefined })}
              style={{ width: '100%' }}
            />
          </Field>
          <Field label="最大输出（tokens）">
            <InputNumber
              min={1}
              max={100_000_000}
              value={draft.max_output_tokens}
              onChange={(value) => patch({ max_output_tokens: value ?? undefined })}
              style={{ width: '100%' }}
            />
          </Field>
        </div>
        <div className="two-col">
          <Field label="优先级（数字越小越靠前）">
            <InputNumber
              min={0}
              max={100000}
              value={draft.priority}
              onChange={(value) => patch({ priority: value ?? undefined })}
              style={{ width: '100%' }}
            />
          </Field>
          <Field label="可见性">
            <Select
              value={draft.visibility ?? 'list'}
              onChange={(value) => patch({ visibility: value })}
              options={[
                { value: 'list', label: 'list（显示在模型列表）' },
                { value: 'hidden', label: 'hidden（隐藏）' }
              ]}
              style={{ width: '100%' }}
            />
          </Field>
        </div>
        <Field label="输入模态">
          <Checkbox.Group
            value={draft.input_modalities ?? ['text']}
            onChange={(values) => patch({ input_modalities: values as string[] })}
            options={[
              { value: 'text', label: '文本' },
              { value: 'image', label: '图片' },
              { value: 'audio', label: '音频' },
              { value: 'video', label: '视频' }
            ]}
          />
        </Field>
        <div className="two-col">
          <Field label="shell_type">
            <Input
              value={draft.shell_type ?? 'shell_command'}
              onChange={(event) => patch({ shell_type: event.target.value })}
            />
          </Field>
          <Field label="支持 API">
            <Switch
              checked={draft.supported_in_api !== false}
              onChange={(checked) => patch({ supported_in_api: checked })}
            />
          </Field>
        </div>
      </Space>
    </Card>
  )

  const reasoningTab = (
    <Card size="small" className="inner-card">
      <Space orientation="vertical" size={14} style={{ width: '100%' }}>
        <div>
          <div className="toolbar-row">
            <Typography.Text strong>支持的推理等级</Typography.Text>
            <Space wrap>
              <Button
                size="small"
                onClick={() =>
                  updateLevels(
                    ['none', 'low', 'medium', 'high', 'xhigh'].map((effort) => ({
                      effort,
                      description: REASONING_LEVELS.find((item) => item.effort === effort)?.description ?? effort
                    }))
                  )
                }
              >
                标准等级
              </Button>
              <Button
                size="small"
                onClick={() =>
                  updateLevels([
                    ...levels,
                    { effort: 'medium', description: 'Medium' }
                  ])
                }
              >
                添加等级
              </Button>
            </Space>
          </div>
          <div className="reasoning-list">
            {levels.map((level, index) => (
              <div className="reasoning-row" key={`${level.effort}-${index}`}>
                <Select
                  value={level.effort}
                  onChange={(value) => {
                    const next = [...levels]
                    next[index] = { ...level, effort: value }
                    updateLevels(next)
                  }}
                  options={REASONING_LEVELS.map((item) => ({
                    value: item.effort,
                    label: item.effort
                  }))}
                  style={{ width: 130 }}
                />
                <Input
                  value={level.description}
                  placeholder="描述"
                  onChange={(event) => {
                    const next = [...levels]
                    next[index] = { ...level, description: event.target.value }
                    updateLevels(next)
                  }}
                />
                <Button
                  danger
                  type="text"
                  onClick={() => updateLevels(levels.filter((_, itemIndex) => itemIndex !== index))}
                >
                  删除
                </Button>
              </div>
            ))}
          </div>
        </div>
        <div className="two-col">
          <Field label="默认推理等级">
            <Select
              value={draft.default_reasoning_level}
              onChange={(value) => patch({ default_reasoning_level: value })}
              options={levels.map((level) => ({ value: level.effort, label: level.effort }))}
              style={{ width: '100%' }}
            />
          </Field>
          <Field label="默认推理摘要">
            <Select
              value={draft.default_reasoning_summary ?? 'auto'}
              onChange={(value) => patch({ default_reasoning_summary: value })}
              options={['auto', 'concise', 'detailed', 'none'].map((value) => ({
                value,
                label: value
              }))}
              style={{ width: '100%' }}
            />
          </Field>
        </div>
        <Space orientation="vertical" size={10}>
          <Space>
            <Switch
              checked={draft.supports_reasoning_summaries !== false}
              onChange={(checked) => patch({ supports_reasoning_summaries: checked })}
            />
            <Typography.Text>支持推理摘要</Typography.Text>
          </Space>
          <Space>
            <Switch
              checked={draft.support_verbosity === true}
              onChange={(checked) => patch({ support_verbosity: checked })}
            />
            <Typography.Text>支持 verbosity</Typography.Text>
          </Space>
          <Space>
            <Switch
              checked={draft.supports_parallel_tool_calls !== false}
              onChange={(checked) => patch({ supports_parallel_tool_calls: checked })}
            />
            <Typography.Text>支持并行工具调用</Typography.Text>
          </Space>
        </Space>
      </Space>
    </Card>
  )

  const advancedTab = (
    <Card size="small" className="inner-card">
      <Space orientation="vertical" size={10} style={{ width: '100%' }}>
        <Alert
          type="info"
          showIcon
          title="高级 JSON"
          description="用于编辑 models.json 中的完整模型对象，包括未知字段。修改后需点击“应用到表单”，再保存。"
        />
        {advancedError ? <Alert type="error" showIcon title={advancedError} /> : null}
        <Input.TextArea
          className="code-textarea"
          value={advancedText}
          rows={20}
          spellCheck={false}
          onChange={(event) => setAdvancedText(event.target.value)}
        />
        <Space>
          <Button onClick={refreshAdvancedFromForm}>从表单刷新</Button>
          <Button type="primary" onClick={applyAdvanced}>
            应用到表单
          </Button>
        </Space>
      </Space>
    </Card>
  )

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={760}
      title={model ? `编辑模型 · ${model.display_name}` : initial ? '复制模型' : '添加模型'}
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
          { key: 'basic', label: '基础', children: baseTab },
          { key: 'reasoning', label: '推理与能力', children: reasoningTab },
          { key: 'advanced', label: '高级 JSON', children: advancedTab }
        ]}
      />
      <div style={{ marginTop: 14 }}>
        <Tag>{draft.slug || '未设置 slug'}</Tag>
        {draft.slug === snapshot?.current.model ? <Tag color="green">当前模型</Tag> : null}
      </div>
    </Drawer>
  )
}
