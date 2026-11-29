import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  App as AntApp,
  Button,
  Descriptions,
  Input,
  Modal,
  Progress,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography
} from 'antd'
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  ExperimentOutlined,
  ImportOutlined,
  ReloadOutlined
} from '@ant-design/icons'
import type { ProviderTestRequest, ProviderTestResult, RemoteModelInfo } from '@shared/types'
import { DEFAULT_REASONING_LEVELS, REASONING_LEVELS } from '@shared/constants'
import { api, errorMessage } from '../lib/api'
import { useAppData } from '../state/AppProvider'

interface BatchState {
  running: boolean
  done: number
  total: number
  passed: number
  failed: number
  canceled: boolean
}

export function ConnectionTestModal({
  open,
  request,
  providerName,
  autoRun = false,
  onClose,
  onImported
}: {
  open: boolean
  request: ProviderTestRequest | null
  providerName?: string
  autoRun?: boolean
  onClose: () => void
  onImported?: () => void
}) {
  const { snapshot, runMutation } = useAppData()
  const { message, modal } = AntApp.useApp()
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<ProviderTestResult | null>(null)
  const [tested, setTested] = useState<Record<string, boolean>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [testModel, setTestModel] = useState('')
  const [testingModel, setTestingModel] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [reasoningEfforts, setReasoningEfforts] = useState<string[]>([
    ...DEFAULT_REASONING_LEVELS
  ])
  const [importing, setImporting] = useState(false)
  const [batch, setBatch] = useState<BatchState | null>(null)
  const cancelRef = useRef(false)
  const runIdRef = useRef(0)

  useEffect(() => {
    if (!open) return
    runIdRef.current += 1
    cancelRef.current = false
    setResult(null)
    setTested({})
    setErrors({})
    setSelected([])
    setSearch('')
    setTestingModel(null)
    setBatch(null)
    setTestModel(request?.model ?? '')
    if (autoRun && request) {
      void runTest(request.model, request.testResponses !== false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, request?.providerId, request?.baseUrl, autoRun])

  useEffect(
    () => () => {
      cancelRef.current = true
    },
    []
  )

  const pickDefaultModel = (models: RemoteModelInfo[]): string => {
    const preferred = request?.model
    if (preferred && models.some((model) => model.id === preferred)) return preferred

    const tokens = [
      request?.providerId?.toLowerCase(),
      ...(providerName?.toLowerCase().split(/[\s/（）()]+/) ?? [])
    ].filter((token): token is string => Boolean(token && token.length >= 3))

    for (const token of tokens) {
      const matched = models.find((model) => model.id.toLowerCase().includes(token))
      if (matched) return matched.id
    }
    return models[0]?.id ?? ''
  }

  const runTest = async (modelId?: string, withResponses = true): Promise<void> => {
    if (!request) return
    const target = modelId || testModel || request.model
    setLoading(true)
    if (modelId) setTestingModel(modelId)
    try {
      const response = await api.testProvider({
        ...request,
        model: target,
        testResponses: withResponses
      })
      setResult(response)
      if (response.testedModel) {
        setTested((current) => ({
          ...current,
          [response.testedModel as string]: response.responsesOk === true
        }))
        setTestModel(response.testedModel)
        if (response.responsesOk === true) {
          setErrors((current) => {
            const next = { ...current }
            delete next[response.testedModel as string]
            return next
          })
        } else if (response.responsesError) {
          setErrors((current) => ({
            ...current,
            [response.testedModel as string]: response.responsesError as string
          }))
        }
      } else if (response.models.length > 0) {
        const fallback = pickDefaultModel(response.models)
        if (fallback) setTestModel(fallback)
      }
      if (response.modelsOk && response.responsesOk === false) {
        message.warning('模型列表可用，但 Responses 兼容性测试未通过')
      }
    } catch (error) {
      message.error(errorMessage(error))
    } finally {
      setLoading(false)
      setTestingModel(null)
    }
  }

  const filteredModels = useMemo(() => {
    if (!result) return []
    const keyword = search.trim().toLowerCase()
    if (!keyword) return result.models
    return result.models.filter((model) => model.id.toLowerCase().includes(keyword))
  }, [result, search])

  const passedIds = useMemo(() => {
    if (!result) return []
    return Object.entries(tested)
      .filter(([, passed]) => passed)
      .map(([id]) => id)
      .filter((id) => result.models.some((model) => model.id === id))
  }, [tested, result])

  const importModels = async (ids: string[]): Promise<void> => {
    if (!result || ids.length === 0) return
    const items = result.models
      .filter((model) => ids.includes(model.id))
      .map((model) => ({
        id: model.id,
        contextWindow: model.contextLength,
        maxOutputTokens: model.maxOutputTokens,
        modalities: model.modalities,
        reasoningEfforts
      }))
    if (items.length === 0) return

    setImporting(true)
    const response = await runMutation(
      (options) =>
        api.importModels(
          {
            items,
            providerName,
            options
          },
          options
        ),
      { expectedCatalogHash: snapshot?.catalogHash }
    )
    setImporting(false)
    if (response) {
      message.success(`已导入 ${items.length} 个模型`)
      setSelected([])
      onImported?.()
    }
  }

  const runBatch = async (
    modelIds: string[]
  ): Promise<{ passed: string[]; canceled: boolean }> => {
    if (!request || modelIds.length === 0) return { passed: [], canceled: true }
    const runId = ++runIdRef.current
    const requestSnapshot = request
    const queue = [...modelIds]
    const passedList: string[] = []
    let done = 0
    let passed = 0
    let failed = 0
    cancelRef.current = false
    setBatch({
      running: true,
      done: 0,
      total: modelIds.length,
      passed: 0,
      failed: 0,
      canceled: false
    })

    const worker = async (): Promise<void> => {
      while (runIdRef.current === runId && !cancelRef.current) {
        const model = queue.shift()
        if (!model) return
        let ok = false
        let error: string | undefined
        try {
          const result = await api.testModel({ ...requestSnapshot, model })
          ok = result.ok
          error = result.error
        } catch (cause) {
          error = errorMessage(cause)
        }
        if (runIdRef.current !== runId) return
        done += 1
        if (ok) {
          passed += 1
          passedList.push(model)
          setErrors((current) => {
            const next = { ...current }
            delete next[model]
            return next
          })
        } else {
          failed += 1
          setErrors((current) => ({
            ...current,
            [model]: error || 'Responses 测试未通过'
          }))
        }
        setTested((current) => ({ ...current, [model]: ok }))
        setBatch({
          running: true,
          done,
          total: modelIds.length,
          passed,
          failed,
          canceled: cancelRef.current
        })
      }
    }

    await Promise.all([worker(), worker(), worker()])
    if (runIdRef.current !== runId) return { passed: [], canceled: true }
    const canceled = cancelRef.current
    setBatch({
      running: false,
      done,
      total: modelIds.length,
      passed,
      failed,
      canceled
    })
    return { passed: passedList, canceled }
  }

  const testAllModels = (): void => {
    if (!result || result.models.length === 0 || batch?.running) return
    const modelIds = result.models.map((model) => model.id)
    modal.confirm({
      title: '一键测试全部模型',
      content: `将对 ${modelIds.length} 个模型逐个发起最小 Responses 请求。这会消耗少量额度，并可能需要几分钟；并发 3，可随时停止。是否继续？`,
      okText: '开始测试',
      cancelText: '取消',
      onOk: async () => {
        const outcome = await runBatch(modelIds)
        if (outcome.canceled) message.info('批量测试已停止')
        else message.success(`批量测试完成：通过 ${outcome.passed.length} 个`)
      }
    })
  }

  const testAndImportAll = (): void => {
    if (!result || result.models.length === 0 || batch?.running) return
    const modelIds = result.models.map((model) => model.id)
    modal.confirm({
      title: '测试并导入全部支持模型',
      content: `将逐个测试 ${modelIds.length} 个模型，然后把通过 Responses 测试的模型一次性导入模型目录。这会消耗少量额度并可能需要几分钟；导入前自动备份。是否继续？`,
      okText: '开始',
      cancelText: '取消',
      onOk: async () => {
        const outcome = await runBatch(modelIds)
        if (outcome.canceled) {
          message.info('批量测试已停止，未自动导入；可在结果中手动导入已通过模型')
          return
        }
        if (outcome.passed.length === 0) {
          message.warning('没有模型通过 Responses 测试，未导入')
          return
        }
        await importModels(outcome.passed)
      }
    })
  }

  const closeModal = (): void => {
    runIdRef.current += 1
    cancelRef.current = true
    onClose()
  }

  const statusAlert = result ? (
    !result.modelsOk ? (
      <Alert
        type="error"
        showIcon
        title="连接测试失败"
        description={result.error || '请检查 Base URL、API Key 与网络。'}
      />
    ) : result.responsesOk === true ? (
      <Alert
        type="success"
        showIcon
        title="连接正常，Responses 测试通过"
        description={`测试模型：${(result.testedModel ?? testModel) || '-'}。该模型可用于 Codex；其他模型可按需单独测试。`}
      />
    ) : result.responsesOk === false || result.responsesError ? (
      <Alert
        type="warning"
        showIcon
        title="模型列表可用，但 Responses 兼容性未通过"
        description={`测试模型：${(result.testedModel ?? testModel) || '-'}。请尝试选择其他模型单独测试；Codex 需要 Responses API，Chat-only / Anthropic Messages 等接口不能直连。`}
      />
    ) : (
      <Alert
        type="info"
        showIcon
        title="模型列表可用，Responses 尚未测试"
        description="从列表中选择一个模型，点击“测试此模型”验证 Codex 兼容性。"
      />
    )
  ) : null

  return (
    <Modal
      open={open}
      onCancel={closeModal}
      width={980}
      centered
      destroyOnHidden
      title={`连接测试${providerName ? ` · ${providerName}` : ''}`}
      styles={{ body: { maxHeight: '64vh', overflow: 'auto' } }}
      footer={[
        <Button key="close" onClick={closeModal}>
          关闭
        </Button>,
        <Button
          key="test"
          icon={<ReloadOutlined />}
          onClick={() => void runTest(testModel)}
          loading={loading}
          disabled={batch?.running}
        >
          {result ? '重新测试' : '开始测试'}
        </Button>,
        <Button
          key="passed"
          type="primary"
          icon={<CheckCircleOutlined />}
          disabled={passedIds.length === 0 || batch?.running}
          loading={importing}
          onClick={() => void importModels(passedIds)}
        >
          一键导入全部支持（{passedIds.length}）
        </Button>,
        <Button
          key="import"
          icon={<ImportOutlined />}
          disabled={selected.length === 0 || batch?.running}
          loading={importing}
          onClick={() => void importModels(selected)}
        >
          一键导入选中（{selected.length}）
        </Button>
      ]}
    >
      <Space orientation="vertical" size={14} style={{ width: '100%' }}>
        <div>
          <Typography.Text type="secondary">Base URL</Typography.Text>
          <Typography.Paragraph copyable style={{ marginBottom: 0 }}>
            {request?.baseUrl || '-'}
          </Typography.Paragraph>
        </div>

        {statusAlert}

        {batch ? (
          <Alert
            type={batch.running ? 'info' : batch.failed > 0 ? 'warning' : 'success'}
            showIcon
            title={
              batch.running
                ? `正在测试全部模型（${batch.done}/${batch.total}）`
                : `批量测试完成：通过 ${batch.passed} 个，未通过 ${batch.failed} 个${batch.canceled ? '（已停止）' : ''}`
            }
            description={
              <Progress
                percent={
                  batch.total > 0 ? Math.round((batch.done / batch.total) * 100) : 0
                }
                size="small"
                status={batch.running ? 'active' : 'normal'}
              />
            }
            action={
              batch.running ? (
                <Button
                  danger
                  size="small"
                  onClick={() => {
                    cancelRef.current = true
                    message.info('正在停止，等待进行中的请求完成…')
                  }}
                >
                  停止测试
                </Button>
              ) : (
                <Button size="small" onClick={() => setBatch(null)}>
                  清除结果
                </Button>
              )
            }
          />
        ) : null}

        {result ? (
          <Descriptions column={5} size="small" bordered>
            <Descriptions.Item label="/models">
              <Tag color={result.modelsOk ? 'green' : 'red'}>
                {result.modelsOk ? '成功' : '失败'}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="/responses">
              <Tag
                color={
                  result.responsesOk === true
                    ? 'green'
                    : result.responsesOk === false || result.responsesError
                      ? 'red'
                      : 'default'
                }
              >
                {result.responsesOk === true
                  ? '通过'
                  : result.responsesOk === false || result.responsesError
                    ? '未通过'
                    : '未测试'}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="测试模型">
              <Typography.Text className="mono" ellipsis={{ tooltip: result.testedModel }}>
                {result.testedModel || testModel || '-'}
              </Typography.Text>
            </Descriptions.Item>
            <Descriptions.Item label="耗时">
              {typeof result.latencyMs === 'number' ? `${result.latencyMs} ms` : '-'}
            </Descriptions.Item>
            <Descriptions.Item label="模型数">{result.models.length}</Descriptions.Item>
          </Descriptions>
        ) : null}

        {result?.error ? (
          <Alert type="error" showIcon title="模型列表错误" description={result.error} />
        ) : null}
        {result?.responsesError ? (
          <Alert
            type="warning"
            showIcon
            title="Responses 测试错误"
            description={result.responsesError}
          />
        ) : null}

        {result && result.models.length > 0 ? (
          <div>
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 12 }}
              title="模型列表来自 /models，仅代表端点声明可用"
              description="Codex 只接受 Responses API。可以一键测试全部模型，或逐个测试关键模型；通过后再一键导入全部支持模型。测试会发起最小 Responses 请求并可能消耗少量额度。"
            />
            <div className="toolbar-row">
              <Input.Search
                placeholder="搜索模型 ID"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                allowClear
                style={{ maxWidth: 280 }}
              />
              <Space wrap>
                <Select
                  showSearch
                  optionFilterProp="label"
                  value={testModel || undefined}
                  onChange={setTestModel}
                  placeholder="选择要测试的模型"
                  options={result.models.map((model) => ({
                    value: model.id,
                    label: model.id
                  }))}
                  style={{ minWidth: 260, maxWidth: 340 }}
                />
                <Button
                  icon={<ExperimentOutlined />}
                  onClick={() => void runTest(testModel)}
                  loading={loading && !testingModel}
                  disabled={!testModel || batch?.running}
                >
                  测试此模型
                </Button>
                <Button
                  icon={<ExperimentOutlined />}
                  onClick={testAllModels}
                  loading={batch?.running}
                  disabled={result.models.length === 0}
                >
                  一键测试全部（{result.models.length}）
                </Button>
                <Button
                  type="primary"
                  ghost
                  icon={<ImportOutlined />}
                  onClick={testAndImportAll}
                  loading={batch?.running}
                  disabled={result.models.length === 0}
                >
                  测试并导入全部支持
                </Button>
              </Space>
            </div>
            <div className="toolbar-row">
              <Space wrap>
                <Typography.Text type="secondary">导入后的默认推理等级</Typography.Text>
                <Select
                  mode="multiple"
                  value={reasoningEfforts}
                  onChange={setReasoningEfforts}
                  options={REASONING_LEVELS.map((level) => ({
                    value: level.effort,
                    label: level.effort
                  }))}
                  style={{ minWidth: 220 }}
                />
              </Space>
              <Space wrap>
                <Button
                  size="small"
                  onClick={() =>
                    setSelected(
                      Array.from(
                        new Set([...selected, ...filteredModels.map((model) => model.id)])
                      )
                    )
                  }
                >
                  全选筛选结果（{filteredModels.length}）
                </Button>
                <Button size="small" onClick={() => setSelected([])} disabled={selected.length === 0}>
                  清空选择
                </Button>
                <Button
                  type="primary"
                  size="small"
                  icon={<ImportOutlined />}
                  disabled={selected.length === 0}
                  loading={importing}
                  onClick={() => void importModels(selected)}
                >
                  一键导入选中（{selected.length}）
                </Button>
                <Button
                  type="primary"
                  size="small"
                  ghost
                  icon={<CheckCircleOutlined />}
                  disabled={passedIds.length === 0}
                  loading={importing}
                  onClick={() => void importModels(passedIds)}
                  title={passedIds.length === 0 ? '先运行“一键测试全部模型”或单独测试模型' : undefined}
                >
                  一键导入全部支持（{passedIds.length}）
                </Button>
              </Space>
            </div>
            <Table<RemoteModelInfo>
              rowKey="id"
              size="small"
              dataSource={filteredModels}
              pagination={{ pageSize: 8, showSizeChanger: false }}
              rowSelection={{
                selectedRowKeys: selected,
                preserveSelectedRowKeys: true,
                onChange: (keys) => setSelected(keys.map(String))
              }}
              columns={[
                { title: '模型 ID', dataIndex: 'id', ellipsis: true },
                {
                  title: '上下文',
                  dataIndex: 'contextLength',
                  width: 100,
                  render: (value?: number) => (value ? value.toLocaleString() : '-')
                },
                {
                  title: '最大输出',
                  dataIndex: 'maxOutputTokens',
                  width: 100,
                  render: (value?: number) => (value ? value.toLocaleString() : '-')
                },
                {
                  title: '模态',
                  dataIndex: 'modalities',
                  width: 110,
                  render: (value?: string[]) =>
                    value?.length ? value.map((item) => <Tag key={item}>{item}</Tag>) : '-'
                },
                {
                  title: 'Responses',
                  key: 'responses',
                  width: 110,
                  render: (_value, model) => {
                    const state = tested[model.id]
                    if (state === true) {
                      return (
                        <Tag color="green" icon={<CheckCircleOutlined />}>
                          通过
                        </Tag>
                      )
                    }
                    if (state === false) {
                      return (
                        <Tooltip
                          title={
                            errors[model.id] ||
                            (model.id === result.testedModel
                              ? result.responsesError
                              : '该模型 Responses 测试未通过')
                          }
                        >
                          <Tag color="red" icon={<CloseCircleOutlined />}>
                            未通过
                          </Tag>
                        </Tooltip>
                      )
                    }
                    return <Tag>未测试</Tag>
                  }
                },
                {
                  title: '操作',
                  key: 'actions',
                  width: 80,
                  render: (_value, model) => (
                    <Button
                      type="link"
                      size="small"
                      loading={testingModel === model.id}
                      disabled={batch?.running}
                      onClick={() => void runTest(model.id)}
                    >
                      测试
                    </Button>
                  )
                }
              ]}
            />
          </div>
        ) : result && result.modelsOk ? (
          <Alert
            type="info"
            showIcon
            title="没有可导入的模型列表"
            description="该端点可能不提供 /models，或返回了未识别的格式。你仍然可以手动在模型目录中填写模型 ID。"
          />
        ) : null}
      </Space>
    </Modal>
  )
}
