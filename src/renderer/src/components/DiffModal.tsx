import { Empty, Modal, Spin, Typography } from 'antd'

export function DiffModal({
  open,
  title,
  diff,
  changed,
  loading,
  onCancel,
  onOk,
  okText = '确认',
  danger
}: {
  open: boolean
  title: string
  diff: string
  changed: boolean
  loading?: boolean
  onCancel: () => void
  onOk?: () => void
  okText?: string
  danger?: boolean
}) {
  return (
    <Modal
      open={open}
      title={title}
      width={1040}
      onCancel={onCancel}
      onOk={onOk}
      okText={okText}
      cancelText="取消"
      okButtonProps={{ danger }}
      destroyOnHidden
      styles={{ body: { maxHeight: '62vh', overflow: 'auto', paddingTop: 8 } }}
    >
      {loading ? (
        <div className="center-block">
          <Spin />
        </div>
      ) : !changed || !diff.trim() ? (
        <Empty description="没有差异" />
      ) : (
        <>
          <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
            密钥与敏感字段已在预览中脱敏；实际写入不会打码。
          </Typography.Paragraph>
          <pre className="diff-view">
            {diff.split('\n').map((line, index) => {
              const className =
                line.startsWith('+') && !line.startsWith('+++')
                  ? 'diff-add'
                  : line.startsWith('-') && !line.startsWith('---')
                    ? 'diff-del'
                    : line.startsWith('@@')
                      ? 'diff-hunk'
                      : undefined
              return (
                <div key={index} className={className}>
                  {line || ' '}
                </div>
              )
            })}
          </pre>
        </>
      )}
    </Modal>
  )
}
