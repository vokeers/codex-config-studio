import { useEffect, useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Card,
  Input,
  Space,
  Tabs,
  Tag,
  Typography
} from 'antd'
import {
  CodeOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  ReloadOutlined,
  SaveOutlined
} from '@ant-design/icons'
import type { RawFileKind, RawPreviewResult } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { useAppData } from '../state/AppProvider'
import { PageHeader } from '../components/PageHeader'
import { DiffModal } from '../components/DiffModal'

export function RawConfigPage() {
  const { snapshot, refresh, runMutation } = useAppData()
  const { message, modal } = AntApp.useApp()
  const [kind, setKind] = useState<RawFileKind>('config')
  const [text, setText] = useState('')
  const [hash, setHash] = useState('')
  const [redacted, setRedacted] = useState(false)
  const [secretsFound, setSecretsFound] = useState(false)
  const [loading, setLoading] = useState(false)
  const [preview, setPreview] = useState<RawPreviewResult | null>(null)
  const [diffOpen, setDiffOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [revealed, setRevealed] = useState(false)

  const load = async (revealSecrets: boolean): Promise<void> => {
    setLoading(true)
    try {
      const result = await api.rawRead(kind, revealSecrets || kind === 'catalog')
      setText(result.text)
      setHash(result.hash)
      setRedacted(result.redacted)
      setSecretsFound(result.secretsFound)
      setPreview(null)
    } catch (error) {
      message.error(errorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setRevealed(false)
    void load(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, snapshot?.loadedAt])

  if (!snapshot) return null

  const reveal = (): void => {
    modal.confirm({
      title: '显示明文密钥？',
      content:
        '原始配置包含 experimental_bearer_token、HTTP Authorization 等敏感值。显示后会出现在界面中，请确保没有屏幕录制或远程共享。',
      okText: '显示明文',
      cancelText: '取消',
      onOk: async () => {
        setRevealed(true)
        await load(true)
      }
    })
  }

  const doPreview = async (): Promise<void> => {
    if (redacted) {
      message.warning('当前是脱敏只读内容，请先显示明文再编辑')
      return
    }
    const result = await api.rawPreview(kind, text)
    setPreview(result)
    setDiffOpen(true)
  }

  const save = async (): Promise<void> => {
    if (redacted) {
      message.warning('当前是脱敏只读内容，请先显示明文再编辑')
      return
    }
    if (!preview) {
      message.warning('请先点击“预览差异”，确认通过校验后再保存')
      return
    }
    if (!preview.valid) {
      message.error(preview.errors[0] || '配置校验失败')
      return
    }
    setSaving(true)
    const result = await runMutation(
      (options) =>
        api.rawSave(
          kind,
          text,
          hash,
          options
        ),
      kind === 'config' ? { expectedConfigHash: hash } : { expectedCatalogHash: hash }
    )
    setSaving(false)
    if (result) {
      message.success(kind === 'config' ? 'config.toml 已保存' : 'models.json 已保存')
      setDiffOpen(false)
      await load(revealed)
      await refresh(true)
    }
  }

  return (
    <Space direction="vertical" size={18} style={{ width: '100%' }}>
      <PageHeader
        title="原始配置"
        description="直接编辑 config.toml 或 models.json。保存前会校验语法、展示差异并自动备份。"
        extra={
          <>
            <Button icon={<ReloadOutlined />} onClick={() => void load(revealed)} loading={loading}>
              重新加载
            </Button>
            {kind === 'config' && secretsFound && !revealed ? (
              <Button icon={<EyeOutlined />} onClick={reveal}>
                显示明文并编辑
              </Button>
            ) : null}
            <Button onClick={() => void doPreview()} disabled={redacted}>
              预览差异
            </Button>
            <Button
              type="primary"
              icon={<SaveOutlined />}
              onClick={() => void save()}
              loading={saving}
              disabled={redacted || !preview?.valid || !preview?.changed}
            >
              保存
            </Button>
          </>
        }
      />

      <Alert
        type={redacted ? 'warning' : 'info'}
        showIcon
        icon={redacted ? <EyeInvisibleOutlined /> : <CodeOutlined />}
        message={redacted ? '当前为脱敏只读内容' : '原始编辑器绕过分段保护'}
        description={
          redacted
            ? 'config.toml 中含有机密字段，默认只显示掩码。点击“显示明文并编辑”后才可修改。'
            : '保存会校验 TOML/JSON，并在写入前自动备份。这里适合处理冷门字段或非常规结构；常规修改建议使用供应商/模型页面。'
        }
      />

      {preview && (preview.errors.length > 0 || preview.warnings.length > 0) ? (
        <Alert
          type={preview.errors.length > 0 ? 'error' : 'warning'}
          showIcon
          message={preview.errors.length > 0 ? '校验失败' : '校验提示'}
          description={
            <Space direction="vertical" size={2}>
              {preview.errors.map((item, index) => (
                <span key={`error-${index}`}>{item}</span>
              ))}
              {preview.warnings.map((item, index) => (
                <span key={`warning-${index}`}>{item}</span>
              ))}
            </Space>
          }
        />
      ) : null}

      <Card className="panel-card">
        <Tabs
          activeKey={kind}
          onChange={(value) => setKind(value as RawFileKind)}
          items={[
            {
              key: 'config',
              label: 'config.toml',
              children: (
                <Input.TextArea
                  className="code-textarea"
                  value={text}
                  rows={26}
                  spellCheck={false}
                  disabled={redacted}
                  onChange={(event) => {
                    setText(event.target.value)
                    setPreview(null)
                  }}
                />
              )
            },
            {
              key: 'catalog',
              label: 'models.json',
              children: (
                <Input.TextArea
                  className="code-textarea"
                  value={text}
                  rows={26}
                  spellCheck={false}
                  onChange={(event) => {
                    setText(event.target.value)
                    setPreview(null)
                  }}
                />
              )
            }
          ]}
        />
        <div className="raw-footer">
          <Typography.Text type="secondary">
            {kind === 'config' ? snapshot.configPath : snapshot.catalogPath}
          </Typography.Text>
          <Space>
            <Tag>{text.length.toLocaleString()} 字符</Tag>
            <Tag>{hash ? hash.slice(0, 8) : '未加载'}</Tag>
          </Space>
        </div>
      </Card>

      <DiffModal
        open={diffOpen}
        title={kind === 'config' ? 'config.toml 差异预览' : 'models.json 差异预览'}
        diff={preview?.diff ?? ''}
        changed={preview?.changed ?? false}
        loading={loading}
        onCancel={() => setDiffOpen(false)}
        onOk={() => void save()}
        okText="确认保存"
      />
    </Space>
  )
}
