export type PageId =
  | 'overview'
  | 'providers'
  | 'models'
  | 'snapshots'
  | 'mcp'
  | 'plugins'
  | 'backups'
  | 'raw'
  | 'settings'

export const PAGE_INFO: Record<PageId, { title: string; description: string }> = {
  overview: {
    title: '概览',
    description: '当前模型、供应商与配置健康状态'
  },
  providers: {
    title: '供应商',
    description: '管理 Responses 兼容端点、鉴权与连接测试'
  },
  models: {
    title: '模型目录',
    description: '编辑 models.json 中的模型定义与推理能力'
  },
  snapshots: {
    title: '配置方案',
    description: '保存完整配置快照，一键切换不同工作环境'
  },
  mcp: {
    title: 'MCP 服务',
    description: '可视化管理 MCP 服务器、环境变量与工具权限'
  },
  plugins: {
    title: '插件与项目',
    description: '管理插件开关、项目信任、市场与桌面设置'
  },
  backups: {
    title: '备份恢复',
    description: '每次写入前自动备份，可查看差异并一键恢复'
  },
  raw: {
    title: '原始配置',
    description: '直接编辑 config.toml 与 models.json，带校验和差异预览'
  },
  settings: {
    title: '设置',
    description: 'CODEX_HOME、主题、备份保留与安全说明'
  }
}
