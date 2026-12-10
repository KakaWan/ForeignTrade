/** Shared Email Verification status icon with optional click-to-change dropdown. */

import { Dropdown, Tooltip } from 'antd';
import { CheckOutlined, QuestionOutlined } from '@ant-design/icons';
import { useI18n } from '../i18n';

export const EMAIL_VERIFY_STATUS_OPTIONS = [
  { value: 'valid', label: '有效', color: '#16a34a' },
  { value: 'likely_valid', label: '可能有效', color: '#2563eb' },
  { value: 'unknown', label: '未知', color: '#94a3b8' },
] as const;

export interface EmailVerifyIconProps {
  status: string;
  onStatusChange?: (newStatus: string) => void;
  size?: number;
}

export default function EmailVerifyIcon({
  status,
  onStatusChange,
  size = 13,
}: EmailVerifyIconProps) {
  const { t } = useI18n();
  const icon = status === 'valid'
    ? <CheckOutlined style={{ color: '#16a34a', fontSize: size }} />
    : status === 'likely_valid'
      ? <QuestionOutlined style={{ color: '#2563eb', fontSize: Math.max(size - 1, 12) }} />
      : <QuestionOutlined style={{ color: '#94a3b8', fontSize: Math.max(size - 1, 12) }} />;

  if (!onStatusChange) {
    const label = EMAIL_VERIFY_STATUS_OPTIONS.find((o) => o.value === status)?.label || '未知';
    return <Tooltip title={t(label)}>{icon}</Tooltip>;
  }

  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items: EMAIL_VERIFY_STATUS_OPTIONS.map((opt) => ({
          key: opt.value,
          label: t(opt.label),
          icon: status === opt.value
            ? <CheckOutlined style={{ color: opt.color }} />
            : <span style={{ width: 14, display: 'inline-block' }} />,
        })),
        onClick: ({ key }) => {
          if (key !== status) onStatusChange(key);
        },
        selectedKeys: [status],
      }}
    >
      <Tooltip title={t('点击修改状态')}>
        <span
          style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
          onClick={(ev) => ev.stopPropagation()}
        >
          {icon}
        </span>
      </Tooltip>
    </Dropdown>
  );
}
