import { execFile } from 'node:child_process'
import type { CodexRunningInfo } from '../../shared/types'

let cached: { result: CodexRunningInfo; at: number } | null = null

export async function checkCodexProcess(force = false): Promise<CodexRunningInfo> {
  if (!force && cached && Date.now() - cached.at < 5000) {
    return cached.result
  }

  const result = await checkWithPowerShell().catch(() => checkWithTasklist())
  cached = { result, at: Date.now() }
  return result
}

async function checkWithPowerShell(): Promise<CodexRunningInfo> {
  const script = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "$items = @()",
    "foreach ($name in @('codex','ChatGPT')) {",
    '  Get-Process -Name $name -ErrorAction SilentlyContinue | ForEach-Object {',
    "    $path = ''",
    '    try { $path = $_.Path } catch {}',
    '    $items += [PSCustomObject]@{ name = $_.ProcessName; path = $path }',
    '  }',
    '}',
    '$items | ConvertTo-Json -Compress -Depth 3'
  ].join('; ')

  const output = await execFileText('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    script
  ])

  const trimmed = output.trim()
  if (!trimmed) return emptyResult()
  const parsed = JSON.parse(trimmed) as
    | { name?: string; path?: string }
    | Array<{ name?: string; path?: string }>
  const items = Array.isArray(parsed) ? parsed : [parsed]
  return summarize(
    items
      .filter((item) => item && typeof item.name === 'string')
      .map((item) => ({ name: item.name ?? '', path: item.path ?? '' }))
  )
}

async function checkWithTasklist(): Promise<CodexRunningInfo> {
  const output = await execFileText('tasklist.exe', ['/FO', 'CSV', '/NH'])
  const items: Array<{ name: string; path: string }> = []
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^"([^"]+)"/)
    if (!match) continue
    const name = match[1]
    if (/^(codex|ChatGPT)/i.test(name)) {
      items.push({ name, path: '' })
    }
  }
  return summarize(items)
}

function summarize(items: Array<{ name: string; path: string }>): CodexRunningInfo {
  const relevant = items.filter((item) => {
    if (/^codex/i.test(item.name)) return true
    if (/^ChatGPT$/i.test(item.name)) {
      return item.path === '' || /OpenAI\.Codex|Codex/i.test(item.path)
    }
    return false
  })

  const labels = Array.from(
    new Set(
      relevant.map((item) => {
        if (item.path) return `${item.name} (${item.path})`
        return item.name
      })
    )
  )

  return {
    running: labels.length > 0,
    processes: labels,
    checkedAt: new Date().toISOString()
  }
}

function emptyResult(): CodexRunningInfo {
  return { running: false, processes: [], checkedAt: new Date().toISOString() }
}

function execFileText(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout: 8000, encoding: 'utf8' }, (error, stdout) => {
      if (error) {
        reject(error)
        return
      }
      resolve(stdout)
    })
  })
}
