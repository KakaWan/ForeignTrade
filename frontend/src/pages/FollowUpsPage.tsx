/** Follow-ups page — status filters, company/employee linkage, edit modal, and jump to email composer. */

import { useState } from 'react';
import {
  Card, Table, Button, Input, Space, Tag, message, Typography, Dropdown, Row, Col,
  Badge, Empty, Popconfirm, Tooltip,
} from 'antd';
import {
  PlusOutlined, CheckOutlined, DeleteOutlined, EditOutlined,
  ClockCircleOutlined, ExclamationCircleOutlined, CloseCircleOutlined,
  MoreOutlined, SearchOutlined, ReloadOutlined, SendOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../store/useAppStore';
import { useCachedData } from '../hooks/useCachedData';
import { followUpApi } from '../api/followUps';
import type { FollowUp } from '../types';
import { useI18n } from '../i18n';
import { parseServerTime } from '../utils/date';
import QuickFollowUpModal from '../components/QuickFollowUpModal';
import { PageHeader } from '../components/layout/PageContainer';
import { colors } from '../theme/tokens';

const { Text } = Typography;

const statusConfig: Record<string, { color: string; icon: React.ReactNode; label: string }> = {
  pending: { color: '#4f46e5', icon: <ClockCircleOutlined />, label: '待跟进' },
  completed: { color: '#16a34a', icon: <CheckOutlined />, label: '已完成' },
  cancelled: { color: '#94a3b8', icon: <CloseCircleOutlined />, label: '已取消' },
  overdue: { color: '#dc2626', icon: <ExclamationCircleOutlined />, label: '已逾期' },
};

export default function FollowUpsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const followUpsPage = useAppStore((s) => s.followUpsPage);
  const setFollowUpsPage = useAppStore((s) => s.setFollowUpsPage);
  const setLetterGen = useAppStore((s) => s.setLetterGen);
  const invalidate = useAppStore((s) => s.invalidate);

  const { searchText, statusFilter } = followUpsPage;
  const setSearchText = (v: string) => setFollowUpsPage({ searchText: v });
  const setStatusFilter = (v: string | undefined) => setFollowUpsPage({ statusFilter: v });

  const { data: followUps, loading, refresh: refreshFollowUps } = useCachedData<FollowUp[]>(
    'followUps:all',
    'followUps',
    async () => followUpApi.list(),
    120_000,
    [],
  );
  const allFollowUps = followUps ?? [];

  const [modalOpen, setModalOpen] = useState(false);
  const [editingFollowUp, setEditingFollowUp] = useState<FollowUp | null>(null);
  const [selectedRowKeys, setSelectedRowKeys] = useState<number[]>([]);

  const handleStatusChange = async (id: number, status: string) => {
    try {
      await followUpApi.update(id, { status });
      message.success(t('状态已更新'));
      refreshFollowUps();
      invalidate(['dashboard']);
    } catch {
      message.error(t('更新失败'));
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await followUpApi.delete(id);
      message.success(t('已删除'));
      setSelectedRowKeys((prev) => prev.filter((k) => k !== id));
      refreshFollowUps();
      invalidate(['dashboard']);
    } catch {
      message.error(t('删除失败'));
    }
  };

  const handleWriteFollowUpEmail = (record: FollowUp) => {
    setLetterGen({
      activeTab: 'generate',
      selectedCompanyId: record.company_id || undefined,
      selectedEmployeeId: record.employee_id || undefined,
      activeLetterId: undefined,
    });
    navigate('/letter-generator');
  };

  const stats = {
    pending: allFollowUps.filter((f) => f.status === 'pending').length,
    overdue: allFollowUps.filter((f) => f.status === 'overdue').length,
    completed: allFollowUps.filter((f) => f.status === 'completed').length,
    cancelled: allFollowUps.filter((f) => f.status === 'cancelled').length,
  };

  const filteredData = allFollowUps.filter((f) => {
    if (statusFilter && f.status !== statusFilter) return false;
    if (searchText) {
      const q = searchText.toLowerCase();
      return (
        (f.title || '').toLowerCase().includes(q) ||
        (f.company_name || '').toLowerCase().includes(q) ||
        (f.employee_name || '').toLowerCase().includes(q) ||
        (f.notes || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const columns: ColumnsType<FollowUp> = [
    {
      title: t('提醒日期'),
      dataIndex: 'reminder_date',
      key: 'reminder_date',
      width: 135,
      sorter: (a, b) => (parseServerTime(a.reminder_date)?.valueOf() ?? 0) - (parseServerTime(b.reminder_date)?.valueOf() ?? 0),
      render: (d: string, record: FollowUp) => {
        const dt = parseServerTime(d);
        if (!dt) return <Text type="secondary">-</Text>;
        const isOverdue = record.status === 'pending' && dt.isBefore(dayjs(), 'day');
        return (
          <Space size={4}>
            {isOverdue && <ExclamationCircleOutlined style={{ color: '#dc2626', fontSize: 12 }} />}
            <Text style={{ fontSize: 13, color: isOverdue ? '#dc2626' : undefined }}>
              {dt.format('YYYY-MM-DD')}
            </Text>
          </Space>
        );
      },
    },
    {
      title: t('标题'),
      dataIndex: 'title',
      key: 'title',
      width: 210,
      ellipsis: true,
      render: (value: string) => <Text strong style={{ fontSize: 13 }}>{value || t('未命名')}</Text>,
    },
    {
      title: t('关联企业'),
      dataIndex: 'company_name',
      key: 'company_name',
      width: 160,
      ellipsis: true,
      render: (v: string) => v || <Text type="secondary">-</Text>,
    },
    {
      title: t('关联员工'),
      dataIndex: 'employee_name',
      key: 'employee_name',
      width: 130,
      ellipsis: true,
      render: (v: string) => v || <Text type="secondary">-</Text>,
    },
    {
      title: t('状态'),
      dataIndex: 'status',
      key: 'status',
      width: 100,
      align: 'center',
      render: (s: string) => {
        const cfg = statusConfig[s] || { color: '#94a3b8', label: s };
        return <Tag color={cfg.color} style={{ borderRadius: 12, fontSize: 12 }}>{t(cfg.label)}</Tag>;
      },
    },
    {
      title: t('备注'),
      dataIndex: 'notes',
      key: 'notes',
      ellipsis: true,
      render: (v: string) => v ? <Text style={{ fontSize: 12, color: '#64748b' }}>{v}</Text> : <Text type="secondary">-</Text>,
    },
    {
      title: t('操作'),
      key: 'actions',
      width: 120,
      fixed: 'right',
      align: 'center',
      render: (_: unknown, record: FollowUp) => {
        const menuItems: any[] = [];
        if (record.status === 'pending' || record.status === 'overdue') {
          menuItems.push({
            key: 'complete',
            icon: <CheckOutlined style={{ color: '#16a34a' }} />,
            label: t('标记完成'),
            onClick: () => handleStatusChange(record.id, 'completed'),
          });
        }
        if (record.status === 'pending') {
          menuItems.push({
            key: 'cancel',
            icon: <CloseCircleOutlined />,
            label: t('取消'),
            onClick: () => handleStatusChange(record.id, 'cancelled'),
          });
        }
        menuItems.push({
          key: 'edit',
          icon: <EditOutlined />,
          label: t('编辑'),
          onClick: () => {
            setEditingFollowUp(record);
            setModalOpen(true);
          },
        });
        menuItems.push({ type: 'divider' as const });
        menuItems.push({
          key: 'del',
          icon: <DeleteOutlined />,
          label: t('删除'),
          danger: true,
          onClick: () => handleDelete(record.id),
        });

        return (
          <Space size={2}>
            {(record.company_id || record.employee_id) && (
              <Tooltip title={t('写跟进邮件')}>
                <Button
                  size="small"
                  type="text"
                  icon={<SendOutlined style={{ color: '#4f46e5' }} />}
                  onClick={() => handleWriteFollowUpEmail(record)}
                />
              </Tooltip>
            )}
            <Dropdown menu={{ items: menuItems }} trigger={['click']}>
              <Button size="small" type="text" icon={<MoreOutlined />} />
            </Dropdown>
          </Space>
        );
      },
    },
  ];

  return (
    <div style={{ padding: '20px 24px', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <PageHeader
        title={t('跟进提醒')}
        icon={<ClockCircleOutlined style={{ color: colors.primary }} />}
        subtitle={t('跟踪客户开发节奏，点击状态卡筛选或直接跳转写跟进邮件')}
      />
      {/* Stats row */}
      <Row gutter={12} style={{ marginBottom: 16 }}>
        {Object.entries(stats).map(([key, count]) => {
          const cfg = statusConfig[key];
          return (
            <Col key={key}>
              <Card
                size="small"
                style={{
                  borderRadius: 10,
                  cursor: 'pointer',
                  border: statusFilter === key ? `2px solid ${cfg.color}` : '1px solid #e2e8f0',
                  minWidth: 100,
                  textAlign: 'center',
                }}
                onClick={() => setStatusFilter(statusFilter === key ? undefined : key)}
                styles={{ body: { padding: '8px 16px' } }}
              >
                <Space size={6}>
                  <Badge color={cfg.color} />
                  <Text type="secondary" style={{ fontSize: 12 }}>{t(cfg.label)}</Text>
                  <Text strong style={{ fontSize: 16, color: cfg.color }}>{count}</Text>
                </Space>
              </Card>
            </Col>
          );
        })}
      </Row>

      {/* Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <Space size={8}>
          <Input
            placeholder={t('搜索标题/企业/员工/备注')}
            prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
            allowClear
            style={{ width: 240 }}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          {statusFilter && (
            <Tag closable onClose={() => setStatusFilter(undefined)} color={statusConfig[statusFilter]?.color}>
              {t(statusConfig[statusFilter]?.label || '')}
            </Tag>
          )}
        </Space>
        <Space size={8}>
          {selectedRowKeys.length > 0 && (
            <>
              <Text type="secondary" style={{ fontSize: 12 }}>{t('已选 {count} 项', { count: selectedRowKeys.length })}</Text>
              <Dropdown
                menu={{
                  items: [
                    {
                      key: 'complete',
                      icon: <CheckOutlined style={{ color: '#16a34a' }} />,
                      label: t('批量标记完成'),
                      onClick: async () => {
                        try {
                          await followUpApi.batchUpdateStatus(selectedRowKeys, 'completed');
                          message.success(t('已完成 {count} 条', { count: selectedRowKeys.length }));
                          setSelectedRowKeys([]);
                          refreshFollowUps();
                          invalidate(['dashboard']);
                        } catch { message.error(t('批量更新失败')); }
                      },
                    },
                    {
                      key: 'cancel',
                      icon: <CloseCircleOutlined />,
                      label: t('批量取消'),
                      onClick: async () => {
                        try {
                          await followUpApi.batchUpdateStatus(selectedRowKeys, 'cancelled');
                          message.success(t('已取消 {count} 条', { count: selectedRowKeys.length }));
                          setSelectedRowKeys([]);
                          refreshFollowUps();
                          invalidate(['dashboard']);
                        } catch { message.error(t('批量更新失败')); }
                      },
                    },
                  ],
                }}
                trigger={['click']}
              >
                <Button icon={<MoreOutlined />} size="small">{t('批量操作')}</Button>
              </Dropdown>
              <Popconfirm
                title={t('确定删除 {count} 条提醒？', { count: selectedRowKeys.length })}
                onConfirm={async () => {
                  try {
                    await followUpApi.batchDelete(selectedRowKeys);
                    message.success(t('已删除 {count} 条', { count: selectedRowKeys.length }));
                    setSelectedRowKeys([]);
                    refreshFollowUps();
                    invalidate(['dashboard']);
                  } catch { message.error(t('批量删除失败')); }
                }}
              >
                <Button danger icon={<DeleteOutlined />} size="small">{t('批量删除')}</Button>
              </Popconfirm>
            </>
          )}
          <Button icon={<ReloadOutlined />} onClick={refreshFollowUps} loading={loading}>{t('刷新')}</Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              setEditingFollowUp(null);
              setModalOpen(true);
            }}
          >
            {t('新增提醒')}
          </Button>
        </Space>
      </div>

      {/* Table */}
      <div style={{ flex: 1, overflow: 'hidden' }}>
        <Table
          columns={columns}
          dataSource={filteredData}
          rowKey="id"
          loading={loading}
          scroll={{ y: 'calc(100vh - 340px)' }}
          rowSelection={{ selectedRowKeys, onChange: (keys) => setSelectedRowKeys(keys as number[]) }}
          pagination={{
            pageSize: 20,
            showTotal: (total) => <Text type="secondary" style={{ fontSize: 12 }}>{t('共 {count} 条', { count: total })}</Text>,
            style: { marginBottom: 0 },
          }}
          size="middle"
          locale={{ emptyText: <Empty description={t('暂无跟进提醒')} image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
          style={{ background: '#fff', borderRadius: 8, overflow: 'hidden' }}
        />
      </div>

      {/* Create / Edit Modal with Company & Employee linkage */}
      <QuickFollowUpModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingFollowUp(null);
        }}
        editingFollowUp={editingFollowUp}
        onSuccess={() => refreshFollowUps()}
      />
    </div>
  );
}
