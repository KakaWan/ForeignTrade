/** Letter Generator & Email Composer page — 6-step progressive outreach + custom email composing + SMTP send. */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Button, Card, Col, Collapse, Divider, Form, Input, Modal,
  Popconfirm, Row, Segmented, Select, Space, Spin, Switch, Table, Tabs, Tag, Tooltip, Typography, message,
} from 'antd';
import {
  CalendarOutlined, CheckCircleOutlined, CopyOutlined,
  DeleteOutlined, EditOutlined, EyeOutlined, FileTextOutlined, HistoryOutlined,
  MailOutlined, PlusOutlined, QuestionCircleOutlined, ReloadOutlined,
  RobotOutlined, SaveOutlined, SendOutlined, SettingOutlined, ShopOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { useNavigate } from 'react-router-dom';
import { letterTemplateApi } from '../api/letterTemplates';
import { senderProfileApi } from '../api/senderProfiles';
import { companyApi } from '../api/companies';
import { employeeApi } from '../api/employees';
import { devLetterApi } from '../api/devLetters';
import type {
  Company, ContactStatus, DevLetter, Employee, LetterTemplate,
  PreviewSegment, SendQuotaStatus, SenderProfile,
} from '../types';
import { CONTACT_STATUS_CONFIG, LETTER_STEPS } from '../types';
import { useAppStore } from '../store/useAppStore';
import { formatDateTime } from '../utils/date';
import { useI18n } from '../i18n';
import EmailComposer, { plainTextToEmailHtml, splitSubjectAndBody } from '../components/EmailComposer';
import QuickFollowUpModal from '../components/QuickFollowUpModal';
import TemplateEditorModal from '../components/TemplateEditorModal';
import { buildWildcardMap, renderPreviewSegments } from '../utils/wildcards';

const { Text, Paragraph } = Typography;

const DEFAULT_PROMPT_EN = 'You are a professional foreign-trade business email assistant. Fill only the sections marked for AI generation in the template. Keep the language natural, professional, and targeted. Do not modify any other text. Do not add a subject line or signature unless the template already includes one.';

const LETTER_LANGUAGES = [
  { value: 'en', label: 'English (英语)' },
  { value: 'de', label: 'Deutsch (德语)' },
  { value: 'fr', label: 'Français (法语)' },
  { value: 'es', label: 'Español (西班牙语)' },
  { value: 'it', label: 'Italiano (意大利语)' },
  { value: 'pt', label: 'Português (葡萄牙语)' },
  { value: 'nl', label: 'Nederlands (荷兰语)' },
  { value: 'ru', label: 'Русский (俄语)' },
  { value: 'ja', label: '日本語 (日语)' },
  { value: 'zh', label: '中文' },
];

const WILDCARD_FIELDS = [
  { category: '客户员工', fields: [
    { key: 'FirstName', desc: '名' }, { key: 'LastName', desc: '姓' },
    { key: 'FullName', desc: '全名' }, { key: 'Position', desc: '职位' },
    { key: 'Department', desc: '部门' }, { key: 'Phone', desc: '电话' },
    { key: 'PersonalEmail', desc: '个人邮箱' }, { key: 'WhatsApp', desc: 'WhatsApp' },
    { key: 'LinkedIn', desc: 'LinkedIn' },
  ]},
  { category: '客户企业', fields: [
    { key: 'CompanyName', desc: '企业名称' }, { key: 'CompanyWebsite', desc: '网站' },
    { key: 'CompanyIndustry', desc: '行业' }, { key: 'CompanyCountry', desc: '国家' },
    { key: 'CompanyRegion', desc: '地区' }, { key: 'CompanyOpenEmail', desc: '开放邮箱' },
    { key: 'CompanyPhone', desc: '企业电话' }, { key: 'CompanyDomain', desc: '域名' },
    { key: 'CompanyProducts', desc: '客户主营产品/业务（中英文对照，可多选）' },
  ]},
  { category: '我的企业', fields: [
    { key: 'MyCompanyName', desc: '我方企业名称' }, { key: 'MyProducts', desc: '主营产品/服务' },
    { key: 'MyWebsite', desc: '我方网站' }, { key: 'MyCountry', desc: '我方国家' },
    { key: 'MyIndustry', desc: '我方行业' }, { key: 'MyIntroduction', desc: '企业简介' },
    { key: 'MyContactPerson', desc: '联系人' }, { key: 'MyPhone', desc: '我方电话' },
    { key: 'MyEmail', desc: '我方邮箱' }, { key: 'MyAddress', desc: '我方地址' },
  ]},
  { category: 'AI 生成区', fields: [
    { key: 'AI:指令', desc: '如 {AI:写一段问候语} — AI 根据指令生成内容' },
  ]},
];

const STEP_COLORS = ['#3b82f6', '#06b6d4', '#6366f1', '#8b5cf6', '#f59e0b', '#6b7280'];

/** Pick best default recipient email for an employee (primary → valid → likely_valid → personal → company open). */
function pickBestRecipientEmail(emp?: Employee | null, comp?: Company | null): string {
  if (emp?.emails?.length) {
    const sorted = [...emp.emails].sort((a, b) => {
      if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
      const rank = (s: string) => (s === 'valid' ? 0 : s === 'likely_valid' ? 1 : 2);
      return rank(a.verification_status) - rank(b.verification_status);
    });
    if (sorted[0]?.email) return sorted[0].email;
  }
  if (emp?.personal_email) return emp.personal_email;
  if (comp?.open_email) {
    const first = comp.open_email.split(/[,;\s]+/).find((s) => s.includes('@'));
    if (first) return first;
  }
  return '';
}

/** Suggested days until next follow-up based on current sent step. */
function nextFollowUpDays(step?: number): number {
  const map: Record<number, number> = { 1: 3, 2: 3, 3: 3, 4: 5, 5: 10, 6: 30 };
  return (step && map[step]) || 3;
}

function PreviewContent({ segments }: { segments: PreviewSegment[] }) {
  const { t, lang } = useI18n();
  return (
    <span style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.75 }}>
      {segments.map((seg, i) => {
        if (seg.type === 'data') {
          return (
            <Tooltip key={i} title={`${t('字段')}: ${seg.field || ''}`}>
              <span style={{ color: '#2563eb', fontWeight: 500, background: '#eff6ff', padding: '0 2px', borderRadius: 3 }}>
                {seg.content}
              </span>
            </Tooltip>
          );
        }
        if (seg.type === 'ai') {
          return (
            <span key={i} style={{ color: '#7c3aed', fontStyle: 'italic', background: '#f5f3ff', padding: '1px 4px', borderRadius: 4, border: '1px dashed #c4b5fd' }}>
              [{lang === 'zh-CN' ? 'AI生成' : 'AI'}: {seg.content.length > 40 ? seg.content.slice(0, 40) + '…' : seg.content}]
            </span>
          );
        }
        return <span key={i}>{seg.content}</span>;
      })}
    </span>
  );
}

export default function LetterGeneratorPage() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();

  const letterGen = useAppStore((s) => s.letterGen);
  const setLetterGen = useAppStore((s) => s.setLetterGen);
  const invalidate = useAppStore((s) => s.invalidate);
  const appSettings = useAppStore((s) => s.settings);
  const loadSettings = useAppStore((s) => s.loadSettings);

  const {
    selectedProfileId, selectedCompanyId, selectedEmployeeId,
    currentStep, composeMode, language, subject, recipientEmail, cc, bcc, bodyHtml,
    activeLetterId, templateContent, systemPrompt, generatedContent, generating,
    generateError, letterHistory, historyLoading, activeTab,
    employeeDrafts, employeeSteps,
  } = letterGen;

  const [templates, setTemplates] = useState<LetterTemplate[]>([]);
  const [profiles, setProfiles] = useState<SenderProfile[]>([]);
  const [allDrafts, setAllDrafts] = useState<DevLetter[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [draftSearch, setDraftSearch] = useState('');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [defaultPrompt, setDefaultPrompt] = useState('');
  const [companySearchLoading, setCompanySearchLoading] = useState(false);
  const [showFieldRef, setShowFieldRef] = useState(false);
  const [quota, setQuota] = useState<SendQuotaStatus | null>(null);

  // Post-send follow-up banner & modal
  const [lastSentBanner, setLastSentBanner] = useState<{
    letter: DevLetter;
    method: 'smtp' | 'manual';
  } | null>(null);
  const [followUpModalOpen, setFollowUpModalOpen] = useState(false);

  // History view modal
  const [viewLetter, setViewLetter] = useState<DevLetter | null>(null);

  const companySearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevEmployeeIdRef = useRef<number | undefined>(selectedEmployeeId);

  const selectedCompany = useMemo(
    () => companies.find((c) => c.id === selectedCompanyId),
    [companies, selectedCompanyId],
  );
  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId),
    [profiles, selectedProfileId],
  );

  const refreshQuota = useCallback(() => {
    devLetterApi.getQuota().then(setQuota).catch(() => {});
  }, []);

  useEffect(() => {
    loadTemplates();
    loadProfiles();
    loadSettings();
    refreshQuota();
    return () => {
      if (companySearchTimerRef.current) clearTimeout(companySearchTimerRef.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const loadTemplates = async () => {
    try { setTemplates(await letterTemplateApi.list()); } catch { /* */ }
  };
  const loadProfiles = async () => {
    try { setProfiles(await senderProfileApi.list()); } catch { /* */ }
  };
  const loadDrafts = useCallback(async () => {
    setDraftsLoading(true);
    try {
      setAllDrafts(await devLetterApi.list(undefined, undefined, false));
    } catch {
      setAllDrafts([]);
    } finally {
      setDraftsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDrafts();
  }, [loadDrafts]);

  useEffect(() => {
    devLetterApi.getDefaultPrompt()
      .then((data) => {
        setDefaultPrompt(data.prompt);
        if (!systemPrompt) setLetterGen({ systemPrompt: lang === 'en-US' ? DEFAULT_PROMPT_EN : data.prompt });
      })
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!defaultPrompt) return;
    const target = lang === 'en-US' ? DEFAULT_PROMPT_EN : defaultPrompt;
    const isDefault = !systemPrompt || systemPrompt === defaultPrompt || systemPrompt === DEFAULT_PROMPT_EN;
    if (isDefault && systemPrompt !== target) setLetterGen({ systemPrompt: target });
  }, [lang, defaultPrompt, systemPrompt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (profiles.length && !selectedProfileId) {
      const def = profiles.find((p) => p.is_default) || profiles[0];
      setLetterGen({ selectedProfileId: def.id });
    }
  }, [profiles]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCompanySearch = useCallback((query: string) => {
    if (companySearchTimerRef.current) clearTimeout(companySearchTimerRef.current);
    companySearchTimerRef.current = setTimeout(() => {
      setCompanySearchLoading(true);
      companyApi.list({ page: 1, page_size: 50, search: query || undefined, sort_by: 'name', sort_order: 'asc' })
        .then((data) => setCompanies(data.items))
        .catch(() => {})
        .finally(() => setCompanySearchLoading(false));
    }, 300);
  }, []);

  // Load initial companies + ensure deep-linked selectedCompanyId is in list
  useEffect(() => {
    setCompanySearchLoading(true);
    companyApi.list({ page: 1, page_size: 50, sort_by: 'name', sort_order: 'asc' })
      .then(async (data) => {
        let items = data.items;
        if (selectedCompanyId && !items.some((c) => c.id === selectedCompanyId)) {
          try {
            const comp = await companyApi.get(selectedCompanyId);
            items = [comp, ...items];
          } catch { /* ignore */ }
        }
        setCompanies(items);
      })
      .catch(() => {})
      .finally(() => setCompanySearchLoading(false));
  }, [selectedCompanyId]);

  // Load employees when company changes
  useEffect(() => {
    if (!selectedCompanyId) {
      setEmployees([]);
      setSelectedEmployee(null);
      return;
    }
    employeeApi.list({ company_id: selectedCompanyId, page_size: 100 })
      .then((data) => setEmployees(data.items))
      .catch(() => setEmployees([]));
  }, [selectedCompanyId]);

  const draftKey = (empId: number, step: number) => `${empId}-${step}`;

  // Sync employee selection, auto-select step, draft, and recipient email
  useEffect(() => {
    const prevId = prevEmployeeIdRef.current;
    if (prevId && prevId !== selectedEmployeeId && generatedContent) {
      setLetterGen({
        employeeDrafts: { ...employeeDrafts, [draftKey(prevId, currentStep)]: generatedContent },
      });
    }
    prevEmployeeIdRef.current = selectedEmployeeId;

    if (!selectedEmployeeId) {
      setSelectedEmployee(null);
      return;
    }
    const emp = employees.find((e) => e.id === selectedEmployeeId);
    if (emp) {
      setSelectedEmployee(emp);
      const savedStep = employeeSteps[selectedEmployeeId];
      const nextStep = savedStep || Math.min((emp.letter_step || 0) + 1, 6);
      const bestEmail = pickBestRecipientEmail(emp, selectedCompany);
      const restoredDraft = employeeDrafts[draftKey(selectedEmployeeId, nextStep)] || '';
      setLetterGen({
        currentStep: nextStep,
        recipientEmail: bestEmail || recipientEmail,
        generatedContent: restoredDraft,
        bodyHtml: restoredDraft ? plainTextToEmailHtml(restoredDraft) : '',
        activeLetterId: undefined,
        generateError: '',
      });
    }
  }, [selectedEmployeeId, employees]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load step template when step or templates change
  useEffect(() => {
    const stepTemplate = templates.find((tpl) => tpl.step === currentStep);
    const tplText = stepTemplate?.content || '';
    const nextPatch: Partial<typeof letterGen> = {
      templateContent: tplText,
      generateError: '',
    };
    if (selectedEmployeeId) {
      nextPatch.employeeSteps = { ...employeeSteps, [selectedEmployeeId]: currentStep };
      const draft = employeeDrafts[draftKey(selectedEmployeeId, currentStep)] || '';
      if (!activeLetterId) {
        nextPatch.generatedContent = draft;
        nextPatch.bodyHtml = draft ? plainTextToEmailHtml(draft) : '';
      }
    }
    setLetterGen(nextPatch);
  }, [currentStep, templates]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load letter history when employee changes
  const reloadHistory = useCallback(() => {
    if (!selectedEmployeeId) {
      setLetterGen({ letterHistory: [] });
      return;
    }
    setLetterGen({ historyLoading: true });
    devLetterApi.list(selectedEmployeeId)
      .then((data) => setLetterGen({ letterHistory: data }))
      .catch(() => setLetterGen({ letterHistory: [] }))
      .finally(() => setLetterGen({ historyLoading: false }));
  }, [selectedEmployeeId, setLetterGen]);

  useEffect(() => {
    reloadHistory();
  }, [reloadHistory]);

  // Instant 0ms local wildcard preview (never blank or dependent on network round-trip)
  const wildcardMap = useMemo(
    () => buildWildcardMap(selectedEmployee, selectedCompany, selectedProfile),
    [selectedEmployee, selectedCompany, selectedProfile],
  );
  const livePreviewSegments = useMemo(
    () => renderPreviewSegments(templateContent, wildcardMap),
    [templateContent, wildcardMap],
  );

  // AI Generate → populate professional EmailComposer
  const handleGenerate = async () => {
    if (!selectedEmployeeId) {
      message.warning(t('请先选择客户联系人'));
      return;
    }
    if (!templateContent) {
      message.warning(t('请选择或编辑模板内容'));
      return;
    }
    setLetterGen({ generating: true, generateError: '' });
    try {
      const raw = await devLetterApi.generate({
        employee_id: selectedEmployeeId,
        company_id: selectedCompanyId,
        sender_profile_id: selectedProfileId,
        template_content: templateContent,
        custom_prompt: systemPrompt || undefined,
        step: currentStep,
        language,
      });
      const { subject: parsedSubject, body } = splitSubjectAndBody(raw);
      const html = plainTextToEmailHtml(body);
      setLetterGen({
        generatedContent: body,
        bodyHtml: html,
        subject: parsedSubject || subject,
        activeLetterId: undefined,
        generateError: '',
        employeeDrafts: { ...employeeDrafts, [draftKey(selectedEmployeeId, currentStep)]: body },
      });
      message.success(t('AI 已生成内容并填入右侧邮件编辑器，可继续精修排版后发送'));
    } catch (err: unknown) {
      const e = err as { _userMessage?: string; response?: { data?: { detail?: string } }; message?: string };
      const errMsg = e?._userMessage || e?.response?.data?.detail || e?.message || t('未知错误');
      setLetterGen({ generateError: errMsg });
      message.error({ content: `${t('生成失败')}: ${errMsg}`, duration: 8 });
    } finally {
      setLetterGen({ generating: false });
    }
  };

  // Fill editor directly with data-substituted template (no AI needed — great for custom mode!)
  const handleApplyTemplateWithoutAi = async () => {
    if (!templateContent) {
      message.warning(t('当前步骤没有可用模板'));
      return;
    }
    try {
      const res = await devLetterApi.preview({
        template_content: templateContent,
        employee_id: selectedEmployeeId,
        company_id: selectedCompanyId,
        sender_profile_id: selectedProfileId,
      });
      const filled = (res.segments || [])
        .map((seg) => (seg.type === 'ai' ? `[请在此补充: ${seg.content}]` : seg.content))
        .join('');
      setLetterGen({
        generatedContent: filled,
        bodyHtml: plainTextToEmailHtml(filled),
        activeLetterId: undefined,
      });
      message.success(t('已将替换客户字段后的模板载入编辑器'));
    } catch {
      message.error(t('套用模板失败'));
    }
  };

  const handleSentSuccess = (letter: DevLetter, method: 'smtp' | 'manual') => {
    setLastSentBanner({ letter, method });
    if (selectedEmployee) {
      const nextStep = Math.max(selectedEmployee.letter_step || 0, letter.step || 0);
      setSelectedEmployee({
        ...selectedEmployee,
        letter_step: nextStep,
        contact_status: selectedEmployee.contact_status === 'new' ? 'contacting' : selectedEmployee.contact_status,
      });
    }
    if (selectedEmployeeId && letter.step) {
      const newDrafts = { ...employeeDrafts };
      delete newDrafts[draftKey(selectedEmployeeId, letter.step)];
      setLetterGen({ employeeDrafts: newDrafts, activeLetterId: letter.id });
    }
    invalidate(['employees', 'companies', 'dashboard', 'followUps']);
    reloadHistory();
    loadDrafts();
    refreshQuota();
  };

  const handleDraftSaved = (letter: DevLetter) => {
    setLetterGen({ activeLetterId: letter.id });
    invalidate(['dashboard']);
    reloadHistory();
    loadDrafts();
  };

  const handleLoadHistoryIntoComposer = (letter: DevLetter) => {
    setLetterGen({
      activeTab: 'generate',
      selectedCompanyId: letter.company_id || selectedCompanyId,
      selectedEmployeeId: letter.employee_id || selectedEmployeeId,
      subject: letter.subject || '',
      recipientEmail: letter.recipient_email || recipientEmail,
      cc: letter.cc || '',
      bcc: letter.bcc || '',
      generatedContent: letter.content,
      bodyHtml: letter.body_html || plainTextToEmailHtml(letter.content),
      activeLetterId: letter.id,
      currentStep: letter.step || currentStep,
      language: letter.language || language,
    });
    setViewLetter(null);
    message.info(t('已载入编辑器，可修改后重新保存或发送'));
  };

  const handleMarkHistorySent = async (letter: DevLetter) => {
    try {
      const updated = await devLetterApi.update(letter.id, {
        is_sent: true,
        send_method: 'manual',
        progress: 'sent',
      });
      message.success(t('已标记为「已发送」并同步更新客户联系进度'));
      handleSentSuccess(updated, 'manual');
    } catch {
      message.error(t('操作失败'));
    }
  };

  const handleUpdateContactStatus = async (status: string) => {
    if (!selectedEmployeeId) return;
    try {
      await employeeApi.update(selectedEmployeeId, { contact_status: status } as Partial<Employee>);
      if (selectedEmployee) setSelectedEmployee({ ...selectedEmployee, contact_status: status });
      invalidate(['employees', 'dashboard']);
      message.success(t('联系状态已更新'));
    } catch {
      message.error(t('更新失败'));
    }
  };

  const handleDeleteLetter = async (id: number) => {
    try {
      await devLetterApi.delete(id);
      setLetterGen({ letterHistory: letterHistory.filter((l) => l.id !== id) });
      setAllDrafts((prev) => prev.filter((d) => d.id !== id));
      if (viewLetter?.id === id) setViewLetter(null);
      if (activeLetterId === id) setLetterGen({ activeLetterId: undefined });
      message.success(t('已删除'));
    } catch {
      message.error(t('删除失败'));
    }
  };

  const handleSaveTemplateContent = async () => {
    const stepTemplate = templates.find((tpl) => tpl.step === currentStep);
    if (!stepTemplate) {
      message.warning(t('当前步骤没有对应模板，请先在「邮件模板」中创建'));
      return;
    }
    try {
      await letterTemplateApi.update(stepTemplate.id, { content: templateContent });
      message.success(t('模板已保存'));
      loadTemplates();
    } catch {
      message.error(t('模板保存失败'));
    }
  };

  // ── Template CRUD modal (handled by TemplateEditorModal) ──
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<LetterTemplate | null>(null);
  const openNewTemplate = () => { setEditingTpl(null); setTplModalOpen(true); };
  const openEditTemplate = (tpl: LetterTemplate) => { setEditingTpl(tpl); setTplModalOpen(true); };

  const handleUseTemplateInComposer = (tpl: LetterTemplate) => {
    const parsed = splitSubjectAndBody(tpl.content || '');
    setLetterGen({
      activeTab: 'generate',
      subject: parsed.subject || subject,
      generatedContent: parsed.body,
      bodyHtml: plainTextToEmailHtml(parsed.body),
      activeLetterId: undefined,
    });
    message.success(t('已载入模板「{name}」到专业邮件编辑器', { name: tpl.name }));
  };

  // ── Profile CRUD modal ──
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<SenderProfile | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileForm] = Form.useForm();
  const openNewProfile = () => { setEditingProfile(null); setProfileModalOpen(true); };
  const openEditProfile = (p: SenderProfile) => { setEditingProfile(p); setProfileModalOpen(true); };

  useEffect(() => {
    if (!profileModalOpen) return;
    if (editingProfile) {
      profileForm.setFieldsValue(editingProfile);
    } else {
      profileForm.resetFields();
      profileForm.setFieldsValue({ is_default: profiles.length === 0 });
    }
  }, [profileModalOpen, editingProfile, profileForm, profiles.length]);

  const handleSaveProfile = async () => {
    try {
      const values = await profileForm.validateFields();
      setProfileSaving(true);
      const payload = {
        ...values,
        name: (values.name || '').trim(),
      };
      if (editingProfile) {
        await senderProfileApi.update(editingProfile.id, payload);
        message.success(t('企业档案已更新'));
      } else {
        const created = await senderProfileApi.create(payload);
        message.success(t('企业档案已创建'));
        setLetterGen({ selectedProfileId: created.id });
      }
      setProfileModalOpen(false);
      await loadProfiles();
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) {
        message.warning(t('请填写必填项（档案名称）'));
        return;
      }
      const detail = (err as { _userMessage?: string; response?: { data?: { detail?: string } } })?._userMessage
        || (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      message.error(detail || t('保存企业档案失败，请检查后端服务是否已启动'));
    } finally {
      setProfileSaving(false);
    }
  };

  const employeeStep = selectedEmployee?.letter_step || 0;
  const activeStepInfo = LETTER_STEPS[currentStep - 1];
  const nextStepInfo = LETTER_STEPS[Math.min(currentStep, 5)];

  const renderStepTracker = () => (
    <Card title={t('开发信递进流程')} size="small" style={{ borderRadius: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, padding: '0 2px' }}>
        {LETTER_STEPS.map((s, i) => {
          const isDone = employeeStep >= s.step;
          const isCurrent = currentStep === s.step;
          return (
            <div
              key={s.step}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', cursor: 'pointer' }}
              onClick={() => setLetterGen({ currentStep: s.step, activeLetterId: undefined })}
            >
              <div
                style={{
                  width: 26, height: 26, borderRadius: '50%',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 12, fontWeight: 600,
                  background: isDone ? STEP_COLORS[i] : isCurrent ? '#e0e7ff' : '#f1f5f9',
                  color: isDone ? '#fff' : isCurrent ? '#4f46e5' : '#94a3b8',
                  border: isCurrent ? '2px solid #4f46e5' : 'none',
                  transition: 'all 0.2s',
                }}
              >
                {isDone ? '✓' : s.step}
              </div>
              <Text style={{ fontSize: 10, marginTop: 2, color: isCurrent ? '#4f46e5' : '#64748b', textAlign: 'center', maxWidth: 50 }}>
                {lang === 'zh-CN' ? s.purpose : s.purpose_en}
              </Text>
              <Text style={{ fontSize: 9, color: '#94a3b8' }}>Day {s.day}</Text>
            </div>
          );
        })}
      </div>
      {activeStepInfo && (
        <div style={{ background: '#f8fafc', padding: '8px 10px', borderRadius: 8, borderLeft: `3px solid ${STEP_COLORS[currentStep - 1]}` }}>
          <Text strong style={{ fontSize: 12 }}>
            {t('第 {step} 封 · {purpose}', { step: currentStep, purpose: lang === 'zh-CN' ? activeStepInfo.purpose : activeStepInfo.purpose_en })}
          </Text>
          <Text type="secondary" style={{ fontSize: 11, marginLeft: 8 }}>{t('建议 Day {day} 发送', { day: activeStepInfo.day })}</Text>
          <div style={{ marginTop: 2 }}><Text type="secondary" style={{ fontSize: 11 }}>{t(activeStepInfo.description)}</Text></div>
        </div>
      )}
      {selectedEmployee && (
        <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Space size={6}>
            <Text style={{ fontSize: 12 }}>{t('联系状态')}:</Text>
            <Select
              size="small"
              value={selectedEmployee.contact_status || 'new'}
              onChange={handleUpdateContactStatus}
              style={{ width: 110 }}
              options={Object.entries(CONTACT_STATUS_CONFIG).map(([k, v]) => ({ label: t(v.label), value: k }))}
            />
          </Space>
          <Button
            size="small"
            icon={<CalendarOutlined />}
            onClick={() => setFollowUpModalOpen(true)}
          >
            {t('添加跟进')}
          </Button>
        </div>
      )}
    </Card>
  );

  const renderComposeTab = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Post-send success & 1-click Follow-up banner */}
      {lastSentBanner && (
        <Alert
          type="success"
          showIcon
          icon={<CheckCircleOutlined />}
          closable
          onClose={() => setLastSentBanner(null)}
          message={
            <Space wrap>
              <Text strong>
                {lastSentBanner.method === 'smtp'
                  ? t('邮件已通过 SMTP 发送成功，联系人进度已同步更新！')
                  : t('已复制排版内容并标记为「已发送」，联系人进度已同步更新！')}
              </Text>
              <Button
                type="primary"
                size="small"
                icon={<CalendarOutlined />}
                onClick={() => setFollowUpModalOpen(true)}
              >
                {t('一键创建 +{days} 天跟进提醒', { days: nextFollowUpDays(lastSentBanner.letter.step || currentStep) })}
              </Button>
            </Space>
          }
        />
      )}

      {/* AI unconfigured guidance in AI mode */}
      {composeMode === 'ai' && appSettings && !appSettings.ai_configured && (
        <Alert
          type="warning"
          showIcon
          message={
            <Space wrap>
              <span>{t('尚未配置 AI API Key，无法使用 AI 自动生成（可切换为「自定义撰写」或前往设置配置 AI）。')}</span>
              <Button size="small" icon={<SettingOutlined />} onClick={() => navigate('/settings')}>
                {t('前往配置 AI')}
              </Button>
              <Button size="small" type="link" onClick={() => setLetterGen({ composeMode: 'custom' })}>
                {t('切换自定义撰写')}
              </Button>
            </Space>
          }
        />
      )}

      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {/* Left column: Context + Mode + AI/Template controls */}
        <div style={{ width: 380, flex: '0 0 380px', maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Mode switcher */}
          <Segmented
            block
            value={composeMode}
            onChange={(v) => setLetterGen({ composeMode: v as 'ai' | 'custom' })}
            options={[
              { label: <Space size={4}><RobotOutlined />{t('AI 智能生成')}</Space>, value: 'ai' },
              { label: <Space size={4}><EditOutlined />{t('自定义撰写')}</Space>, value: 'custom' },
            ]}
          />

          {/* Customer & Sender context */}
          <Card
            title={t('发件与客户对象')}
            size="small"
            style={{ borderRadius: 10 }}
            extra={<Button size="small" icon={<QuestionCircleOutlined />} onClick={() => setShowFieldRef(true)}>{t('字段参考')}</Button>}
          >
            <div style={{ marginBottom: 10 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>{t('我的企业档案')}</Text>
              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                <Select
                  size="small"
                  style={{ flex: 1 }}
                  placeholder={t('选择发件企业档案...')}
                  value={selectedProfileId}
                  onChange={(v) => setLetterGen({ selectedProfileId: v })}
                  options={profiles.map((p) => ({ label: `${p.is_default ? '★ ' : ''}${p.company_name || p.name}`, value: p.id }))}
                />
                <Tooltip title={t('新建企业档案')}>
                  <Button icon={<PlusOutlined />} size="small" onClick={openNewProfile} />
                </Tooltip>
              </div>
            </div>

            <div style={{ marginBottom: 10 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>{t('客户企业')}</Text>
              <Select
                size="small"
                showSearch
                allowClear
                style={{ width: '100%', marginTop: 4 }}
                placeholder={t('搜索并选择企业...')}
                filterOption={false}
                onSearch={handleCompanySearch}
                loading={companySearchLoading}
                value={selectedCompanyId}
                onChange={(v) => setLetterGen({ selectedCompanyId: v, selectedEmployeeId: undefined, activeLetterId: undefined })}
                notFoundContent={companySearchLoading ? t('搜索中...') : t('无匹配企业')}
                options={companies.map((c) => ({
                  label: `${c.name}${c.industry ? ` (${c.industry})` : ''}${c.country ? ` - ${c.country}` : ''}`,
                  value: c.id,
                }))}
              />
            </div>

            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>{t('客户联系人')}</Text>
              <Select
                size="small"
                allowClear
                style={{ width: '100%', marginTop: 4 }}
                placeholder={selectedCompanyId ? t('选择联系人...') : t('请先选择企业')}
                disabled={!selectedCompanyId}
                showSearch
                optionFilterProp="label"
                value={selectedEmployeeId}
                onChange={(v) => setLetterGen({ selectedEmployeeId: v })}
                options={employees.map((e) => ({
                  label: `${e.full_name}${e.position ? ` - ${e.position}` : ''}${e.contact_status && e.contact_status !== 'new' ? ` [${t(CONTACT_STATUS_CONFIG[e.contact_status as ContactStatus]?.label || e.contact_status)}]` : ''}`,
                  value: e.id,
                }))}
              />
            </div>
          </Card>

          {/* 6-step tracker */}
          {selectedEmployeeId ? renderStepTracker() : (
            <Card size="small" style={{ borderRadius: 10, textAlign: 'center' }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {t('选择客户联系人后自动匹配收件邮箱与 6 步跟进进度')}
              </Text>
            </Card>
          )}

          {/* AI Mode Controls */}
          {composeMode === 'ai' ? (
            <>
              <Card
                title={<Space size={6}><RobotOutlined />{t('AI 生成设置')}</Space>}
                size="small"
                style={{ borderRadius: 10 }}
              >
                <div style={{ marginBottom: 10 }}>
                  <Text type="secondary" style={{ fontSize: 12 }}>{t('输出语言')}</Text>
                  <Select
                    size="small"
                    style={{ width: '100%', marginTop: 4 }}
                    value={language}
                    onChange={(v) => setLetterGen({ language: v })}
                    options={LETTER_LANGUAGES}
                  />
                </div>

                <Collapse
                  ghost
                  size="small"
                  defaultActiveKey={['template', 'preview']}
                  items={[
                    {
                      key: 'template',
                      label: <Text strong style={{ fontSize: 12 }}>{t('第 {step} 封模板内容', { step: currentStep })}</Text>,
                      extra: (
                        <Space size={4} onClick={(e) => e.stopPropagation()}>
                          <Button
                            size="small"
                            type="text"
                            icon={<ReloadOutlined />}
                            onClick={() => {
                              const stepTemplate = templates.find((tpl) => tpl.step === currentStep);
                              setLetterGen({ templateContent: stepTemplate?.content || '' });
                              message.info(t('已重载模板'));
                            }}
                          />
                          <Button
                            size="small"
                            type="link"
                            icon={<SaveOutlined />}
                            onClick={handleSaveTemplateContent}
                            disabled={!templateContent}
                            style={{ padding: 0, fontSize: 11 }}
                          >
                            {t('保存')}
                          </Button>
                        </Space>
                      ),
                      children: (
                        <Input.TextArea
                          rows={6}
                          value={templateContent}
                          onChange={(e) => setLetterGen({ templateContent: e.target.value })}
                          style={{ fontFamily: 'monospace', fontSize: 12 }}
                        />
                      ),
                    },
                    {
                      key: 'preview',
                      label: <Space size={4}><EyeOutlined /><Text style={{ fontSize: 12 }}>{t('模板通配符预览')}</Text></Space>,
                      children: (
                        <div style={{ background: '#f8fafc', padding: 10, borderRadius: 6, maxHeight: 200, overflowY: 'auto' }}>
                          {livePreviewSegments.length > 0 ? <PreviewContent segments={livePreviewSegments} /> :
                            <Text type="secondary" style={{ fontSize: 12 }}>{t('请先在上方填写模板内容')}</Text>
                          }
                        </div>
                      ),
                    },
                    {
                      key: 'prompt',
                      label: <Text style={{ fontSize: 12 }}>{t('AI 系统提示词')}</Text>,
                      extra: (
                        <Button
                          size="small"
                          type="link"
                          style={{ padding: 0, fontSize: 11 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setLetterGen({ systemPrompt: lang === 'en-US' ? DEFAULT_PROMPT_EN : defaultPrompt });
                            message.info(t('已恢复默认提示词'));
                          }}
                        >
                          {t('恢复默认')}
                        </Button>
                      ),
                      children: (
                        <Input.TextArea
                          rows={4}
                          value={systemPrompt}
                          onChange={(e) => setLetterGen({ systemPrompt: e.target.value })}
                          placeholder={defaultPrompt || t('输入 AI 系统提示词...')}
                          style={{ fontSize: 12 }}
                        />
                      ),
                    },
                  ]}
                />

                {generateError && (
                  <Alert
                    type="error"
                    showIcon
                    message={generateError}
                    style={{ marginTop: 8, fontSize: 12 }}
                    action={
                      <Button size="small" danger onClick={handleGenerate}>{t('重试')}</Button>
                    }
                  />
                )}

                <Button
                  type="primary"
                  icon={<RobotOutlined />}
                  block
                  size="middle"
                  style={{ marginTop: 10 }}
                  onClick={handleGenerate}
                  loading={generating}
                  disabled={!selectedEmployeeId || !templateContent}
                >
                  {generating ? t('AI 生成中...') : t('AI 生成第 {step} 封并填入编辑器', { step: currentStep })}
                </Button>
              </Card>
            </>
          ) : (
            <Card title={t('自定义撰写快捷操作')} size="small" style={{ borderRadius: 10 }}>
              <Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 10 }}>
                {t('无需调用 AI，可直接在右侧编辑器自由撰写、排版并发送邮件，或先套用当前步骤的客户字段模板再手动修改。')}
              </Paragraph>
              <Space direction="vertical" style={{ width: '100%' }}>
                <Button
                  block
                  icon={<FileTextOutlined />}
                  onClick={handleApplyTemplateWithoutAi}
                  disabled={!templateContent}
                >
                  {t('套用第 {step} 封模板（仅替换客户字段）', { step: currentStep })}
                </Button>
                <Button
                  block
                  onClick={() => setLetterGen({
                    subject: '',
                    generatedContent: '',
                    bodyHtml: '',
                    activeLetterId: undefined,
                  })}
                >
                  {t('清空编辑器重新撰写')}
                </Button>
              </Space>
            </Card>
          )}
        </div>

        {/* Right column: Professional EmailComposer + History */}
        <div style={{ flex: 1, minWidth: 460, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <EmailComposer
            subject={subject}
            onSubjectChange={(v) => setLetterGen({ subject: v })}
            recipientEmail={recipientEmail}
            onRecipientEmailChange={(v) => setLetterGen({ recipientEmail: v })}
            cc={cc}
            onCcChange={(v) => setLetterGen({ cc: v })}
            bcc={bcc}
            onBccChange={(v) => setLetterGen({ bcc: v })}
            content={generatedContent}
            bodyHtml={bodyHtml}
            onContentChange={(plain, html) => setLetterGen({ generatedContent: plain, bodyHtml: html })}
            activeLetterId={activeLetterId}
            selectedCompany={selectedCompany}
            selectedEmployee={selectedEmployee || undefined}
            selectedProfile={selectedProfile}
            currentStep={currentStep}
            language={language}
            templateName={templates.find((tpl) => tpl.step === currentStep)?.name}
            templates={templates}
            onTemplatesChanged={loadTemplates}
            onProfileChanged={loadProfiles}
            settings={appSettings}
            quota={quota}
            onRefreshQuota={refreshQuota}
            onSentSuccess={handleSentSuccess}
            onDraftSaved={handleDraftSaved}
          />

          {/* Letter History */}
          <Card
            title={<Space size={6}><HistoryOutlined />{t('该联系人开发信历史')}</Space>}
            size="small"
            style={{ borderRadius: 10 }}
            extra={selectedEmployeeId && <Tag>{t('{count} 封', { count: letterHistory.length })}</Tag>}
          >
            {historyLoading ? <Spin size="small" /> :
              letterHistory.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto', paddingRight: 4 }}>
                  {letterHistory.map((letter) => (
                    <div
                      key={letter.id}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        padding: '8px 12px', borderRadius: 8, cursor: 'pointer',
                        border: activeLetterId === letter.id ? '1px solid #4f46e5' : '1px solid #f1f5f9',
                        background: activeLetterId === letter.id ? '#eef2ff' : '#fafbfc',
                        gap: 8,
                      }}
                      onClick={() => setViewLetter(letter)}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Space size={6} wrap>
                          {letter.step ? (
                            <Tag color={STEP_COLORS[letter.step - 1]} style={{ fontSize: 11, margin: 0 }}>
                              {t('第 {step} 封', { step: letter.step })}
                            </Tag>
                          ) : (
                            <Tag style={{ fontSize: 11, margin: 0 }}>{t('自定义')}</Tag>
                          )}
                          <Tag color={letter.is_sent ? 'green' : 'default'} style={{ fontSize: 11, margin: 0 }}>
                            {letter.is_sent
                              ? (letter.send_method === 'smtp' ? t('SMTP 已发') : t('手动已发'))
                              : t('草稿')}
                          </Tag>
                          <Text strong ellipsis style={{ fontSize: 12, maxWidth: 280 }}>
                            {letter.subject || letter.content.slice(0, 48)}
                          </Text>
                        </Space>
                        {letter.recipient_email && (
                          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                            To: {letter.recipient_email} · {formatDateTime(letter.sent_at || letter.created_at)}
                          </div>
                        )}
                      </div>
                      <Space size={4} onClick={(e) => e.stopPropagation()}>
                        <Tooltip title={t('载入编辑器')}>
                          <Button size="small" type="text" icon={<EditOutlined />} onClick={() => handleLoadHistoryIntoComposer(letter)} />
                        </Tooltip>
                        {!letter.is_sent && (
                          <Tooltip title={t('标记为已发送')}>
                            <Button size="small" type="text" icon={<CheckCircleOutlined style={{ color: '#16a34a' }} />} onClick={() => handleMarkHistorySent(letter)} />
                          </Tooltip>
                        )}
                        <Popconfirm title={t('确定删除该开发信？')} onConfirm={() => handleDeleteLetter(letter.id)}>
                          <Button size="small" type="text" danger icon={<DeleteOutlined />} />
                        </Popconfirm>
                      </Space>
                    </div>
                  ))}
                </div>
              ) : (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {selectedEmployeeId ? t('该联系人暂无开发信记录') : t('选择客户联系人后显示开发信历史')}
                </Text>
              )
            }
          </Card>
        </div>
      </div>

      {/* View history letter modal */}
      <Modal
        title={
          <Space>
            <MailOutlined />
            <span>{viewLetter?.subject || t('开发信详情')}</span>
            {viewLetter?.is_sent
              ? <Tag color="green">{viewLetter.send_method === 'smtp' ? t('SMTP 已发') : t('手动已发')}</Tag>
              : <Tag>{t('草稿')}</Tag>}
          </Space>
        }
        open={!!viewLetter}
        onCancel={() => setViewLetter(null)}
        width={680}
        footer={[
          <Button key="load" icon={<EditOutlined />} onClick={() => viewLetter && handleLoadHistoryIntoComposer(viewLetter)}>
            {t('载入编辑器')}
          </Button>,
          !viewLetter?.is_sent && (
            <Button key="sent" icon={<CheckCircleOutlined />} onClick={() => viewLetter && handleMarkHistorySent(viewLetter)}>
              {t('标记已发送')}
            </Button>
          ),
          <Button
            key="copy"
            icon={<CopyOutlined />}
            onClick={() => {
              if (viewLetter) {
                navigator.clipboard.writeText(viewLetter.content).then(() => message.success(t('已复制')));
              }
            }}
          >
            {t('复制全文')}
          </Button>,
          <Button key="close" type="primary" onClick={() => setViewLetter(null)}>{t('关闭')}</Button>,
        ].filter(Boolean)}
      >
        {viewLetter && (
          <div>
            <div style={{ fontSize: 12, color: '#64748b', marginBottom: 8 }}>
              {viewLetter.recipient_email && <div>To: {viewLetter.recipient_email}</div>}
              <div>{formatDateTime(viewLetter.sent_at || viewLetter.created_at)}</div>
            </div>
            <Divider style={{ margin: '10px 0' }} />
            {viewLetter.body_html ? (
              <div
                style={{
                  fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
                  fontSize: 14,
                  lineHeight: 1.65,
                  color: '#1f2937',
                }}
                dangerouslySetInnerHTML={{ __html: viewLetter.body_html }}
              />
            ) : (
              <Paragraph style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.75, margin: 0 }}>
                {viewLetter.content}
              </Paragraph>
            )}
          </div>
        )}
      </Modal>

      {/* Post-send / Quick Follow-Up Modal */}
      <QuickFollowUpModal
        open={followUpModalOpen}
        onClose={() => setFollowUpModalOpen(false)}
        companyId={selectedCompanyId}
        companyName={selectedCompany?.name}
        employeeId={selectedEmployeeId}
        employeeName={selectedEmployee?.full_name}
        defaultDaysOffset={nextFollowUpDays(lastSentBanner?.letter.step || currentStep)}
        defaultTitle={
          nextStepInfo
            ? t('第 {step} 封跟进 · {purpose}', {
                step: Math.min((lastSentBanner?.letter.step || currentStep) + 1, 6),
                purpose: lang === 'zh-CN' ? nextStepInfo.purpose : nextStepInfo.purpose_en,
              })
            : t('邮件跟进提醒')
        }
        defaultNotes={
          lastSentBanner?.letter.subject
            ? `${t('上一封主题')}：${lastSentBanner.letter.subject}`
            : undefined
        }
      />
    </div>
  );

  // ── Tab: Templates ──
  const tplColumns: ColumnsType<LetterTemplate> = [
    {
      title: t('步骤'), dataIndex: 'step', key: 'step', width: 80, align: 'center',
      render: (step: number | null) => step ? <Tag color={STEP_COLORS[step - 1]}>{t('第 {step} 封', { step })}</Tag> : <Tag>{t('通用')}</Tag>,
    },
    {
      title: t('名称'), dataIndex: 'name', key: 'name', width: 200,
      render: (name: string, r: LetterTemplate) => <Space>{r.is_default && <Tag color="gold">{t('默认')}</Tag>}{name}</Space>,
    },
    {
      title: t('内容预览'), dataIndex: 'content', key: 'content', ellipsis: true,
      render: (c: string) => <Text style={{ fontSize: 12, fontFamily: 'monospace' }}>{c.slice(0, 100)}…</Text>,
    },
    {
      title: t('操作'), key: 'actions', width: 220, align: 'center',
      render: (_: unknown, r: LetterTemplate) => (
        <Space size={4}>
          <Button size="small" type="link" icon={<SendOutlined />} onClick={() => handleUseTemplateInComposer(r)} style={{ padding: '0 4px' }}>
            {t('去写信')}
          </Button>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEditTemplate(r)}>{t('编辑')}</Button>
          <Popconfirm title={t('确定删除？')} onConfirm={async () => { await letterTemplateApi.delete(r.id); loadTemplates(); message.success(t('已删除')); }}>
            <Button size="small" danger icon={<DeleteOutlined />}>{t('删除')}</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  // ── Tab: Sender Profiles ──
  const profileColumns: ColumnsType<SenderProfile> = [
    { title: t('档案名'), dataIndex: 'name', key: 'name', width: 120 },
    { title: t('企业名称'), dataIndex: 'company_name', key: 'company_name', width: 160 },
    { title: t('主营产品'), dataIndex: 'products', key: 'products', ellipsis: true },
    { title: t('行业'), dataIndex: 'industry', key: 'industry', width: 100 },
    { title: t('联系人姓名'), dataIndex: 'contact_person', key: 'contact_person', width: 100 },
    {
      title: t('操作'), key: 'actions', width: 150, align: 'center',
      render: (_: unknown, r: SenderProfile) => (
        <Space>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEditProfile(r)}>{t('编辑')}</Button>
          <Popconfirm title={t('确定删除？')} onConfirm={async () => { await senderProfileApi.delete(r.id); loadProfiles(); message.success(t('已删除')); }}>
            <Button size="small" danger icon={<DeleteOutlined />}>{t('删除')}</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const filteredDrafts = useMemo(() => {
    if (!draftSearch.trim()) return allDrafts;
    const q = draftSearch.trim().toLowerCase();
    return allDrafts.filter((d) =>
      (d.subject || '').toLowerCase().includes(q)
      || (d.content || '').toLowerCase().includes(q)
      || (d.company_name || '').toLowerCase().includes(q)
      || (d.employee_name || '').toLowerCase().includes(q)
      || (d.recipient_email || '').toLowerCase().includes(q),
    );
  }, [allDrafts, draftSearch]);

  const draftColumns: ColumnsType<DevLetter> = [
    {
      title: t('步骤'), dataIndex: 'step', key: 'step', width: 85, align: 'center',
      render: (step: number | null) => step
        ? <Tag color={STEP_COLORS[step - 1]}>{t('第 {step} 封', { step })}</Tag>
        : <Tag>{t('自定义')}</Tag>,
    },
    {
      title: t('主题 / 正文预览'), key: 'subject', ellipsis: true,
      render: (_: unknown, r: DevLetter) => (
        <div>
          <Text strong style={{ fontSize: 13 }}>{r.subject || t('（无主题）')}</Text>
          <div style={{ fontSize: 12, color: '#64748b' }}>
            {r.content.slice(0, 80)}{r.content.length > 80 ? '…' : ''}
          </div>
        </div>
      ),
    },
    {
      title: t('关联客户'), key: 'customer', width: 200, ellipsis: true,
      render: (_: unknown, r: DevLetter) => (
        <div style={{ fontSize: 12 }}>
          <div>{r.company_name || <Text type="secondary">-</Text>}</div>
          {r.employee_name && <Text type="secondary" style={{ fontSize: 11 }}>{r.employee_name}</Text>}
        </div>
      ),
    },
    {
      title: t('收件邮箱'), dataIndex: 'recipient_email', key: 'recipient_email', width: 190, ellipsis: true,
      render: (v?: string) => v ? <Text style={{ fontFamily: 'monospace', fontSize: 12 }}>{v}</Text> : <Text type="secondary">-</Text>,
    },
    {
      title: t('更新时间'), dataIndex: 'updated_at', key: 'updated_at', width: 140,
      render: (v: string) => <Text type="secondary" style={{ fontSize: 12 }}>{formatDateTime(v)}</Text>,
    },
    {
      title: t('操作'), key: 'actions', width: 230, align: 'center',
      render: (_: unknown, r: DevLetter) => (
        <Space size={4}>
          <Button size="small" type="primary" ghost icon={<EditOutlined />} onClick={() => handleLoadHistoryIntoComposer(r)}>
            {t('继续编辑')}
          </Button>
          <Button size="small" icon={<CheckCircleOutlined />} onClick={() => handleMarkHistorySent(r)}>
            {t('标已发')}
          </Button>
          <Popconfirm title={t('确定删除该草稿？')} onConfirm={() => handleDeleteLetter(r.id)}>
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: '16px 20px', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Tabs
        activeKey={activeTab}
        onChange={(k) => {
          setLetterGen({ activeTab: k as 'generate' | 'drafts' | 'templates' | 'profiles' });
          if (k === 'drafts') loadDrafts();
        }}
        style={{ flex: 1 }}
        items={[
          {
            key: 'generate',
            label: <Space size={6}><SendOutlined />{t('撰写与发送')}</Space>,
            children: renderComposeTab(),
          },
          {
            key: 'drafts',
            label: (
              <Space size={6}>
                <MailOutlined />
                <span>{t('草稿箱')}</span>
                {allDrafts.length > 0 && <Tag style={{ margin: 0, fontSize: 11 }}>{allDrafts.length}</Tag>}
              </Space>
            ),
            children: (
              <Card
                title={t('邮件草稿管理')}
                size="small"
                style={{ borderRadius: 10 }}
                extra={
                  <Space size={8}>
                    <Input
                      size="small"
                      allowClear
                      placeholder={t('搜索主题/客户/邮箱/正文')}
                      value={draftSearch}
                      onChange={(e) => setDraftSearch(e.target.value)}
                      style={{ width: 220 }}
                    />
                    <Button size="small" icon={<ReloadOutlined />} onClick={loadDrafts} loading={draftsLoading}>
                      {t('刷新')}
                    </Button>
                  </Space>
                }
              >
                <Table
                  dataSource={filteredDrafts}
                  columns={draftColumns}
                  rowKey="id"
                  loading={draftsLoading}
                  size="small"
                  pagination={{ pageSize: 15, showTotal: (total) => t('共 {count} 份草稿', { count: total }) }}
                />
              </Card>
            ),
          },
          {
            key: 'templates',
            label: <Space size={6}><FileTextOutlined />{t('邮件模板')}</Space>,
            children: (
              <Card
                title={t('邮件模板管理')}
                size="small"
                style={{ borderRadius: 10 }}
                extra={<Button type="primary" icon={<PlusOutlined />} onClick={openNewTemplate}>{t('新建模板')}</Button>}
              >
                <Paragraph type="secondary" style={{ marginBottom: 12 }}>
                  {t('模板按步骤划分（第1-6封），支持')} <Text code>{'{字段名}'}</Text> {t('插入数据、')} <Text code>{'{AI:指令}'}</Text> {t('让 AI 生成内容。')}
                </Paragraph>
                <Table dataSource={templates} columns={tplColumns} rowKey="id" size="small" pagination={false} />
              </Card>
            ),
          },
          {
            key: 'profiles',
            label: <Space size={6}><ShopOutlined />{t('我的企业')}</Space>,
            children: (
              <Card
                title={t('我的企业档案')}
                size="small"
                style={{ borderRadius: 10 }}
                extra={<Button type="primary" icon={<PlusOutlined />} onClick={openNewProfile}>{t('新建档案')}</Button>}
              >
                <Paragraph type="secondary" style={{ marginBottom: 12 }}>
                  {t('保存我方企业信息，用于开发信字段替换与自动生成邮件签名。')}
                </Paragraph>
                <Table dataSource={profiles} columns={profileColumns} rowKey="id" size="small" pagination={false} />
              </Card>
            ),
          },
        ]}
      />

      {/* Professional Template Editor Modal */}
      <TemplateEditorModal
        open={tplModalOpen}
        editingTemplate={editingTpl}
        onClose={() => setTplModalOpen(false)}
        onSaved={loadTemplates}
        selectedCompany={selectedCompany}
        selectedEmployee={selectedEmployee}
        selectedProfile={selectedProfile}
      />

      {/* Profile edit modal */}
      <Modal
        title={editingProfile ? t('编辑企业档案') : t('新建企业档案')}
        open={profileModalOpen}
        onOk={handleSaveProfile}
        onCancel={() => setProfileModalOpen(false)}
        confirmLoading={profileSaving}
        okText={t('保存')}
        width={640}
        destroyOnClose
      >
        <Form form={profileForm} layout="vertical" scrollToFirstError>
          <Row gutter={12}>
            <Col span={12}><Form.Item label={t('档案名称')} name="name" rules={[{ required: true, message: t('请输入档案名称') }]}><Input placeholder={t('默认档案')} /></Form.Item></Col>
            <Col span={12}><Form.Item label={t('企业名称')} name="company_name"><Input placeholder={t('我方公司名称')} /></Form.Item></Col>
          </Row>
          <Form.Item label={t('主营产品/服务')} name="products"><Input.TextArea rows={2} /></Form.Item>
          <Row gutter={12}>
            <Col span={12}><Form.Item label={t('网站')} name="website"><Input placeholder="www.example.com" /></Form.Item></Col>
            <Col span={12}><Form.Item label={t('行业')} name="industry"><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12}>
            <Col span={12}><Form.Item label={t('国家')} name="country"><Input placeholder="China" /></Form.Item></Col>
            <Col span={12}><Form.Item label={t('地址')} name="address"><Input /></Form.Item></Col>
          </Row>
          <Form.Item label={t('企业简介')} name="introduction"><Input.TextArea rows={2} /></Form.Item>
          <Row gutter={12}>
            <Col span={12}><Form.Item label={t('联系人姓名')} name="contact_person"><Input /></Form.Item></Col>
            <Col span={12}><Form.Item label={t('电话')} name="phone"><Input /></Form.Item></Col>
          </Row>
          <Row gutter={12} align="middle">
            <Col span={16}><Form.Item label={t('邮箱')} name="email"><Input placeholder="contact@example.com" /></Form.Item></Col>
            <Col span={8}><Form.Item label={t('设为默认档案')} name="is_default" valuePropName="checked"><Switch /></Form.Item></Col>
          </Row>
          <Form.Item
            label={t('自定义邮件签名（纯文本或 HTML）')}
            name="signature"
            extra={<Text type="secondary" style={{ fontSize: 11 }}>{t('留空时，点击编辑器「插入签名」将自动根据上方联系人/公司/电话/邮箱/网站生成。')}</Text>}
          >
            <Input.TextArea rows={4} placeholder={"Best regards,\nLisa Wang\nSales Manager | Your Company Ltd.\nTel: +86 ... | Web: www.example.com"} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Field reference modal */}
      <Modal title={t('可用字段参考')} open={showFieldRef} onCancel={() => setShowFieldRef(false)} footer={null} width={640}>
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          {t('在模板和 AI 提示词中使用')} <Text code>{'{字段名}'}</Text> {t('插入数据，使用')} <Text code>{'{AI:指令}'}</Text> {t('让 AI 生成内容。')}
        </Paragraph>
        <Divider style={{ margin: '8px 0 12px' }} />
        <div style={{ maxHeight: 420, overflowY: 'auto', paddingRight: 6 }}>
        {WILDCARD_FIELDS.map((cat) => (
          <div key={cat.category} style={{ marginBottom: 14 }}>
            <Text strong style={{ fontSize: 13 }}>{cat.category}</Text>
            <div style={{ marginTop: 6 }}>
              {cat.fields.map((f) => (
                <Row key={f.key} gutter={8} style={{ marginBottom: 4 }}>
                  <Col span={8}>
                    <Tag color={f.key.startsWith('AI:') ? 'purple' : 'blue'} style={{ fontFamily: 'monospace', fontSize: 12 }}>
                      {`{${f.key}}`}
                    </Tag>
                  </Col>
                  <Col span={16}><Text type="secondary" style={{ fontSize: 12 }}>{f.desc}</Text></Col>
                </Row>
              ))}
            </div>
          </div>
        ))}
        </div>
      </Modal>
    </div>
  );
}
