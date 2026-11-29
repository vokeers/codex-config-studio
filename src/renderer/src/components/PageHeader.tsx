import type { ReactNode } from 'react'
import { Space, Typography } from 'antd'

export function PageHeader({
  title,
  description,
  extra
}: {
  title: string
  description?: string
  extra?: ReactNode
}) {
  return (
    <div className="page-heading">
      <div className="page-heading-text">
        <Typography.Title level={3} className="page-title">
          {title}
        </Typography.Title>
        {description ? (
          <Typography.Paragraph className="page-description" ellipsis={{ rows: 2 }}>
            {description}
          </Typography.Paragraph>
        ) : null}
      </div>
      {extra ? <Space wrap>{extra}</Space> : null}
    </div>
  )
}
