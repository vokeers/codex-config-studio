import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Row,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Tooltip,
  Typography
} from 'antd'
import {
  ApiOutlined,
  CloudServerOutlined,
  DatabaseOutlined,
  FolderOpenOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined
} from '@ant-design/icons'
import { api } from '../lib/api'
import {
  formatDate,
  modelTitle,
  normalizeReasoningLevels,
  reasoningOptions,
  shortPath
} from '../lib/format'
import type { PageId } from '../navigation'
import { useAppData } from '../state/AppProvider'

export function OverviewPage({ onNavigate }: { onNavigate: (page: PageId) => void }) {
  const { snapshot, refresh, runMutation } = useAppData()
  const [providerId, setProviderId] = useState('')
  const [modelSlug, setModelSlug] = useState('')
  const [reasoning, setReasoning] = useState('')
  const [applying, setApplying] = useState(false)

  useEffect(() => {
    if (!snapshot) return
    setProviderId(snapshot.current.provider)
    setModelSlug(snapshot.current.model)
    setReasoning(snapshot.current.reasoningEffort ?? '')
  }, [snapshot?.loadedAt])

  const selectedModel = useMemo(
    () => snapshot?.models.find((model) => model.slug === modelSlug),
    [snapshot?.models, modelSlug]
  )

  const levelOptions = useMemo(() => {
    const options = reasoningOptions(selectedModel?.supported_reasoning_levels)
    if (reasoning && !options.some((option) => option.value === reasoning)) {
      options.unshift({ value: reasoning, label: `${reasoning} · 当前值` })
    }
    return options
  }, [selectedModel?.supported_reasoning_levels, reasoning])

  if (!snapshot) return null

  const currentProvider = snapshot.providers.find((item) => item.id === snapshot.current.provider)
  const nonOkChecks = snapshot.health.filter((item) => item.level !== 'ok')
  const enabledPlugins = snapshot.extra.plugins.filter((item) => item.enabled).length

  const handleModelChange = (value: string) => {
    setModelSlug(value)
    const model = snapshot.models.find((item) => item.slug === value)
    const levels = normalizeReasoningLevels(model?.supported_reasoning_levels)
    setReasoning(
      (model?.default_reasoning_level as string | undefined) || levels[0]?.effort || ''
    )
  }

  const applySelection = async (): Promise<void> => {
    if (!providerId || !modelSlug) return
    setApplying(true)
    const result = await runMutation(
      (options) =>
        api.applySelection({
          providerId,
          modelSlug,
          reasoningEffort: reasoning || undefined,
          options
        }),
      {
        expectedConfigHash: snapshot.configHash,
        expectedCatalogHash: snapshot.catalogHash
      }
    )
    setApplying(false)
    if (result) {
      await refresh(true)
    }
  }

  return (
    <Space direction="vertical" size={18} style={{ width: '100%' }}>
      {snapshot.codexRunning.running ? (
        <Alert
          type="warning"
          showIcon
          message="Codex 正在运行"
          description={`检测到 ${snapshot.codexRunning.processes.slice(0, 2).join('、')}。应用配置前建议完全退出 Codex，写入时工具会再次拦截。`}
          action={
            <Button size="small" icon={<ReloadOutlined />} onClick={() => void refresh()}>
              重新检测
            </Button>
          }
        />
      ) : null}

      {!snapshot.configExists ? (
        <Alert
          type="info"
          showIcon
          message="尚未找到 config.toml"
          description={`将在 ${snapshot.configPath} 创建。你可以先从供应商或模型目录开始配置。`}
          action={
            <Button size="small" onClick={() => void api.openPath(snapshot.codexHome)}>
              打开目录
            </Button>
          }
        />
      ) : null}

      <Row gutter={[14, 14]}>
        <Col xs={24} sm={12} xl={6}>
          <Card className="stat-card">
            <Statistic
              title="当前供应商"
              value={currentProvider?.name ?? snapshot.current.provider}
              prefix={<CloudServerOutlined />}
            />
            <div className="stat-foot">
              <Tag color={currentProvider?.isBuiltin ? 'blue' : 'green'}>
                {currentProvider?.isBuiltin ? '内置' : '自定义'}
              </Tag>
              <Typography.Text type="secondary">
                {currentProvider?.authMode === 'openai'
                  ? 'ChatGPT 登录态'
                  : currentProvider?.authMode === 'token'
                    ? 'Bearer Token'
                    : currentProvider?.authMode === 'env'
                      ? currentProvider.envKey
                      : '无需鉴权'}
              </Typography.Text>
            </div>
          </Card>
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <Card className="stat-card">
            <Statistic
              title="当前模型"
              value={selectedModel ? modelTitle(selectedModel) : snapshot.current.model || '未选择'}
              prefix={<PlayCircleOutlined />}
            />
            <div className="stat-foot">
              <Tag>{reasoning || '未设置推理等级'}</Tag>
              <Typography.Text type="secondary" ellipsis>
                {snapshot.current.model || '-'}
              </Typography.Text>
            </div>
          </Card>
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <Card className="stat-card">
            <Statistic
              title="模型目录"
              value={snapshot.models.length}
              suffix="个模型"
              prefix={<DatabaseOutlined />}
            />
            <div className="stat-foot">
              <Typography.Text type="secondary" ellipsis={{ tooltip: snapshot.catalogPath }}>
                {shortPath(snapshot.catalogPath, 12, 20)}
              </Typography.Text>
            </div>
          </Card>
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <Card className="stat-card">
            <Statistic
              title="配置健康"
              value={nonOkChecks.length}
              suffix={nonOkChecks.length ? '项待处理' : '项正常'}
              prefix={<SafetyCertificateOutlined />}
              valueStyle={{ color: nonOkChecks.some((item) => item.level === 'error') ? '#d14343' : undefined }}
            />
            <div className="stat-foot">
              <Tag color={nonOkChecks.length ? 'orange' : 'green'}>
                {nonOkChecks.length ? '需要关注' : '一切正常'}
              </Tag>
              <Typography.Text type="secondary">
                {snapshot.extra.mcpServers.length} MCP · {enabledPlugins} 插件
              </Typography.Text>
            </div>
          </Card>
        </Col>
      </Row>

      <Row gutter={[18, 18]}>
        <Col xs={24} xl={15}>
          <Card
            className="panel-card"
            title="快速切换"
            extra={<Tag color="green">写入前自动备份</Tag>}
          >
            <div className="quick-switch">
              <div className="field-block">
                <div className="field-label">供应商</div>
                <Select
                  value={providerId || undefined}
                  onChange={setProviderId}
                  options={snapshot.providers.map((provider) => ({
                    value: provider.id,
                    label: `${provider.name} · ${provider.id}`
                  }))}
                  style={{ width: '100%' }}
                  placeholder="选择供应商"
                />
              </div>
              <div className="field-block">
                <div className="field-label">模型</div>
                <Select
                  value={modelSlug || undefined}
                  onChange={handleModelChange}
                  showSearch
                  optionFilterProp="label"
                  options={snapshot.models.map((model) => ({
                    value: model.slug,
                    label: `${modelTitle(model)} · ${model.slug}`
                  }))}
                  style={{ width: '100%' }}
                  placeholder={snapshot.models.length ? '选择模型' : '模型目录为空'}
                />
              </div>
              <div className="field-block">
                <div className="field-label">推理等级</div>
                <Select
                  value={reasoning || undefined}
                  onChange={setReasoning}
                  options={levelOptions}
                  style={{ width: '100%' }}
                  placeholder="模型默认"
                />
              </div>
              <Button
                type="primary"
                size="large"
                onClick={() => void applySelection()}
                loading={applying}
                disabled={!providerId || !modelSlug}
              >
                应用切换
              </Button>
            </div>
            <Typography.Paragraph type="secondary" className="quick-note">
              只会修改 config.toml 顶部的 model / model_provider / model_catalog_json /
              model_reasoning_effort，不会触碰插件、MCP 与项目配置。
            </Typography.Paragraph>
            {selectedModel ? (
              <div className="model-hint">
                <Space wrap size={6}>
                  <Tag>context {selectedModel.context_window?.toLocaleString() ?? '-'}</Tag>
                  <Tag>max output {selectedModel.max_output_tokens?.toLocaleString() ?? '-'}</Tag>
                  <Tag>{selectedModel.input_modalities?.join(' + ') ?? 'text'}</Tag>
                  {selectedModel.slug === snapshot.current.model ? <Tag color="green">当前模型</Tag> : null}
                </Space>
              </div>
            ) : null}
          </Card>
        </Col>

        <Col xs={24} xl={9}>
          <Card
            className="panel-card"
            title="当前配置"
            extra={
              <Tooltip title="打开 CODEX_HOME">
                <Button
                  size="small"
                  icon={<FolderOpenOutlined />}
                  onClick={() => void api.openPath(snapshot.codexHome)}
                />
              </Tooltip>
            }
          >
            <Descriptions column={1} size="small" labelStyle={{ width: 108 }}>
              <Descriptions.Item label="供应商">{snapshot.current.provider}</Descriptions.Item>
              <Descriptions.Item label="模型">{snapshot.current.model || '-'}</Descriptions.Item>
              <Descriptions.Item label="推理等级">
                {snapshot.current.reasoningEffort || '-'}
              </Descriptions.Item>
              <Descriptions.Item label="模型目录">
                <Typography.Text ellipsis={{ tooltip: snapshot.catalogPath }}>
                  {shortPath(snapshot.catalogPath, 16, 24)}
                </Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="配置文件">
                <Typography.Text ellipsis={{ tooltip: snapshot.configPath }}>
                  {shortPath(snapshot.configPath, 16, 24)}
                </Typography.Text>
              </Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>
      </Row>

      <Row gutter={[18, 18]}>
        <Col xs={24} xl={15}>
          <Card
            className="panel-card"
            title="健康检查"
            extra={
              <Button size="small" icon={<ReloadOutlined />} onClick={() => void refresh()}>
                刷新
              </Button>
            }
          >
            <div className="health-list">
              {snapshot.health.map((item) => (
                <div className="health-item" key={item.id}>
                  <Badge
                    className="health-dot"
                    status={
                      item.level === 'ok'
                        ? 'success'
                        : item.level === 'warn'
                          ? 'warning'
                          : 'error'
                    }
                  />
                  <div className="health-content">
                    <div className="health-title">{item.title}</div>
                    {item.detail ? <div className="health-detail">{item.detail}</div> : null}
                  </div>
                  {item.action && item.action !== 'overview' ? (
                    <Button
                      type="link"
                      size="small"
                      onClick={() => onNavigate(item.action as PageId)}
                    >
                      去处理
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          </Card>
        </Col>
        <Col xs={24} xl={9}>
          <Card
            className="panel-card"
            title="最近备份"
            extra={
              <Button type="link" size="small" onClick={() => onNavigate('backups')}>
                查看全部
              </Button>
            }
          >
            {snapshot.backups.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有备份" />
            ) : (
              <Table
                size="small"
                pagination={false}
                rowKey="id"
                dataSource={snapshot.backups.slice(0, 4)}
                columns={[
                  {
                    title: '时间',
                    dataIndex: 'createdAt',
                    render: (value: string) => formatDate(value)
                  },
                  { title: '原因', dataIndex: 'reason', ellipsis: true }
                ]}
              />
            )}
          </Card>
        </Col>
      </Row>
    </Space>
  )
}
