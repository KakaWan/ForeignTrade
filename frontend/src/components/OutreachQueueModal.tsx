/** Reusable Modal for Creating / Editing a Multi-Contact Outreach Queue Item.
 *
 * Supports:
 * - Creating a "planned" placeholder (from CompaniesPage, PeoplePage, or Queue tab) with staggered date & angle memo
 * - Queueing a written email (from EmailComposer) as "queued" (ready to send)
 * - Editing an existing queue item's schedule, priority, status, angle memo, or target contact
 * - Automatic same-company cooldown & replied-colleague warnings via GET /dev-letters/company-plan/{company_id}
 */

import { useEffect, useState } from 'react';
import {
  Alert, Button, Col, DatePicker, Form, Input, Modal, Row, Select, Space, Tag, Typography, message,
} from 'antd';
import { BankOutlined, ScheduleOutlined, UserOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { devLetterApi } from '../api/devLetters';
import { companyApi } from '../api/companies';
import { employeeApi } from '../api/employees';
import { useAppStore } from '../store/useAppStore';
import type { Company, CompanyPlanSummary, DevLetter, Employee, QueueStatus } from '../types';
import { LETTER_STEPS } from '../types';
import { parseServerTime } from '../utils/date';
import { pickBestEmail } from '../utils/employeeHelpers';
import { useI18n } from '../i18n';

const { Text } = Typography;

export interface OutreachQueueModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: (item: DevLetter) => void;
  /** Pre-filled context (e.g. from CompaniesPage, PeoplePage, or EmailComposer) */
  companyId?: number;
  companyName?: string;
  employeeId?: number;
  employeeName?: string;
  defaultRecipientEmail?: string;
  /** Pre-filled email content when queueing directly from EmailComposer */
  defaultSubject?: string;
  defaultContent?: string;
  defaultBodyHtml?: string;
  defaultCc?: string;
  defaultBcc?: string;
  defaultStep?: number;
  defaultLanguage?: string;
  defaultQueueStatus?: QueueStatus;
  /** Existing DevLetter when editing a queue item or updating active draft to queued */
  editingItem?: DevLetter | null;
}

const DAY_PRESETS = [
  { label: '今天', days: 0 },
  { label: '+3 天', days: 3 },
  { label: '+5 天', days: 5 },
  { label: '+7 天', days: 7 },
  { label: '+14 天', days: 14 },
];

export default function OutreachQueueModal({
  open,
  onClose,
  onSuccess,
  companyId,
  companyName,
  employeeId,
  employeeName,
  defaultRecipientEmail,
  defaultSubject,
  defaultContent,
  defaultBodyHtml,
  defaultCc,
  defaultBcc,
  defaultStep,
  defaultLanguage = 'en',
  defaultQueueStatus,
  editingItem,
}: OutreachQueueModalProps) {
  const { t, lang } = useI18n();
  const invalidate = useAppStore((s) => s.invalidate);
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  const [companies, setCompanies] = useState<Company[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedCompId, setSelectedCompId] = useState<number | undefined>(companyId);
  const [selectedEmpId, setSelectedEmpId] = useState<number | undefined>(employeeId);
  const [planSummary, setPlanSummary] = useState<CompanyPlanSummary | null>(null);

  const isContextLocked = !editingItem && Boolean(companyId || employeeId);

  // Initialize form on open
  useEffect(() => {
    if (!open) return;
    setPlanSummary(null);

    if (editingItem) {
      setSelectedCompId(editingItem.company_id);
      setSelectedEmpId(editingItem.employee_id);
      const hasContent = Boolean((editingItem.content || '').trim());
      form.setFieldsValue({
        company_id: editingItem.company_id,
        employee_id: editingItem.employee_id,
        recipient_email: editingItem.recipient_email || '',
        queue_status: defaultQueueStatus || editingItem.queue_status || (hasContent ? 'queued' : 'planned'),
        priority: editingItem.priority ?? 2,
        step: editingItem.step ?? 1,
        scheduled_for: editingItem.scheduled_for ? parseServerTime(editingItem.scheduled_for) : dayjs().hour(9).minute(0).second(0),
        outreach_angle: editingItem.outreach_angle || '',
        subject: defaultSubject ?? editingItem.subject ?? '',
        content: defaultContent ?? editingItem.content ?? '',
        notes: editingItem.notes || '',
      });
    } else {
      setSelectedCompId(companyId);
      setSelectedEmpId(employeeId);
      const hasContent = Boolean((defaultContent || '').trim());
      form.setFieldsValue({
        company_id: companyId,
        employee_id: employeeId,
        recipient_email: defaultRecipientEmail || '',
        queue_status: defaultQueueStatus || (hasContent ? 'queued' : 'planned'),
        priority: 2,
        step: defaultStep || 1,
        scheduled_for: dayjs().hour(9).minute(0).second(0),
        outreach_angle: '',
        subject: defaultSubject || '',
        content: defaultContent || '',
        notes: '',
      });
    }

    if (!isContextLocked) {
      companyApi.list({ page: 1, page_size: 100, sort_by: 'name', sort_order: 'asc' })
        .then(async (res) => {
          let list = res.items || [];
          const targetCompId = editingItem?.company_id || companyId;
          if (targetCompId && !list.some((c) => c.id === targetCompId)) {
            try {
              const comp = await companyApi.get(targetCompId);
              list = [comp, ...list];
            } catch { /* ignore */ }
          }
          setCompanies(list);
        })
        .catch(() => {});
    }
  }, [
    open, editingItem, companyId, employeeId, defaultRecipientEmail,
    defaultSubject, defaultContent, defaultStep, defaultQueueStatus, isContextLocked, form,
  ]);

  // Load employees when selectedCompId changes (unlocked mode)
  useEffect(() => {
    if (!open || isContextLocked) return;
    if (selectedCompId) {
      employeeApi.list({ company_id: selectedCompId, page: 1, page_size: 100 })
        .then((res) => setEmployees(res.items || []))
        .catch(() => setEmployees([]));
    } else {
      setEmployees([]);
    }
  }, [open, isContextLocked, selectedCompId]);

  // Fetch company cooldown & smart staggered schedule date whenever company changes
  useEffect(() => {
    if (!open || !selectedCompId) {
      setPlanSummary(null);
      return;
    }
    devLetterApi.getCompanyPlan(selectedCompId, selectedEmpId)
      .then((summary) => {
        setPlanSummary(summary);
        // Auto-apply suggested staggered date when creating a new queue item
        if (!editingItem && summary.next_safe_date) {
          const suggested = parseServerTime(summary.next_safe_date);
          if (suggested) {
            form.setFieldValue('scheduled_for', suggested.hour(9).minute(0).second(0));
          }
        }
      })
      .catch(() => setPlanSummary(null));
  }, [open, selectedCompId, selectedEmpId, editingItem, form]);

  const handleSearchCompany = async (kw: string) => {
    try {
      const res = await companyApi.list({ search: kw || undefined, page: 1, page_size: 50, sort_by: 'name', sort_order: 'asc' });
      setCompanies(res.items || []);
    } catch { /* ignore */ }
  };

  const handleEmployeeChange = (empId: number | undefined) => {
    setSelectedEmpId(empId);
    if (!empId) return;
    const emp = employees.find((e) => e.id === empId);
    if (emp) {
      const best = pickBestEmail(emp);
      if (best) form.setFieldValue('recipient_email', best);
      if (!editingItem) {
        form.setFieldValue('step', Math.min((emp.letter_step || 0) + 1, 6));
      }
    }
  };

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      setSubmitting(true);
      const finalCompId = isContextLocked ? companyId : values.company_id;
      const finalEmpId = isContextLocked ? employeeId : values.employee_id;
      const scheduledIso = values.scheduled_for ? values.scheduled_for.toISOString() : null;

      let saved: DevLetter;
      const finalContent: string = values.content ?? '';
      if (editingItem) {
        const contentChangedInModal = finalContent !== (defaultContent ?? editingItem.content ?? '');
        const resolvedBodyHtml = contentChangedInModal
          ? ''
          : (defaultBodyHtml !== undefined ? defaultBodyHtml : editingItem.body_html);
        saved = await devLetterApi.update(editingItem.id, {
          company_id: finalCompId ?? undefined,
          employee_id: finalEmpId ?? undefined,
          recipient_email: values.recipient_email || undefined,
          subject: values.subject ?? editingItem.subject,
          content: finalContent,
          body_html: resolvedBodyHtml,
          cc: defaultCc !== undefined ? defaultCc : editingItem.cc,
          bcc: defaultBcc !== undefined ? defaultBcc : editingItem.bcc,
          step: values.step ?? undefined,
          queue_status: values.queue_status,
          scheduled_for: scheduledIso ?? undefined,
          priority: values.priority,
          outreach_angle: values.outreach_angle || undefined,
          notes: values.notes || undefined,
        });
        message.success(t('外联计划已更新'));
      } else {
        const resolvedBodyHtml = (defaultBodyHtml && finalContent === (defaultContent || ''))
          ? defaultBodyHtml
          : undefined;
        saved = await devLetterApi.create({
          company_id: finalCompId ?? undefined,
          employee_id: finalEmpId ?? undefined,
          recipient_email: values.recipient_email || undefined,
          subject: values.subject || undefined,
          content: finalContent,
          body_html: resolvedBodyHtml,
          cc: defaultCc || undefined,
          bcc: defaultBcc || undefined,
          step: values.step ?? 1,
          language: defaultLanguage,
          queue_status: values.queue_status,
          scheduled_for: scheduledIso,
          priority: values.priority,
          outreach_angle: values.outreach_angle || undefined,
          notes: values.notes || undefined,
        });
        message.success(values.queue_status === 'queued' ? t('已加入待发队列') : t('已加入外联计划'));
      }
      invalidate(['dashboard']);
      onSuccess?.(saved);
      onClose();
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return;
      const e = err as { _userMessage?: string; response?: { data?: { detail?: string } }; message?: string };
      message.error(`${t('保存失败')}: ${e?._userMessage || e?.response?.data?.detail || e?.message || ''}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={
        <Space>
          <ScheduleOutlined style={{ color: '#4f46e5' }} />
          <span>{editingItem ? t('编辑外联排期') : t('加入多点外联队列')}</span>
        </Space>
      }
      open={open}
      onOk={handleSubmit}
      onCancel={onClose}
      confirmLoading={submitting}
      okText={editingItem ? t('保存修改') : t('确认入队')}
      width={620}
      styles={{ body: { maxHeight: '70vh', overflowY: 'auto', paddingRight: 4 } }}
      destroyOnClose
    >
      {isContextLocked && (companyName || employeeName) && (
        <div
          style={{
            marginBottom: 12,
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
          <Text type="secondary" style={{ fontSize: 12 }}>{t('目标对象')}：</Text>
          {companyName && <Tag icon={<BankOutlined />} color="blue" style={{ margin: 0 }}>{companyName}</Tag>}
          {employeeName && <Tag icon={<UserOutlined />} color="geekblue" style={{ margin: 0 }}>{employeeName}</Tag>}
        </div>
      )}

      {/* Smart same-company cooldown & replied-colleague alerts */}
      {planSummary && planSummary.replied_colleagues.length > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12, fontSize: 12 }}
          message={t('同企业已有联系人进入跟进/合作：{names}', { names: planSummary.replied_colleagues.join('、') })}
          description={t('请确认是否仍需联系该企业其他同事，避免重复打扰。')}
        />
      )}

      {planSummary && (planSummary.in_cooldown || planSummary.active_queue_count > 0) && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12, fontSize: 12 }}
          message={
            planSummary.in_cooldown
              ? t('同企业防撞车提示：「{who}」近期已发过邮件，已按 {days} 天冷却期为您自动错峰排期', {
                  who: planSummary.last_employee_name || t('同事'),
                  days: planSummary.cooldown_days,
                })
              : t('该企业已有 {count} 条待发计划，已自动按 {days} 天间隔错峰排期', {
                  count: planSummary.active_queue_count,
                  days: planSummary.cooldown_days,
                })
          }
        />
      )}

      <Form form={form} layout="vertical" size="middle">
        {!isContextLocked && (
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item label={t('客户企业')} name="company_id" rules={[{ required: true, message: t('请选择客户企业') }]}>
                <Select
                  showSearch
                  allowClear
                  filterOption={false}
                  onSearch={handleSearchCompany}
                  placeholder={t('搜索并选择企业')}
                  onChange={(val) => {
                    setSelectedCompId(val);
                    setSelectedEmpId(undefined);
                    form.setFieldValue('employee_id', undefined);
                  }}
                  options={companies.map((c) => ({ label: c.name, value: c.id }))}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label={t('目标联系人')} name="employee_id" rules={[{ required: true, message: t('请选择目标联系人') }]}>
                <Select
                  showSearch
                  allowClear
                  disabled={!selectedCompId}
                  optionFilterProp="label"
                  placeholder={selectedCompId ? t('选择联系人') : t('请先选企业')}
                  onChange={handleEmployeeChange}
                  options={employees.map((e) => ({
                    label: e.position ? `${e.full_name} (${e.position})` : e.full_name,
                    value: e.id,
                  }))}
                />
              </Form.Item>
            </Col>
          </Row>
        )}

        <Row gutter={12}>
          <Col span={8}>
            <Form.Item label={t('队列状态')} name="queue_status">
              <Select
                options={[
                  { label: t('待撰写（先占坑）'), value: 'planned' },
                  { label: t('待发送（内容就绪）'), value: 'queued' },
                  { label: t('已暂停'), value: 'paused' },
                ]}
              />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item label={t('优先级')} name="priority">
              <Select
                options={[
                  { label: t('高（首选决策人）'), value: 1 },
                  { label: t('中（常规）'), value: 2 },
                  { label: t('低（备选）'), value: 3 },
                ]}
              />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item label={t('对应步骤')} name="step">
              <Select
                options={LETTER_STEPS.map((s) => ({
                  label: `${t('第 {step} 封', { step: s.step })} · ${lang === 'zh-CN' ? s.purpose : s.purpose_en}`,
                  value: s.step,
                }))}
              />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item label={t('计划发送日期')} name="scheduled_for">
          <DatePicker showTime={{ format: 'HH:mm' }} format="YYYY-MM-DD HH:mm" style={{ width: '100%' }} />
        </Form.Item>
        <div style={{ marginTop: -8, marginBottom: 14, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <Text type="secondary" style={{ fontSize: 12 }}>{t('快捷排期')}：</Text>
          {DAY_PRESETS.map((p) => (
            <Button
              key={p.days}
              size="small"
              onClick={() => form.setFieldValue('scheduled_for', dayjs().add(p.days, 'day').hour(9).minute(0).second(0))}
              style={{ fontSize: 11, height: 22, padding: '0 8px' }}
            >
              {t(p.label)}
            </Button>
          ))}
        </div>

        <Form.Item
          label={t('针对该联系人的切入角度 / 差异化备忘')}
          name="outreach_angle"
          tooltip={t('记录给这个人重点聊什么，后续进入写信页或 AI 生成时会自动参考，确保同企业不同人邮件内容不雷同')}
        >
          <Input placeholder={t('如：采购经理重点聊 MOQ 和 7 天快交期 / 产品总监聊无 PVC 环保认证')} />
        </Form.Item>

        <Row gutter={12}>
          <Col span={12}>
            <Form.Item label={t('收件人邮箱')} name="recipient_email">
              <Input placeholder="name@company.com" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label={t('预设主题（可选）')} name="subject">
              <Input placeholder={t('可先留空，撰写时再填')} />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item
          label={t('邮件正文（可选）')}
          name="content"
          tooltip={t('可直接预先写好发给该联系人的专属内容（填写后自动切换为「待发送」）；留空则先占坑，后续再到写信页用 AI 或编辑器完善')}
        >
          <Input.TextArea
            rows={5}
            placeholder={t('可先留空（仅占坑），或直接预先写好发给该联系人的定制邮件内容...')}
            onChange={(e) => {
              const hasText = Boolean(e.target.value.trim());
              const curStatus = form.getFieldValue('queue_status');
              if (hasText && curStatus === 'planned') {
                form.setFieldValue('queue_status', 'queued');
              } else if (!hasText && curStatus === 'queued') {
                form.setFieldValue('queue_status', 'planned');
              }
            }}
          />
        </Form.Item>

        <Form.Item label={t('备注')} name="notes" style={{ marginBottom: 0 }}>
          <Input.TextArea rows={2} placeholder={t('其他补充说明...')} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
