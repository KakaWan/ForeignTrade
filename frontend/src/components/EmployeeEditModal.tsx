/** Shared Employee Edit Modal — reused across CompaniesPage (drawer) and PeoplePage. */

import { useCallback, useEffect, useRef, useState } from 'react';
import dayjs from 'dayjs';
import {
  AutoComplete, Col, DatePicker, Form, Input, Modal, Row, Select, Space, message,
} from 'antd';
import { EditOutlined } from '@ant-design/icons';
import { companyApi } from '../api/companies';
import { employeeApi } from '../api/employees';
import { CONTACT_STATUS_CONFIG, LETTER_STEPS } from '../types';
import type { Employee } from '../types';
import { useI18n } from '../i18n';

export interface EmployeeEditModalProps {
  /** Employee to edit; modal opens whenever non-null. */
  employee: Employee | null;
  onClose: () => void;
  /** Called with the updated Employee after a successful save. */
  onSaved?: (updated: Employee) => void;
  /** Allow reassigning the employee's company (true on PeoplePage, false inside Company drawer). */
  allowCompanyChange?: boolean;
  /** Frequently used positions for AutoComplete suggestions. */
  frequentPositions?: string[];
}

export default function EmployeeEditModal({
  employee,
  onClose,
  onSaved,
  allowCompanyChange = false,
  frequentPositions = [],
}: EmployeeEditModalProps) {
  const { t, lang } = useI18n();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [companyOptions, setCompanyOptions] = useState<{ label: string; value: number }[]>([]);
  const [companySearchLoading, setCompanySearchLoading] = useState(false);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleCompanySearch = useCallback((keyword: string) => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(async () => {
      setCompanySearchLoading(true);
      try {
        const res = await companyApi.list({
          page: 1,
          page_size: 50,
          search: keyword || undefined,
          sort_by: 'name',
          sort_order: 'asc',
        });
        setCompanyOptions(res.items.map((c) => ({ label: c.name, value: c.id })));
      } catch {
        /* ignore */
      } finally {
        setCompanySearchLoading(false);
      }
    }, 250);
  }, []);

  useEffect(() => {
    if (!employee) return;
    let cancelled = false;

    const populate = (target: Employee) => {
      if (cancelled) return;
      if (allowCompanyChange && target.company_id && target.company_name) {
        setCompanyOptions((prev) =>
          prev.some((o) => o.value === target.company_id)
            ? prev
            : [{ label: target.company_name!, value: target.company_id! }, ...prev],
        );
      }
      form.setFieldsValue({
        company_id: target.company_id,
        full_name: target.full_name,
        position: target.position,
        contact_status: target.contact_status || 'new',
        letter_step: target.letter_step ?? 0,
        phone: target.phone,
        whatsapp: target.whatsapp,
        personal_email: target.personal_email,
        linkedin: target.linkedin,
        notes: target.notes,
        birthday: target.birthday ? dayjs(target.birthday) : undefined,
      });
    };

    populate(employee);
    if (allowCompanyChange) handleCompanySearch('');

    // Fetch latest full employee record to avoid stale list fields
    employeeApi.get(employee.id).then(populate).catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [employee, allowCompanyChange, form, handleCompanySearch]);

  const handleOk = async () => {
    if (!employee) return;
    try {
      const values = await form.validateFields();
      setSaving(true);
      const payload: Partial<Employee> & { company_id?: number | null } = {
        full_name: values.full_name,
        position: values.position || null,
        contact_status: values.contact_status || 'new',
        letter_step: values.letter_step ?? 0,
        phone: values.phone || null,
        whatsapp: values.whatsapp || null,
        personal_email: values.personal_email || null,
        linkedin: values.linkedin || null,
        notes: values.notes || null,
        birthday: values.birthday ? values.birthday.format('YYYY-MM-DD') : null,
      };
      if (allowCompanyChange) {
        payload.company_id = values.company_id || null;
      }
      const updated = await employeeApi.update(employee.id, payload as Partial<Employee>);
      message.success(t('员工信息已更新'));
      form.resetFields();
      onSaved?.(updated);
      onClose();
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return;
      const e = err as { _userMessage?: string; response?: { data?: { detail?: string } }; message?: string };
      message.error(`${t('保存员工信息失败')}: ${e?._userMessage || e?.response?.data?.detail || e?.message || ''}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={<Space><EditOutlined style={{ color: '#4f46e5' }} /> {t('编辑员工')}</Space>}
      open={!!employee}
      onOk={handleOk}
      onCancel={() => { form.resetFields(); onClose(); }}
      confirmLoading={saving}
      okText={t('保存')}
      width={520}
      destroyOnClose
    >
      <Form form={form} layout="vertical" size="middle">
        {allowCompanyChange && (
          <Form.Item label={t('所属企业')} name="company_id">
            <Select
              showSearch
              allowClear
              placeholder={t('输入关键字搜索企业...（可清空）')}
              filterOption={false}
              onSearch={handleCompanySearch}
              options={
                employee?.company_id && employee?.company_name && !companyOptions.some((o) => o.value === employee.company_id)
                  ? [{ label: employee.company_name, value: employee.company_id }, ...companyOptions]
                  : companyOptions
              }
              loading={companySearchLoading}
              notFoundContent={companySearchLoading ? t('搜索中...') : t('无匹配企业')}
            />
          </Form.Item>
        )}

        <Row gutter={12}>
          <Col span={12}>
            <Form.Item label={t('姓名')} name="full_name" rules={[{ required: true, message: t('请输入员工姓名') }]}>
              <Input placeholder="Alex Demo" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label={t('职位')} name="position">
              <AutoComplete
                options={frequentPositions.map((v) => ({ value: v }))}
                placeholder="CTO"
                filterOption={(input, option) => (option?.value ?? '').toLowerCase().includes(input.toLowerCase())}
              />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={12}>
          <Col span={12}>
            <Form.Item label={t('联系状态')} name="contact_status">
              <Select
                options={Object.entries(CONTACT_STATUS_CONFIG).map(([k, v]) => ({ label: t(v.label), value: k }))}
              />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label={t('开发进度')} name="letter_step">
              <Select
                options={[
                  { label: t('未开始 (0)'), value: 0 },
                  ...LETTER_STEPS.map((s) => ({
                    label: `${t('第 {step} 封', { step: s.step })} · ${lang === 'zh-CN' ? s.purpose : s.purpose_en}`,
                    value: s.step,
                  })),
                ]}
              />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={12}>
          <Col span={8}><Form.Item label={t('电话')} name="phone"><Input placeholder="+49 123 456789" /></Form.Item></Col>
          <Col span={8}><Form.Item label="WhatsApp" name="whatsapp"><Input placeholder="+49 987 654321" /></Form.Item></Col>
          <Col span={8}><Form.Item label={t('生日')} name="birthday"><DatePicker style={{ width: '100%' }} placeholder={t('选择生日')} format="YYYY-MM-DD" /></Form.Item></Col>
        </Row>

        <Form.Item label={t('个人邮箱')} name="personal_email"><Input placeholder="alex@example.com" /></Form.Item>
        <Form.Item label="LinkedIn" name="linkedin"><Input placeholder="https://linkedin.com/in/xxx" /></Form.Item>
        <Form.Item label={t('备注')} name="notes"><Input.TextArea rows={2} placeholder={t('个人备注...')} /></Form.Item>
      </Form>
    </Modal>
  );
}
