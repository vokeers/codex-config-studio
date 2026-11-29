# Codex Config Studio

一个面向 Windows 的 Codex 配置界面工具：管理 Responses 兼容供应商、`models.json` 模型目录、配置方案、MCP、插件、项目信任，并提供安全的差异预览、备份与恢复。

> 当前版本：`0.1.0`  
> 技术栈：Electron + React 19 + TypeScript + Ant Design 6

## 功能

- **概览**：当前供应商 / 模型 / 推理等级、配置健康检查、最近备份、快速切换。
- **供应商**：预设 OpenRouter、Command Code、Azure OpenAI、DeepSeek、Moonshot、GLM、Qwen、SiliconFlow、xAI、Groq、Mistral、Together、Ollama、LM Studio、自定义中转；Bearer Token / `env_key` / 无鉴权。
- **连接测试**：`GET /models` + 最小 `POST /responses`；优先测试当前模型；逐模型显示“通过 / 未通过 / 未测试”；支持一键测试全部模型（并发 3、实时进度、可停止）、一键导入全部支持模型，以及“测试并导入全部支持”一步完成。
- **模型目录**：完整编辑 `models.json`，兼容对象 / 字符串两种 `supported_reasoning_levels` 格式；未知字段保留；导入 / 导出 JSON。
- **一键切换**：只修改 `model`、`model_provider`、`model_catalog_json`、`model_reasoning_effort`，不触碰其他配置。
- **配置方案**：完整 `config.toml` + `models.json` 快照，使用 Windows DPAPI 加密存储；应用前展示差异并自动备份。
- **MCP**：可视化编辑 `mcp_servers`，支持命令、URL、参数、环境变量、工具允许 / 禁用列表和高级 JSON。
- **插件与项目**：插件开关、项目 `trust_level`、插件市场只读列表、常用 `[desktop]` 设置。
- **备份恢复**：每次写入前自动备份；查看差异、恢复、删除；保留数量可配置。
- **原始配置**：直接编辑 `config.toml` / `models.json`，带语法校验、差异预览、明文二次确认。
- **安全机制**：密钥掩码、主进程持有密钥、文件哈希冲突检测、原子写入、Codex 运行中拦截。

## 关键限制：Codex 只接受 Responses API

Codex 的自定义 provider 目前只支持 `wire_api = "responses"`。因此：

- OpenRouter、Command Code、Azure OpenAI、自建 Responses 网关通常可直接使用。
- DeepSeek、Anthropic、Gemini、Moonshot、Qwen、GLM 等官方接口多为 Chat Completions / 其他协议，**需要中转或网关**才能在 Codex 中使用。
- 本工具不做协议转换；连接测试会明确显示某个模型是否通过 Responses 测试。

参考：
- [Codex 配置参考](https://developers.openai.com/codex/config-reference)
- [OpenRouter API 文档](https://openrouter.ai/docs/api_reference/overview)
- [DeepSeek API 文档](https://api-docs.deepseek.com/)

## 安全说明

- API Key 会写入 `~/.codex/config.toml` 的 `experimental_bearer_token`（与当前 Codex 用法一致），属于明文；请确保 Windows 账户和目录权限安全。
- 备份是 `config.toml` 的原始副本，**包含明文密钥**，请勿分享 `backups` 目录。
- 配置方案默认使用 Windows DPAPI 加密；如果系统加密不可用，会以明文保存并在界面标记。
- 写入时会检测 Codex 进程；建议完全退出 Codex 后再应用配置。
- 写入前会比较配置文件哈希；若被外部修改，会拒绝覆盖并要求重新加载。
- 只修改受管段落，插件、MCP、项目、市场等无关配置逐字节保留。

## 开发

环境要求：Windows、Node.js 24+、npm 11+。

```powershell
npm.cmd install
node .\node_modules\electron\install.js   # 如果 npm 的 install-scripts 策略跳过了 Electron 下载
npm.cmd run dev
```

常用命令：

```powershell
npm.cmd run typecheck   # TypeScript 类型检查
npm.cmd test            # Vitest 单元测试
npm.cmd run build       # 构建 main / preload / renderer
npm.cmd run dist        # 打包免安装 portable exe
```

构建产物位于 `release/`。

## 测试

当前包含 32 个单元测试：

- TOML 分段编辑：修改顶部字段 / 替换 provider / 删除 provider / 保留无关段落 / CRLF / Windows 项目路径。
- `models.json`：对象与字符串推理格式、新增模型、重复 slug、导入、删除。
- ConfigService：加载、切换、保存供应商、保存模型、密钥脱敏、备份恢复、配置方案、MCP / 插件 / 项目 / 桌面编辑、外部冲突检测、Codex 运行中拦截、`requires_openai_auth` 保留、空 CODEX_HOME 首次创建。
- 连接测试：模拟 `/models` + `/responses` 端点，验证“当前模型优先”“失败状态”“跳过测试不误报”“单模型测试”。
- 差异脱敏：原始 TOML 与 unified diff 中的 Bearer Token、`.env` 密钥均会打码。

## 目录

```text
src/
  main/                 Electron 主进程与 Codex 文件服务
    services/           TOML / models.json / 备份 / 快照 / 连接测试
  preload/              contextBridge API
  renderer/             React 界面
  shared/               类型、常量、IPC 通道、zod 校验
tests/fixtures/         脱敏测试配置
```

## 说明

- 本项目不修改 `auth.json` 或 Codex 登录态。
- 配置文件位置默认是 `%USERPROFILE%\.codex`，也可在设置的“测试模式”中指定其他 `CODEX_HOME`。
- 如果 Codex 更新导致 `models.json` 字段变化，工具会保留未知字段；保存前会进行语法校验。
