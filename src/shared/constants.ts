import type { ReasoningLevel } from './types'
import type { ProviderPreset } from './presets'

export const RESERVED_PROVIDER_IDS = [
  'openai',
  'ollama',
  'lmstudio',
  'amazon-bedrock',
  'amazon-bedrock-runtime',
  'gcp'
] as const

export const MANAGED_TOP_LEVEL_KEYS = [
  'model',
  'model_provider',
  'model_catalog_json',
  'model_reasoning_effort',
  'model_verbosity',
  'openai_base_url'
] as const

export const REASONING_LEVELS: ReasoningLevel[] = [
  { effort: 'none', description: 'Off' },
  { effort: 'low', description: 'Low' },
  { effort: 'medium', description: 'Medium' },
  { effort: 'high', description: 'High' },
  { effort: 'xhigh', description: 'Extra High' },
  { effort: 'max', description: 'Max' },
  { effort: 'ultra', description: 'Ultra' }
]

export const DEFAULT_REASONING_LEVELS = ['low', 'medium', 'high']

export const DEFAULT_CONTEXT_WINDOW = 128000
export const DEFAULT_MAX_OUTPUT_TOKENS = 16384

export const DEFAULT_MODEL_TEMPLATE = {
  description: '',
  context_window: DEFAULT_CONTEXT_WINDOW,
  max_output_tokens: DEFAULT_MAX_OUTPUT_TOKENS,
  default_reasoning_level: 'medium',
  supported_reasoning_levels: DEFAULT_REASONING_LEVELS.map((effort) => ({
    effort,
    description: effort.charAt(0).toUpperCase() + effort.slice(1)
  })),
  shell_type: 'shell_command',
  visibility: 'list',
  supported_in_api: true,
  priority: 1,
  base_instructions: 'You are Codex, a coding agent.',
  supports_reasoning_summaries: true,
  default_reasoning_summary: 'auto',
  support_verbosity: false,
  truncation_policy: { mode: 'bytes', limit: 10000 },
  supports_parallel_tool_calls: true,
  experimental_supported_tools: [],
  input_modalities: ['text']
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    vendor: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    protocol: 'responses',
    authMode: 'token',
    envKey: 'OPENROUTER_API_KEY',
    note: '原生支持 Responses API，可聚合 OpenAI、Anthropic、Google、DeepSeek 等大量模型。',
    docsUrl: 'https://openrouter.ai/docs/api_reference/overview',
    recommended: true
  },
  {
    id: 'commandcode',
    label: 'Command Code',
    vendor: 'Command Code',
    baseUrl: 'https://api.commandcode.ai/provider/v1',
    protocol: 'responses',
    authMode: 'token',
    note: '示例 Responses 中转地址，Token 通常形如 user_...；请替换为你自己的网关。',
    recommended: true
  },
  {
    id: 'openai',
    label: 'OpenAI（内置）',
    vendor: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    protocol: 'responses',
    authMode: 'openai',
    note: '使用 Codex 的 ChatGPT 登录态或 OPENAI_API_KEY，不写入 model_providers。',
    docsUrl: 'https://developers.openai.com/codex/config-advanced',
    builtin: true,
    recommended: true
  },
  {
    id: 'azure',
    label: 'Azure OpenAI',
    vendor: 'Microsoft Azure',
    baseUrl: 'https://YOUR_RESOURCE.openai.azure.com/openai',
    protocol: 'responses',
    authMode: 'token',
    envKey: 'AZURE_OPENAI_API_KEY',
    queryParams: { 'api-version': '2025-04-01-preview' },
    note: '把 YOUR_RESOURCE 换成你的 Azure 资源名；api-version 可按需调整。',
    docsUrl: 'https://developers.openai.com/codex/config-advanced'
  },
  {
    id: 'deepseek',
    label: 'DeepSeek（官方）',
    vendor: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    protocol: 'chat',
    authMode: 'token',
    envKey: 'DEEPSEEK_API_KEY',
    note: '官方文档目前以 Chat Completions 为主，直连 Codex 需要 Responses 中转/网关。',
    docsUrl: 'https://api-docs.deepseek.com/'
  },
  {
    id: 'moonshot',
    label: 'Moonshot / Kimi',
    vendor: 'Moonshot',
    baseUrl: 'https://api.moonshot.cn/v1',
    protocol: 'chat',
    authMode: 'token',
    envKey: 'MOONSHOT_API_KEY',
    note: '官方为 OpenAI 兼容 Chat 接口，需确认是否提供 /responses。'
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    vendor: 'Zhipu',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    protocol: 'chat',
    authMode: 'token',
    envKey: 'ZHIPU_API_KEY',
    note: '官方为 Chat 接口，需确认 Responses 兼容性。'
  },
  {
    id: 'qwen',
    label: '通义千问 / DashScope',
    vendor: 'Alibaba Cloud',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    protocol: 'chat',
    authMode: 'token',
    envKey: 'DASHSCOPE_API_KEY',
    note: 'OpenAI 兼容 Chat 接口，需确认 Responses 兼容性。'
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow',
    vendor: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    protocol: 'chat',
    authMode: 'token',
    envKey: 'SILICONFLOW_API_KEY',
    note: 'OpenAI 兼容 Chat 接口，需确认 Responses 兼容性。'
  },
  {
    id: 'xai',
    label: 'xAI Grok',
    vendor: 'xAI',
    baseUrl: 'https://api.x.ai/v1',
    protocol: 'chat',
    authMode: 'token',
    envKey: 'XAI_API_KEY',
    note: '官方接口以 Chat 为主，需确认 Responses 兼容性。'
  },
  {
    id: 'groq',
    label: 'Groq',
    vendor: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    protocol: 'chat',
    authMode: 'token',
    envKey: 'GROQ_API_KEY',
    note: 'OpenAI 兼容 Chat 接口，需确认 Responses 兼容性。'
  },
  {
    id: 'mistral',
    label: 'Mistral',
    vendor: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    protocol: 'chat',
    authMode: 'token',
    envKey: 'MISTRAL_API_KEY',
    note: '官方接口以 Chat 为主，需确认 Responses 兼容性。'
  },
  {
    id: 'together',
    label: 'Together AI',
    vendor: 'Together',
    baseUrl: 'https://api.together.xyz/v1',
    protocol: 'chat',
    authMode: 'token',
    envKey: 'TOGETHER_API_KEY',
    note: 'OpenAI 兼容 Chat 接口，需确认 Responses 兼容性。'
  },
  {
    id: 'ollama-local',
    label: 'Ollama（本地 / 自定义）',
    vendor: 'Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    protocol: 'oss',
    authMode: 'none',
    note: 'Codex 内置 OSS provider 使用 oss_provider = "ollama"；这里创建的是指向本地 /v1/responses 的自定义 provider。'
  },
  {
    id: 'lmstudio-local',
    label: 'LM Studio（本地 / 自定义）',
    vendor: 'LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    protocol: 'oss',
    authMode: 'none',
    note: 'Codex 内置 OSS provider 使用 oss_provider = "lmstudio"；这里创建的是指向本地 /v1/responses 的自定义 provider。'
  },
  {
    id: 'custom',
    label: '自定义 / 中转网关',
    vendor: 'Custom',
    baseUrl: '',
    protocol: 'responses',
    authMode: 'token',
    note: '填入任意兼容 Responses API 的网关地址。'
  }
]

export const TOP_LEVEL_VIEW_KEYS = [
  'openai_base_url',
  'approval_policy',
  'sandbox_mode',
  'oss_provider',
  'model_reasoning_summary',
  'model_verbosity',
  'model_context_window'
]

export const SENSITIVE_KEY_PATTERN =
  /experimental_bearer_token|(^|[._-])(api[_-]?key|access[_-]?token|auth[_-]?token|bearer[_-]?token|secret|password|authorization|cookie)([._-]|$)/i
