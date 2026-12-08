/** Professional Email Template Editor Modal — matches EmailComposer's look & feel,
 *  with Subject field, wildcard insertion (scrollable menu), AI block presets,
 *  signature placeholders, and live email-client preview.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button, Col, Divider, Dropdown, Form, Input, Modal, Row, Segmented,
  Select, Space, Tag, Tooltip, Typography, message,
} from 'antd';
import {
  CodeOutlined, DesktopOutlined, EditOutlined, FileTextOutlined,
  IdcardOutlined, RobotOutlined,
} from '@ant-design/icons';
import { letterTemplateApi } from '../api/letterTemplates';
import type { Company, Employee, LetterTemplate, SenderProfile } from '../types';
import { colors } from '../theme/tokens';
import { useI18n } from '../i18n';
import { WILDCARD_GROUPS, buildWildcardMap, renderPreviewSegments, replaceWildcards } from '../utils/wildcards';
import { splitSubjectAndBody } from './EmailComposer';

const { Text } = Typography;

const AI_PRESETS = [
  {
    key: 'opening',
    label: '个性化破冰开场白',
    snippet: '{AI:根据客户企业 {CompanyName} 的行业 {CompanyIndustry} 与主营产品 {CompanyProducts}，写 2 句自然、不推销的破冰开场白}',
  },
  {
    key: 'pitch',
    label: '产品卖点推荐',
    snippet: '{AI:结合我方产品 {MyProducts} 与客户业务 {CompanyProducts}，用 3 个简洁要点介绍合作价值}',
  },
  {
    key: 'trust',
    label: '实力信任背书',
    snippet: '{AI:基于我方简介 {MyIntroduction}，写 2-3 句展示工厂实力、质量认证与交付保障}',
  },
  {
    key: 'cta',
    label: '温和回复号召 (CTA)',
    snippet: '{AI:写 1 句低压力的行动号召，询问对方是否方便寄送免费样册或报价单}',
  },
  {
    key: 'custom',
    label: '空白 AI 指令块',
    snippet: '{AI:在此填写让 AI 生成的具体要求}',
  },
];

const DEMO_FALLBACK_MAP: Record<string, string> = {
  FirstName: 'Alex',
  LastName: 'Meyer',
  FullName: 'Alex Meyer',
  Position: 'Purchasing Manager',
  CompanyName: 'Demo Flag Studio GmbH',
  CompanyIndustry: 'Digital Printing',
  CompanyCountry: 'Germany',
  CompanyProducts: 'Backlit Fabric, Display Banner',
  MyCompanyName: 'Your Company Ltd.',
  MyProducts: 'PVC-Free Eco Banner & Backlit Textiles',
  MyContactPerson: 'Lisa Wang',
  MyPhone: '+86 138 0000 0000',
  MyEmail: 'sales@yourcompany.com',
  MyWebsite: 'www.yourcompany.com',
};

export interface TemplateEditorModalProps {
  open: boolean;
  editingTemplate: LetterTemplate | null;
  onClose: () => void;
  onSaved: () => void;
  selectedCompany?: Company;
  selectedEmployee?: Employee | null;
  selectedProfile?: SenderProfile;
}

export default function TemplateEditorModal({
  open,
  editingTemplate,
  onClose,
  onSaved,
  selectedCompany,
  selectedEmployee,
  selectedProfile,
}: TemplateEditorModalProps) {
  const { t, lang } = useI18n();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const bodyRef = useRef<any>(null);

  useEffect(() => {
    if (!open) return;
    setViewMode('edit');
    if (editingTemplate) {
      const parsed = splitSubjectAndBody(editingTemplate.content || '');
      setSubject(parsed.subject || '');
      setBody(parsed.body || '');
      form.setFieldsValue({
        name: editingTemplate.name,
        step: editingTemplate.step ?? undefined,
      });
    } else {
      setSubject('');
      setBody('');
      form.resetFields();
    }
  }, [open, editingTemplate, form]);

  // Merge real selected context with friendly demo fallback for preview
  const previewMap = useMemo(() => {
    const real = buildWildcardMap(selectedEmployee, selectedCompany, selectedProfile);
    const merged: Record<string, string> = { ...DEMO_FALLBACK_MAP };
    for (const [k, v] of Object.entries(real)) {
      if (v) merged[k] = v;
    }
    return merged;
  }, [selectedEmployee, selectedCompany, selectedProfile]);

  const previewSegments = useMemo(
    () => renderPreviewSegments(body, previewMap),
    [body, previewMap],
  );

  const resolvedSubject = useMemo(
    () => replaceWildcards(subject, previewMap),
    [subject, previewMap],
  );

  const insertAtCursor = (snippet: string, target: 'body' | 'subject' = 'body') => {
    if (target === 'subject') {
      setSubject((prev) => (prev ? `${prev} ${snippet}` : snippet));
      return;
    }
    if (viewMode !== 'edit') setViewMode('edit');
    const textarea: HTMLTextAreaElement | undefined = bodyRef.current?.resizableTextArea?.textArea;
    if (textarea) {
      const start = textarea.selectionStart ?? body.length;
      const end = textarea.selectionEnd ?? body.length;
      const next = body.slice(0, start) + snippet + body.slice(end);
      setBody(next);
      setTimeout(() => {
        textarea.focus();
        const pos = start + snippet.length;
        textarea.setSelectionRange(pos, pos);
      }, 0);
    } else {
      setBody((prev) => `${prev}${snippet}`);
    }
  };

  const handleInsertSignature = () => {
    const sig = '\n\nBest regards,\n{MyContactPerson}\n{MyCompanyName}\nTel: {MyPhone} | Email: {MyEmail}\nWeb: {MyWebsite}';
    insertAtCursor(sig, 'body');
  };

  const handleSave = async () => {
    try {
      const values = await form.validateFields();
      if (!body.trim()) {
        message.warning(t('请输入模板正文内容'));
        return;
      }
      setSaving(true);
      const finalContent = subject.trim()
        ? `Subject: ${subject.trim()}\n\n${body.trim()}`
        : body.trim();
      const payload = {
        name: values.name.trim(),
        step: values.step ?? undefined,
        content: finalContent,
      };
      if (editingTemplate) {
        await letterTemplateApi.update(editingTemplate.id, payload);
        message.success(t('模板已更新'));
      } else {
        await letterTemplateApi.create(payload);
        message.success(t('模板已创建'));
      }
      onSaved();
      onClose();
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return;
      const detail = (err as { _userMessage?: string; response?: { data?: { detail?: string } } })?._userMessage
        || (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      message.error(detail || t('保存模板失败，请检查后端服务是否已启动'));
    } finally {
      setSaving(false);
    }
  };

  const aiBlockCount = (body.match(/\{AI:[\s\S]*?\}/g) || []).length;
  const fieldCount = (body.match(/\{[A-Za-z][A-Za-z0-9_]*\}/g) || []).length;

  return (
    <Modal
      title={
        <Space>
          <FileTextOutlined style={{ color: colors.primary }} />
          <span>{editingTemplate ? t('编辑邮件模板') : t('新建邮件模板')}</span>
        </Space>
      }
      open={open}
      onOk={handleSave}
      onCancel={onClose}
      confirmLoading={saving}
      okText={t('保存模板')}
      width={820}
      destroyOnClose
    >
      <Form form={form} layout="vertical" size="middle" scrollToFirstError>
        <Row gutter={12}>
          <Col span={14}>
            <Form.Item
              label={t('模板名称')}
              name="name"
              rules={[{ required: true, message: t('请输入模板名称') }]}
              style={{ marginBottom: 12 }}
            >
              <Input placeholder={t('如：第1封 - 破冰首邮 / 展会客户跟进')} />
            </Form.Item>
          </Col>
          <Col span={10}>
            <Form.Item
              label={t('关联步骤（可选）')}
              name="step"
              tooltip={t('绑定 1–6 步后，在撰写页切换对应步骤会自动载入此模板；留空则为通用模板')}
              style={{ marginBottom: 12 }}
            >
              <Select
                allowClear
                placeholder={t('通用模板（不绑定步骤）')}
                options={[
                  { label: '第1封 - 破冰首邮', value: 1 },
                  { label: '第2封 - 爆款精准推荐', value: 2 },
                  { label: '第3封 - 实力信任背书', value: 3 },
                  { label: '第4封 - 痛点提问+方案', value: 4 },
                  { label: '第5封 - 轻提醒+小刺激', value: 5 },
                  { label: '第6封 - 收尾留后路', value: 6 },
                ]}
              />
            </Form.Item>
          </Col>
        </Row>
      </Form>

      {/* Email-client style template editor container */}
      <div
        style={{
          border: `1px solid ${colors.hairlineStrong}`,
          borderRadius: 10,
          overflow: 'hidden',
          background: '#ffffff',
        }}
      >
        {/* Subject Row */}
        <div
          style={{
            padding: '10px 14px',
            borderBottom: `1px solid ${colors.hairline}`,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <Text type="secondary" style={{ width: 64, fontSize: 12, flexShrink: 0 }}>{t('默认主题')}</Text>
          <Input
            size="small"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder={t('可选，支持通配符，如：Partnership idea for {CompanyName}')}
            style={{ flex: 1, fontWeight: 500 }}
          />
        </div>

        {/* Toolbar */}
        <div
          style={{
            padding: '6px 12px',
            background: '#f8fafc',
            borderBottom: `1px solid ${colors.hairline}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
          }}
        >
          <Space size={4} wrap>
            <Dropdown
              menu={{
                style: { maxHeight: 320, overflowY: 'auto' },
                items: WILDCARD_GROUPS.map((g) => ({
                  key: g.category,
                  type: 'group' as const,
                  label: t(g.category),
                  children: g.items.map((v) => ({
                    key: v.key,
                    label: v.label,
                    onClick: () => insertAtCursor(`{${v.key}}`, 'body'),
                  })),
                })),
              }}
              trigger={['click']}
            >
              <Button size="small" type="text" icon={<CodeOutlined />} style={{ fontSize: 12 }}>
                {t('插入通配符')}
              </Button>
            </Dropdown>

            <Dropdown
              menu={{
                style: { maxHeight: 280, overflowY: 'auto' },
                items: AI_PRESETS.map((p) => ({
                  key: p.key,
                  label: p.label,
                  onClick: () => insertAtCursor(p.snippet, 'body'),
                })),
              }}
              trigger={['click']}
            >
              <Button size="small" type="text" icon={<RobotOutlined style={{ color: '#7c3aed' }} />} style={{ fontSize: 12 }}>
                {t('插入 AI 生成区')}
              </Button>
            </Dropdown>

            <Button
              size="small"
              type="text"
              icon={<IdcardOutlined />}
              onClick={handleInsertSignature}
              style={{ fontSize: 12 }}
            >
              {t('插入签名块')}
            </Button>
          </Space>

          <Segmented
            size="small"
            value={viewMode}
            onChange={(v) => setViewMode(v as 'edit' | 'preview')}
            options={[
              { label: <Space size={4}><EditOutlined />{t('编辑模板')}</Space>, value: 'edit' },
              { label: <Space size={4}><DesktopOutlined />{t('邮箱预览')}</Space>, value: 'preview' },
            ]}
          />
        </div>

        {/* Body Editor or Live Email Preview */}
        {viewMode === 'edit' ? (
          <div style={{ padding: 12 }}>
            <Input.TextArea
              ref={bodyRef}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={13}
              placeholder={
                "Hi {FirstName},\n\n{AI:Write a natural 2-sentence opening mentioning {CompanyName}'s focus on {CompanyProducts}}\n\nBest regards,\n{MyContactPerson}\n{MyCompanyName}"
              }
              style={{
                border: 'none',
                boxShadow: 'none',
                padding: 4,
                fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
                fontSize: 14,
                lineHeight: 1.65,
              }}
            />
          </div>
        ) : (
          <div style={{ padding: 16, background: '#f1f5f9', maxHeight: 360, overflowY: 'auto' }}>
            <div
              style={{
                background: '#ffffff',
                borderRadius: 8,
                border: '1px solid #e2e8f0',
                overflow: 'hidden',
              }}
            >
              <div style={{ padding: '10px 16px', background: '#fafafa', borderBottom: '1px solid #f1f5f9' }}>
                <div style={{ fontSize: 15, fontWeight: 600, color: '#0f172a' }}>
                  {resolvedSubject || t('（未设置默认主题）')}
                </div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                  {selectedEmployee
                    ? t('当前使用已选客户「{name}」数据预览', { name: selectedEmployee.full_name })
                    : t('未选客户，当前使用示例数据预览（蓝色=数据字段，紫色=AI生成区）')}
                </div>
              </div>
              <div
                style={{
                  padding: '14px 16px',
                  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
                  fontSize: 14,
                  lineHeight: 1.65,
                  color: '#1f2937',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {previewSegments.length > 0 ? (
                  previewSegments.map((seg, i) => {
                    if (seg.type === 'data') {
                      return (
                        <Tooltip key={i} title={`${t('字段')}: {${seg.field || ''}}`}>
                          <span style={{ color: '#2563eb', fontWeight: 500, background: '#eff6ff', padding: '0 3px', borderRadius: 3 }}>
                            {seg.content}
                          </span>
                        </Tooltip>
                      );
                    }
                    if (seg.type === 'ai') {
                      return (
                        <span
                          key={i}
                          style={{
                            color: '#7c3aed',
                            fontStyle: 'italic',
                            background: '#f5f3ff',
                            padding: '1px 5px',
                            borderRadius: 4,
                            border: '1px dashed #c4b5fd',
                          }}
                        >
                          [{lang === 'zh-CN' ? 'AI生成' : 'AI'}: {seg.content}]
                        </span>
                      );
                    }
                    return <span key={i}>{seg.content}</span>;
                  })
                ) : (
                  <Text type="secondary">{t('暂无正文内容')}</Text>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Footer metadata bar */}
        <div
          style={{
            padding: '6px 14px',
            background: '#fafafa',
            borderTop: `1px solid ${colors.hairline}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: 12,
          }}
        >
          <Space size={8}>
            <Tag color="blue" style={{ margin: 0, fontSize: 11 }}>{t('数据通配符')} {fieldCount}</Tag>
            <Tag color="purple" style={{ margin: 0, fontSize: 11 }}>{t('AI 生成区')} {aiBlockCount}</Tag>
          </Space>
          <Text type="secondary" style={{ fontSize: 11 }}>
            {t('保存后可在「撰写与发送」的 AI 模式和自定义模式中直接载入')}
          </Text>
        </div>
      </div>
      <Divider style={{ margin: '10px 0 0 0', border: 'none' }} />
    </Modal>
  );
}
