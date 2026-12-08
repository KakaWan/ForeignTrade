/** Reusable modal to create or edit a Follow-Up reminder with Company/Employee linkage. */

import { useEffect, useState } from 'react';
import {
  Modal, Form, Input, DatePicker, Select, Space, Button, message, Typography, Tag,
} from 'antd';
import { CalendarOutlined, BankOutlined, UserOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { followUpApi } from '../api/followUps';
import { companyApi } from '../api/companies';
import { employeeApi } from '../api/employees';
import { useAppStore } from '../store/useAppStore';
import type { Company, Employee, FollowUp } from '../types';
import { useI18n } from '../i18n';
import { parseServerTime } from '../utils/date';

const { Text } = Typography;

export interface QuickFollowUpModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: (followUp: FollowUp) => void;
  /** Pre-filled context (e.g. from CompaniesPage, PeoplePage, or post-send LetterGeneratorPage) */
  companyId?: number;
  companyName?: string;
  employeeId?: number;
  employeeName?: string;
  defaultTitle?: string;
  defaultNotes?: string;
  defaultDaysOffset?: number;
  /** Pass an existing follow-up to edit instead of creating */
  editingFollowUp?: FollowUp | null;
}

const DAY_PRESETS = [
  { label: '+3 天', days: 3 },
  { label: '+5 天', days: 5 },
  { label: '+7 天', days: 7 },
  { label: '+14 天', days: 14 },
  { label: '+30 天', days: 30 },
];

export default function QuickFollowUpModal({
  open,
  onClose,
  onSuccess,
  companyId,
  companyName,
  employeeId,
  employeeName,
  defaultTitle,
  defaultNotes,
  defaultDaysOffset = 3,
  editingFollowUp,
}: QuickFollowUpModalProps) {
  const { t } = useI18n();
  const invalidate = useAppStore((s) => s.invalidate);
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  // Company / Employee selectors (used when not locked or when editing)
  const [companies, setCompanies] = useState<Company[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedCompId, setSelectedCompId] = useState<number | undefined>(companyId);

  const isContextLocked = !editingFollowUp && Boolean(companyId || employeeId);

  useEffect(() => {
    if (!open) return;

    if (editingFollowUp) {
      setSelectedCompId(editingFollowUp.company_id);
      form.setFieldsValue({
        title: editingFollowUp.title || '',
        company_id: editingFollowUp.company_id,
        employee_id: editingFollowUp.employee_id,
        reminder_date: editingFollowUp.reminder_date ? parseServerTime(editingFollowUp.reminder_date) : dayjs().add(3, 'day'),
        notes: editingFollowUp.notes || '',
      });
    } else {
      setSelectedCompId(companyId);
      form.setFieldsValue({
        title: defaultTitle || '',
        company_id: companyId,
        employee_id: employeeId,
        reminder_date: dayjs().add(defaultDaysOffset, 'day').hour(9).minute(0).second(0),
        notes: defaultNotes || '',
      });
    }

    if (!isContextLocked) {
      companyApi.list({ page: 1, page_size: 100 })
        .then((res) => setCompanies(res.items || []))
        .catch(() => {});
    }
  }, [open, editingFollowUp, companyId, employeeId, defaultTitle, defaultNotes, defaultDaysOffset, isContextLocked, form]);

  useEffect(() => {
    if (!open || isContextLocked) return;
    if (selectedCompId) {
      employeeApi.list({ company_id: selectedCompId, page: 1, page_size: 100 })
        .then((res) => setEmployees(res.items || []))
        .catch(() => {});
    } else {
      employeeApi.list({ page: 1, page_size: 100 })
        .then((res) => setEmployees(res.items || []))
        .catch(() => {});
    }
  }, [open, isContextLocked, selectedCompId]);

  const handleSearchCompany = async (kw: string) => {
    try {
      const res = await companyApi.list({ search: kw || undefined, page: 1, page_size: 50 });
      setCompanies(res.items || []);
    } catch { /* ignore */ }
  };

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      setSubmitting(true);
      const payload = {
        title: values.title,
        company_id: isContextLocked ? companyId : values.company_id,
        employee_id: isContextLocked ? employeeId : values.employee_id,
        reminder_date: values.reminder_date.toISOString(),
        notes: values.notes || undefined,
      };
      let saved: FollowUp;
      if (editingFollowUp) {
        saved = await followUpApi.update(editingFollowUp.id, payload);
        message.success(t('跟进提醒已更新'));
      } else {
        saved = await followUpApi.create(payload);
        message.success(t('跟进提醒已创建'));
      }
      invalidate(['followUps', 'dashboard']);
      onSuccess?.(saved);
      onClose();
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return;
      message.error(t('保存跟进提醒失败'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={
        <Space>
          <CalendarOutlined style={{ color: '#4f46e5' }} />
          <span>{editingFollowUp ? t('编辑跟进提醒') : t('新增跟进提醒')}</span>
        </Space>
      }
      open={open}
      onOk={handleSubmit}
      onCancel={onClose}
      confirmLoading={submitting}
      okText={editingFollowUp ? t('保存') : t('创建提醒')}
      width={500}
      destroyOnClose
    >
      {isContextLocked && (companyName || employeeName) && (
        <div
          style={{
            marginBottom: 14,
            padding: '8px 12px',
            background: '#f8fafc',
            borderRadius: 8,
            border: '1px solid rgba(0,0,0,0.07)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 8,
            alignItems: 'center',
          }}
        >
          <Text type="secondary" style={{ fontSize: 12 }}>{t('关联对象')}：</Text>
          {companyName && (
            <Tag icon={<BankOutlined />} color="blue" style={{ margin: 0 }}>
              {companyName}
            </Tag>
          )}
          {employeeName && (
            <Tag icon={<UserOutlined />} color="geekblue" style={{ margin: 0 }}>
              {employeeName}
            </Tag>
          )}
        </div>
      )}

      <Form form={form} layout="vertical" size="middle">
        <Form.Item label={t('提醒标题')} name="title" rules={[{ required: true, message: t('请输入提醒标题') }]}>
          <Input placeholder={t('如：Step 2 爆款推荐跟进')} />
        </Form.Item>

        {!isContextLocked && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item label={t('关联企业')} name="company_id">
              <Select
                showSearch
                allowClear
                filterOption={false}
                onSearch={handleSearchCompany}
                placeholder={t('搜索并选择企业')}
                onChange={(val) => {
                  setSelectedCompId(val);
                  form.setFieldValue('employee_id', undefined);
                }}
                options={companies.map((c) => ({ label: c.name, value: c.id }))}
              />
            </Form.Item>
            <Form.Item label={t('关联联系人')} name="employee_id">
              <Select
                showSearch
                allowClear
                optionFilterProp="label"
                placeholder={t('选择联系人')}
                options={employees.map((e) => ({
                  label: e.position ? `${e.full_name} (${e.position})` : e.full_name,
                  value: e.id,
                }))}
              />
            </Form.Item>
          </div>
        )}

        <Form.Item label={t('提醒日期')} name="reminder_date" rules={[{ required: true, message: t('请选择提醒日期') }]}>
          <DatePicker showTime={{ format: 'HH:mm' }} format="YYYY-MM-DD HH:mm" style={{ width: '100%' }} />
        </Form.Item>

        <div style={{ marginTop: -8, marginBottom: 14, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <Text type="secondary" style={{ fontSize: 12 }}>{t('快捷设定')}：</Text>
          {DAY_PRESETS.map((p) => (
            <Button
              key={p.days}
              size="small"
              onClick={() =>
                form.setFieldValue('reminder_date', dayjs().add(p.days, 'day').hour(9).minute(0).second(0))
              }
              style={{ fontSize: 11, height: 22, padding: '0 8px' }}
            >
              {t(p.label)}
            </Button>
          ))}
        </div>

        <Form.Item label={t('备注')} name="notes" style={{ marginBottom: 0 }}>
          <Input.TextArea rows={3} placeholder={t('记录跟进要点、报价范围或下次沟通重点...')} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
