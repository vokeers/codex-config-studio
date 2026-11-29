import { useEffect, useState } from 'react'
import { Button, Input, Space } from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'

interface Row {
  key: string
  value: string
}

export function KeyValueEditor({
  value,
  onChange,
  keyPlaceholder = '名称',
  valuePlaceholder = '值',
  addText = '添加一行'
}: {
  value?: Record<string, string>
  onChange?: (value: Record<string, string>) => void
  keyPlaceholder?: string
  valuePlaceholder?: string
  addText?: string
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    Object.entries(value ?? {}).map(([key, item]) => ({ key, value: item }))
  )

  useEffect(() => {
    setRows(Object.entries(value ?? {}).map(([key, item]) => ({ key, value: item })))
  }, [value])

  const emit = (next: Row[]): void => {
    setRows(next)
    const result: Record<string, string> = {}
    for (const row of next) {
      if (row.key.trim() !== '') result[row.key.trim()] = row.value
    }
    onChange?.(result)
  }

  return (
    <div className="kv-editor">
      {rows.map((row, index) => (
        <Space.Compact key={index} block className="kv-row">
          <Input
            placeholder={keyPlaceholder}
            value={row.key}
            onChange={(event) => {
              const next = [...rows]
              next[index] = { ...row, key: event.target.value }
              emit(next)
            }}
          />
          <Input
            placeholder={valuePlaceholder}
            value={row.value}
            onChange={(event) => {
              const next = [...rows]
              next[index] = { ...row, value: event.target.value }
              emit(next)
            }}
          />
          <Button
            icon={<DeleteOutlined />}
            onClick={() => emit(rows.filter((_, itemIndex) => itemIndex !== index))}
            aria-label="删除"
          />
        </Space.Compact>
      ))}
      <Button
        type="dashed"
        icon={<PlusOutlined />}
        onClick={() => setRows([...rows, { key: '', value: '' }])}
        block
      >
        {addText}
      </Button>
    </div>
  )
}
