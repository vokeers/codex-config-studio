import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { PropsWithChildren } from 'react'
import { Alert, App as AntApp, Button, Modal, Space, Tag, Typography } from 'antd'
import type { AppSettings, CodexSnapshot, MutationOptions, ThemeMode } from '@shared/types'
import { api, errorMessage, isCodexRunningError, isConflictError } from '../lib/api'

type GuardAction = (options: MutationOptions) => Promise<unknown>

interface GuardState {
  action: GuardAction
  options: MutationOptions
  processes: string[]
  retrying: boolean
}

export interface AppContextValue {
  snapshot: CodexSnapshot | null
  loading: boolean
  busy: number
  refresh: (silent?: boolean) => Promise<void>
  runMutation: <T>(
    action: (options: MutationOptions) => Promise<T>,
    options?: MutationOptions
  ) => Promise<T | null>
  settings: AppSettings
  updateTheme: (theme: ThemeMode) => Promise<void>
  updateSettings: (patch: {
    codexHomeOverride?: string | null
    theme?: ThemeMode
    backupRetention?: number
  }) => Promise<void>
}

const AppContext = createContext<AppContextValue | null>(null)

export function useAppData(): AppContextValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('useAppData 必须在 AppProvider 内使用')
  return value
}

export function AppProvider({
  settings,
  onSettingsChange,
  children
}: PropsWithChildren<{
  settings: AppSettings
  onSettingsChange: (settings: AppSettings) => void
}>) {
  const { message, notification } = AntApp.useApp()
  const [snapshot, setSnapshot] = useState<CodexSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(0)
  const [guard, setGuard] = useState<GuardState | null>(null)
  const pendingRef = useRef<((value: unknown) => void) | null>(null)

  const refresh = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const next = await api.getSnapshot()
        setSnapshot(next)
      } catch (error) {
        notification.error({
          message: '读取配置失败',
          description: errorMessage(error),
          duration: 8
        })
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [notification]
  )

  useEffect(() => {
    void refresh()
  }, [refresh])

  const runMutation = useCallback(
    async <T,>(
      action: (options: MutationOptions) => Promise<T>,
      options: MutationOptions = {}
    ): Promise<T | null> => {
      setBusy((value) => value + 1)
      try {
        const result = await action(options)
        await refresh(true)
        return result
      } catch (error) {
        if (isCodexRunningError(error)) {
          return await new Promise<T | null>((resolve) => {
            pendingRef.current = resolve as (value: unknown) => void
            setGuard({
              action: action as GuardAction,
              options,
              processes: error.details?.processes ?? [],
              retrying: false
            })
          })
        }
        if (isConflictError(error)) await refresh(true)
        notification.error({
          message: '操作失败',
          description: errorMessage(error),
          duration: 10
        })
        return null
      } finally {
        setBusy((value) => value - 1)
      }
    },
    [notification, refresh]
  )

  const finishGuard = async (force: boolean): Promise<void> => {
    const current = guard
    if (!current) return
    setGuard({ ...current, retrying: true })
    try {
      const result = await current.action({ ...current.options, force })
      await refresh(true)
      message.success(force ? '已强制写入配置' : '已应用配置')
      pendingRef.current?.(result)
      pendingRef.current = null
      setGuard(null)
    } catch (error) {
      if (!force && isCodexRunningError(error)) {
        setGuard({
          ...current,
          processes: error.details?.processes ?? current.processes,
          retrying: false
        })
        message.warning('Codex 仍在运行，请先完全退出后再重新检测')
        return
      }
      notification.error({
        message: '写入失败',
        description: errorMessage(error),
        duration: 10
      })
      pendingRef.current?.(null)
      pendingRef.current = null
      setGuard(null)
    }
  }

  const retryAfterExit = async (): Promise<void> => {
    if (!guard) return
    setGuard({ ...guard, retrying: true })
    try {
      const status = await api.checkCodexProcess()
      if (status.running) {
        setGuard({ ...guard, processes: status.processes, retrying: false })
        message.warning('Codex 仍在运行，请先完全退出')
        return
      }
      await finishGuard(false)
    } catch (error) {
      setGuard({ ...guard, retrying: false })
      notification.error({
        message: '检测进程失败',
        description: errorMessage(error)
      })
    }
  }

  const cancelGuard = (): void => {
    pendingRef.current?.(null)
    pendingRef.current = null
    setGuard(null)
  }

  const updateTheme = async (theme: ThemeMode): Promise<void> => {
    try {
      const next = await api.updateSettings({ theme })
      onSettingsChange(next)
    } catch (error) {
      notification.error({
        message: '保存主题失败',
        description: errorMessage(error)
      })
    }
  }

  const updateSettings = async (patch: {
    codexHomeOverride?: string | null
    theme?: ThemeMode
    backupRetention?: number
  }): Promise<void> => {
    try {
      const next = await api.updateSettings(patch)
      onSettingsChange(next)
      await refresh(true)
    } catch (error) {
      notification.error({
        message: '保存设置失败',
        description: errorMessage(error)
      })
      throw error
    }
  }

  return (
    <AppContext.Provider
      value={{
        snapshot,
        loading,
        busy,
        refresh,
        runMutation,
        settings,
        updateTheme,
        updateSettings
      }}
    >
      {children}
      <Modal
        open={Boolean(guard)}
        title="Codex 正在运行"
        mask={{ closable: false }}
        keyboard={false}
        onCancel={cancelGuard}
        footer={[
          <Button key="cancel" onClick={cancelGuard}>
            取消
          </Button>,
          <Button
            key="force"
            danger
            onClick={() => void finishGuard(true)}
            loading={guard?.retrying}
          >
            仍然写入（不推荐）
          </Button>,
          <Button
            key="retry"
            type="primary"
            onClick={() => void retryAfterExit()}
            loading={guard?.retrying}
          >
            重新检测
          </Button>
        ]}
      >
        <Space orientation="vertical" size={12} style={{ width: '100%' }}>
          <Alert
            type="warning"
            showIcon
            title="建议先完全退出 Codex"
            description="Codex 运行时可能回写配置文件，导致刚写入的配置被覆盖。退出后点击“重新检测”，工具会再次校验配置文件哈希。"
          />
          <div>
            <Typography.Text type="secondary">检测到的进程</Typography.Text>
            <div style={{ marginTop: 8 }}>
              <Space wrap>
                {(guard?.processes ?? []).map((process) => (
                  <Tag key={process}>{process}</Tag>
                ))}
              </Space>
            </div>
          </div>
        </Space>
      </Modal>
    </AppContext.Provider>
  )
}
