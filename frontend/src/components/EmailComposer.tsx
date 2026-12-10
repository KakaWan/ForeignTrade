/** Professional Email Client Composer — WYSIWYG email formatting, live desktop/mobile preview,
 *  anti-spam & deliverability health checks, SMTP sending, and copy-and-mark-sent workflow.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Badge, Button, Collapse, Divider, Dropdown, Form, Input, Modal, Popconfirm,
  Radio, Segmented, Select, Space, Switch, Tag, Tooltip, Typography, message,
} from 'antd';
import {
  BoldOutlined, ItalicOutlined, UnderlineOutlined,
  UnorderedListOutlined, OrderedListOutlined, LinkOutlined, ClearOutlined,
  SendOutlined, CopyOutlined, SaveOutlined, SafetyCertificateOutlined,
  DesktopOutlined, MobileOutlined, EditOutlined, ExperimentOutlined,
  CheckCircleOutlined, WarningOutlined, CloseCircleOutlined, SettingOutlined,
  IdcardOutlined, CodeOutlined, MailOutlined, FileTextOutlined, ThunderboltOutlined,
  ScheduleOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { devLetterApi } from '../api/devLetters';
import { letterTemplateApi } from '../api/letterTemplates';
import { senderProfileApi } from '../api/senderProfiles';
import type {
  AppSettings, Company, DevLetter, Employee, LetterTemplate, SendQuotaStatus,
  SenderProfile, SpamCheckResult,
} from '../types';
import { colors } from '../theme/tokens';
import { useI18n } from '../i18n';
import { WILDCARD_GROUPS, buildWildcardMap, replaceWildcards } from '../utils/wildcards';

const { Text } = Typography;

/** Convert plain text into email-client-consistent HTML paragraphs (matches backend email_sender.py). */
export function plainTextToEmailHtml(text: string): string {
  const normalized = (text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return '';
  const escaped = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return normalized
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px 0;">${escaped(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** Extract clean plain text from HTML content. */
export function htmlToPlainText(html: string): string {
  if (!html) return '';
  const div = document.createElement('div');
  div.innerHTML = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, '\n');
  return (div.textContent || div.innerText || '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Extract an optional "Subject: ..." first line from AI-generated content. */
export function splitSubjectAndBody(raw: string): { subject?: string; body: string } {
  const trimmed = (raw || '').trim();
  const match = trimmed.match(/^(?:Subject|主题)\s*[:：]\s*(.+?)(?:\r?\n\r?\n|\r?\n)([\s\S]*)$/i);
  if (match) {
    return { subject: match[1].trim(), body: match[2].trim() };
  }
  return { body: trimmed };
}

export interface EmailComposerProps {
  subject: string;
  onSubjectChange: (v: string) => void;
  recipientEmail: string;
  onRecipientEmailChange: (v: string) => void;
  cc: string;
  onCcChange: (v: string) => void;
  bcc: string;
  onBccChange: (v: string) => void;
  content: string;
  bodyHtml: string;
  onContentChange: (plainText: string, html: string) => void;
  activeLetterId?: number;
  selectedCompany?: Company;
  selectedEmployee?: Employee;
  selectedProfile?: SenderProfile;
  currentStep?: number;
  language: string;
  templateName?: string;
  templates?: LetterTemplate[];
  outreachAngle?: string;
  onTemplatesChanged?: () => void;
  onProfileChanged?: () => void;
  onOpenQueueModal?: () => void;
  settings: AppSettings | null;
  quota: SendQuotaStatus | null;
  onRefreshQuota: () => void;
  onSentSuccess: (letter: DevLetter, method: 'smtp' | 'manual') => void;
  onDraftSaved: (letter: DevLetter) => void;
}

export default function EmailComposer({
  subject,
  onSubjectChange,
  recipientEmail,
  onRecipientEmailChange,
  cc,
  onCcChange,
  bcc,
  onBccChange,
  content,
  bodyHtml,
  onContentChange,
  activeLetterId,
  selectedCompany,
  selectedEmployee,
  selectedProfile,
  currentStep,
  language,
  templateName,
  templates = [],
  outreachAngle,
  onTemplatesChanged,
  onProfileChanged,
  onOpenQueueModal,
  settings,
  quota,
  onRefreshQuota,
  onSentSuccess,
  onDraftSaved,
}: EmailComposerProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const editorRef = useRef<HTMLDivElement>(null);
  const lastHtmlRef = useRef<string>('');

  const [viewMode, setViewMode] = useState<'edit' | 'desktop' | 'mobile'>('edit');
  const [showCcBcc, setShowCcBcc] = useState(Boolean(cc || bcc));
  const [appendOptOut, setAppendOptOut] = useState<boolean>(settings?.smtp_append_opt_out ?? true);
  const [sending, setSending] = useState(false);
  const [testingSelf, setTestingSelf] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [markingSent, setMarkingSent] = useState(false);

  // Save-as-Template modal state
  const [saveTplModalOpen, setSaveTplModalOpen] = useState(false);
  const [saveTplMode, setSaveTplMode] = useState<'new' | 'overwrite'>('new');
  const [saveTplLoading, setSaveTplLoading] = useState(false);
  const [saveTplForm] = Form.useForm();

  // Signature definition modal state
  const [sigModalOpen, setSigModalOpen] = useState(false);
  const [sigDraft, setSigDraft] = useState('');
  const [sigSaving, setSigSaving] = useState(false);

  // Wildcard map from current employee + company + sender profile
  const wildcardMap = useMemo(
    () => buildWildcardMap(selectedEmployee, selectedCompany, selectedProfile),
    [selectedEmployee, selectedCompany, selectedProfile],
  );

  // Link insert modal
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkText, setLinkText] = useState('');

  // Spam & deliverability check
  const [spamCheck, setSpamCheck] = useState<SpamCheckResult | null>(null);
  const [checkingSpam, setCheckingSpam] = useState(false);

  // Sync opt-out default when settings load
  useEffect(() => {
    if (settings && typeof settings.smtp_append_opt_out === 'boolean') {
      setAppendOptOut(settings.smtp_append_opt_out);
    }
  }, [settings?.smtp_append_opt_out]);

  // Sync external HTML/content changes (e.g., AI generation or switching employee) into contentEditable
  const effectiveHtml = useMemo(() => {
    if (bodyHtml && bodyHtml.trim()) return bodyHtml;
    if (content && content.trim()) return plainTextToEmailHtml(content);
    return '';
  }, [bodyHtml, content]);

  useEffect(() => {
    if (viewMode !== 'edit') return;
    const el = editorRef.current;
    if (!el) return;
    if (effectiveHtml !== lastHtmlRef.current) {
      el.innerHTML = effectiveHtml;
      lastHtmlRef.current = effectiveHtml;
    }
  }, [effectiveHtml, viewMode]);

  // Resolved subject / content / html (with wildcards replaced using selected customer/sender data)
  const resolvedSubject = useMemo(() => replaceWildcards(subject, wildcardMap), [subject, wildcardMap]);
  const resolvedContent = useMemo(() => replaceWildcards(content, wildcardMap), [content, wildcardMap]);
  const resolvedHtml = useMemo(() => replaceWildcards(effectiveHtml, wildcardMap), [effectiveHtml, wildcardMap]);

  // Debounced deliverability / spam check (checks resolved content so valid wildcards don't false-alarm)
  useEffect(() => {
    if (!resolvedSubject.trim() && !resolvedContent.trim()) {
      setSpamCheck(null);
      return;
    }
    const timer = setTimeout(async () => {
      setCheckingSpam(true);
      try {
        const res = await devLetterApi.spamCheck({
          subject: resolvedSubject,
          content: resolvedContent,
          body_html: resolvedHtml || undefined,
          to_email: recipientEmail || undefined,
          company_id: selectedCompany?.id,
          employee_id: selectedEmployee?.id,
          append_opt_out: appendOptOut,
        });
        setSpamCheck(res);
      } catch {
        // Ignore transient errors
      } finally {
        setCheckingSpam(false);
      }
    }, 550);
    return () => clearTimeout(timer);
  }, [resolvedSubject, resolvedContent, resolvedHtml, recipientEmail, selectedCompany?.id, selectedEmployee?.id, appendOptOut]);

  // Candidate recipient emails from selected employee + company
  const recipientOptions = useMemo(() => {
    const opts: { label: string; value: string; badge?: string }[] = [];
    const seen = new Set<string>();
    const pushOpt = (email: string, tag: string) => {
      const clean = email.trim();
      if (!clean || seen.has(clean.toLowerCase())) return;
      seen.add(clean.toLowerCase());
      opts.push({ value: clean, label: `${clean} (${tag})`, badge: tag });
    };
    if (selectedEmployee?.emails?.length) {
      // Sort primary & valid first
      const sorted = [...selectedEmployee.emails].sort((a, b) => {
        if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
        const rank = (s: string) => (s === 'valid' ? 0 : s === 'likely_valid' ? 1 : 2);
        return rank(a.verification_status) - rank(b.verification_status);
      });
      for (const e of sorted) {
        const statusLabel =
          e.verification_status === 'valid' ? t('已验证')
          : e.verification_status === 'likely_valid' ? t('可能有效')
          : t('未验证');
        pushOpt(e.email, e.is_primary ? `${t('主邮箱')} · ${statusLabel}` : statusLabel);
      }
    }
    if (selectedEmployee?.personal_email) {
      pushOpt(selectedEmployee.personal_email, t('个人邮箱'));
    }
    if (selectedCompany?.open_email) {
      for (const addr of selectedCompany.open_email.split(/[,;\s]+/)) {
        if (addr.includes('@')) pushOpt(addr, t('企业公开邮箱'));
      }
    }
    return opts;
  }, [selectedEmployee, selectedCompany, t]);

  // Resolve matching email_id if recipientEmail belongs to employee.emails
  const matchedEmailId = useMemo(() => {
    if (!recipientEmail || !selectedEmployee?.emails?.length) return undefined;
    const found = selectedEmployee.emails.find(
      (e) => e.email.toLowerCase() === recipientEmail.trim().toLowerCase(),
    );
    return found?.id;
  }, [recipientEmail, selectedEmployee]);

  const handleEditorInput = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const html = el.innerHTML;
    lastHtmlRef.current = html;
    const plain = htmlToPlainText(html);
    onContentChange(plain, html);
  }, [onContentChange]);

  const execFormat = (command: string, value?: string) => {
    if (viewMode !== 'edit') setViewMode('edit');
    setTimeout(() => {
      editorRef.current?.focus();
      document.execCommand(command, false, value);
      handleEditorInput();
    }, 0);
  };

  const handleInsertLink = () => {
    if (!linkUrl || linkUrl === 'https://') {
      message.warning(t('请输入有效链接地址'));
      return;
    }
    const label = linkText.trim() || linkUrl;
    const aTag = `<a href="${linkUrl.trim()}" style="color:#2563eb;text-decoration:underline;">${label}</a>`;
    execFormat('insertHTML', aTag);
    setLinkModalOpen(false);
    setLinkUrl('https://');
    setLinkText('');
  };

  const buildDefaultSignatureText = (profile?: SenderProfile): string => {
    if (!profile) return '';
    const lines: string[] = [];
    if (profile.contact_person) lines.push(profile.contact_person);
    if (profile.company_name) lines.push(profile.company_name);
    if (profile.phone) lines.push(`Tel: ${profile.phone}`);
    if (profile.email) lines.push(`Email: ${profile.email}`);
    if (profile.website) lines.push(`Web: ${profile.website}`);
    if (profile.address) lines.push(profile.address);
    return lines.join('\n');
  };

  const renderSignatureHtml = (rawSig: string): string => {
    const trimmed = rawSig.trim();
    if (!trimmed) return '';
    // If user entered raw HTML tags, keep them wrapped in signature divider; otherwise convert plain lines cleanly
    const inner = /<[a-z][\s\S]*>/i.test(trimmed)
      ? trimmed
      : trimmed
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/\r?\n/g, '<br>');
    return `<div style="margin:16px 0 0 0;padding-top:10px;border-top:1px solid #e5e7eb;color:#4b5563;font-size:13px;line-height:1.55;">${inner}</div>`;
  };

  const openSignatureModal = () => {
    if (!selectedProfile) {
      message.warning(t('请先在左侧选择或新建「我的企业档案」后再定义签名'));
      return;
    }
    setSigDraft(selectedProfile.signature || buildDefaultSignatureText(selectedProfile));
    setSigModalOpen(true);
  };

  const handleSaveSignature = async () => {
    if (!selectedProfile) return;
    setSigSaving(true);
    try {
      await senderProfileApi.update(selectedProfile.id, { signature: sigDraft });
      message.success(t('签名已保存到企业档案「{name}」', { name: selectedProfile.company_name || selectedProfile.name }));
      setSigModalOpen(false);
      onProfileChanged?.();
    } catch (err: unknown) {
      const e = err as { _userMessage?: string; response?: { data?: { detail?: string } }; message?: string };
      message.error(`${t('保存签名失败')}: ${e?._userMessage || e?.response?.data?.detail || e?.message || ''}`);
    } finally {
      setSigSaving(false);
    }
  };

  const handleInsertSignature = () => {
    if (!selectedProfile) {
      message.warning(t('请先选择「我的企业档案」'));
      return;
    }
    const raw = (selectedProfile.signature || '').trim() || buildDefaultSignatureText(selectedProfile);
    if (!raw) {
      openSignatureModal();
      return;
    }
    execFormat('insertHTML', renderSignatureHtml(raw));
  };

  const handleReplaceWildcardsInPlace = () => {
    const newSubj = replaceWildcards(subject, wildcardMap);
    const newHtml = replaceWildcards(effectiveHtml, wildcardMap);
    const newPlain = replaceWildcards(content, wildcardMap);
    if (newSubj === subject && newHtml === effectiveHtml && newPlain === content) {
      message.info(t('当前内容中没有可替换的通配符（或尚未选择客户/我方档案）'));
      return;
    }
    onSubjectChange(newSubj);
    onContentChange(newPlain, newHtml);
    message.success(t('已将主题与正文中的通配符替换为实际客户/企业数据'));
  };

  const handleLoadTemplate = (tpl: LetterTemplate) => {
    const { subject: parsedSubject, body } = splitSubjectAndBody(tpl.content);
    if (parsedSubject) onSubjectChange(parsedSubject);
    onContentChange(body, plainTextToEmailHtml(body));
    message.success(t('已载入模板「{name}」（保留通配符，预览与发送时自动替换）', { name: tpl.name }));
  };

  const openSaveAsTemplateModal = () => {
    if (!content.trim()) {
      message.warning(t('请先填写邮件正文后再保存为模板'));
      return;
    }
    setSaveTplMode('new');
    const stepTpl = templates.find((tpl) => tpl.step === currentStep);
    saveTplForm.setFieldsValue({
      name: subject.trim() ? subject.trim().slice(0, 40) : t('自定义模板'),
      step: undefined,
      target_template_id: stepTpl?.id || templates[0]?.id,
      include_subject: Boolean(subject.trim()),
    });
    setSaveTplModalOpen(true);
  };

  const handleConfirmSaveAsTemplate = async () => {
    try {
      const values = await saveTplForm.validateFields();
      setSaveTplLoading(true);
      const rawContent = values.include_subject && subject.trim()
        ? `Subject: ${subject.trim()}\n\n${content.trim()}`
        : content.trim();
      if (saveTplMode === 'overwrite') {
        await letterTemplateApi.update(values.target_template_id, { content: rawContent });
        message.success(t('已更新目标邮件模板'));
      } else {
        await letterTemplateApi.create({
          name: values.name.trim(),
          step: values.step ?? undefined,
          content: rawContent,
        });
        message.success(t('已保存为新邮件模板'));
      }
      setSaveTplModalOpen(false);
      onTemplatesChanged?.();
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'errorFields' in err) return;
      const detail = (err as { _userMessage?: string; response?: { data?: { detail?: string } } })?._userMessage
        || (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      message.error(detail || t('保存模板失败'));
    } finally {
      setSaveTplLoading(false);
    }
  };

  const handleSuggestSubject = () => {
    const prod = selectedProfile?.products?.split(/[,，、\n]/)[0]?.trim() || selectedCompany?.industry || 'Cooperation';
    const comp = selectedCompany?.name || '';
    const myComp = selectedProfile?.company_name || '';
    const step = currentStep || 1;
    const suggestions: Record<number, string> = {
      1: comp ? `Partnership idea for ${comp} — ${prod}` : `Introduction from ${myComp || 'our team'}`,
      2: comp ? `Popular ${prod} options for ${comp}` : `Recommended ${prod} catalog`,
      3: myComp ? `How ${myComp} supports reliable ${prod} supply` : `Quality & delivery overview`,
      4: comp ? `Quick question regarding ${comp}'s sourcing` : `Quick question on your supply chain`,
      5: comp ? `Following up: ${prod} for ${comp}` : `Following up on my previous note`,
      6: comp ? `Keeping in touch — ${myComp || prod}` : `Closing the loop for now`,
    };
    onSubjectChange(suggestions[step] || suggestions[1]);
  };

  const handleSaveDraft = async () => {
    if (!content.trim()) {
      message.warning(t('请先填写邮件正文'));
      return;
    }
    setSavingDraft(true);
    try {
      let saved: DevLetter;
      if (activeLetterId) {
        saved = await devLetterApi.update(activeLetterId, {
          subject: subject || undefined,
          recipient_email: recipientEmail || undefined,
          cc: cc || undefined,
          bcc: bcc || undefined,
          content,
          body_html: effectiveHtml || undefined,
          language,
        });
      } else {
        saved = await devLetterApi.create({
          employee_id: selectedEmployee?.id,
          company_id: selectedCompany?.id,
          email_id: matchedEmailId,
          subject: subject || undefined,
          recipient_email: recipientEmail || undefined,
          cc: cc || undefined,
          bcc: bcc || undefined,
          content,
          body_html: effectiveHtml || undefined,
          step: currentStep,
          language,
          template_name: templateName,
          is_sent: false,
        });
      }
      message.success(t('草稿已保存'));
      onDraftSaved(saved);
    } catch (err: unknown) {
      const e = err as { _userMessage?: string; response?: { status?: number; data?: { detail?: string } }; message?: string };
      const detail = e?._userMessage || e?.response?.data?.detail || e?.message || t('未知错误');
      console.error('Save draft failed:', err);
      message.error({ content: `${t('保存草稿失败')}: ${detail}`, duration: 6 });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleCopyAndMarkSent = async () => {
    if (!resolvedContent.trim()) {
      message.warning(t('请先填写邮件正文'));
      return;
    }
    setMarkingSent(true);
    try {
      // Copy both rich HTML and plain text (with wildcards resolved) so pasting into Outlook/Gmail preserves exact formatting
      const fullCopyText = resolvedSubject ? `Subject: ${resolvedSubject}\n\n${resolvedContent}` : resolvedContent;
      try {
        if (navigator.clipboard && 'write' in navigator.clipboard && typeof ClipboardItem !== 'undefined' && resolvedHtml) {
          const wrappedHtml = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.65;color:#1f2937;">${resolvedHtml}</div>`;
          await navigator.clipboard.write([
            new ClipboardItem({
              'text/html': new Blob([wrappedHtml], { type: 'text/html' }),
              'text/plain': new Blob([resolvedContent], { type: 'text/plain' }),
            }),
          ]);
        } else {
          await navigator.clipboard.writeText(fullCopyText);
        }
      } catch {
        // Fallback if clipboard blocked
      }

      let saved: DevLetter;
      if (activeLetterId) {
        saved = await devLetterApi.update(activeLetterId, {
          subject: resolvedSubject || undefined,
          recipient_email: recipientEmail || undefined,
          cc: cc || undefined,
          bcc: bcc || undefined,
          content: resolvedContent,
          body_html: resolvedHtml || undefined,
          language,
          is_sent: true,
          send_method: 'manual',
          progress: 'sent',
        });
      } else {
        saved = await devLetterApi.create({
          employee_id: selectedEmployee?.id,
          company_id: selectedCompany?.id,
          email_id: matchedEmailId,
          subject: resolvedSubject || undefined,
          recipient_email: recipientEmail || undefined,
          cc: cc || undefined,
          bcc: bcc || undefined,
          content: resolvedContent,
          body_html: resolvedHtml || undefined,
          step: currentStep,
          language,
          template_name: templateName,
          is_sent: true,
          send_method: 'manual',
        });
      }
      message.success(t('已复制排版内容（通配符已自动替换）并标记为「已发送」'));
      onSentSuccess(saved, 'manual');
    } catch (err: unknown) {
      const e = err as { _userMessage?: string; response?: { data?: { detail?: string } }; message?: string };
      const detail = e?._userMessage || e?.response?.data?.detail || e?.message || t('未知错误');
      console.error('Mark sent failed:', err);
      message.error({ content: `${t('标记已发送失败')}: ${detail}`, duration: 6 });
    } finally {
      setMarkingSent(false);
    }
  };

  const handleSendSmtp = async (isTest = false) => {
    const targetTo = isTest ? (settings?.smtp_user || '') : recipientEmail.trim();
    if (!targetTo) {
      message.warning(isTest ? t('请先在设置中配置发件人 SMTP 账号') : t('请先填写或选择收件人邮箱'));
      return;
    }
    if (!resolvedSubject.trim()) {
      message.warning(t('请填写邮件主题'));
      return;
    }
    if (!resolvedContent.trim()) {
      message.warning(t('请填写邮件正文'));
      return;
    }

    if (isTest) setTestingSelf(true);
    else setSending(true);

    try {
      const sentLetter = await devLetterApi.send({
        letter_id: isTest ? undefined : activeLetterId,
        employee_id: selectedEmployee?.id,
        company_id: selectedCompany?.id,
        email_id: matchedEmailId,
        sender_profile_id: selectedProfile?.id,
        to_email: targetTo,
        cc: isTest ? undefined : (cc || undefined),
        bcc: isTest ? undefined : (bcc || undefined),
        subject: isTest ? `[TEST] ${resolvedSubject}` : resolvedSubject,
        content: resolvedContent,
        body_html: resolvedHtml || undefined,
        step: currentStep,
        language,
        template_name: templateName,
        append_opt_out: isTest ? false : appendOptOut,
        is_test: isTest,
      });

      if (isTest) {
        message.success(t('测试邮件已发送至您的发件邮箱 {email}，请查收排版效果', { email: targetTo }));
      } else {
        message.success(t('邮件已通过 SMTP 成功发送给 {email}', { email: targetTo }));
        onRefreshQuota();
        onSentSuccess(sentLetter, 'smtp');
      }
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      message.error(detail || t('邮件发送失败'));
      onRefreshQuota();
    } finally {
      setSending(false);
      setTestingSelf(false);
    }
  };

  const smtpReady = Boolean(quota?.smtp_configured);
  const riskColor =
    !spamCheck ? '#64748b'
    : spamCheck.risk_level === 'low' ? '#16a34a'
    : spamCheck.risk_level === 'medium' ? '#d97706'
    : '#dc2626';

  const optOutPreview = appendOptOut && settings?.smtp_opt_out_text ? settings.smtp_opt_out_text : '';

  return (
    <div
      style={{
        background: '#ffffff',
        border: `1px solid ${colors.hairlineStrong}`,
        borderRadius: 12,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top status bar: SMTP quota + Deliverability score + View mode */}
      <div
        style={{
          padding: '10px 16px',
          background: '#fafafa',
          borderBottom: `1px solid ${colors.hairline}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <Space size={10} wrap>
          <Space size={6}>
            <MailOutlined style={{ color: colors.primary }} />
            <Text strong style={{ fontSize: 13 }}>{t('专业邮件编辑器')}</Text>
          </Space>

          {quota && (
            smtpReady ? (
              <Tooltip title={quota.block_reason || t('发送频率受日/时上限与最小间隔保护，保障邮箱信誉')}>
                <Tag
                  color={quota.can_send_now ? 'green' : 'orange'}
                  style={{ margin: 0, borderRadius: 999, fontSize: 11 }}
                >
                  {t('今日')} {quota.sent_today}/{quota.daily_limit} · {t('本小时')} {quota.sent_last_hour}/{quota.hourly_limit}
                  {quota.wait_seconds > 0 ? ` · ${t('冷却')} ${quota.wait_seconds}s` : ''}
                </Tag>
              </Tooltip>
            ) : (
              <Button
                type="link"
                size="small"
                icon={<SettingOutlined />}
                onClick={() => navigate('/settings')}
                style={{ padding: 0, fontSize: 12 }}
              >
                {t('未配置 SMTP（仍可复制发信）')}
              </Button>
            )
          )}

          {spamCheck && (
            <Tag
              icon={<SafetyCertificateOutlined />}
              style={{
                margin: 0,
                borderRadius: 999,
                fontSize: 11,
                color: riskColor,
                borderColor: `${riskColor}44`,
                background: `${riskColor}10`,
              }}
            >
              {t('送达健康度')} {spamCheck.score}/100
              {checkingSpam ? ' ...' : ''}
            </Tag>
          )}
        </Space>

        <Segmented
          size="small"
          value={viewMode}
          onChange={(v) => setViewMode(v as 'edit' | 'desktop' | 'mobile')}
          options={[
            { label: <Space size={4}><EditOutlined />{t('编辑')}</Space>, value: 'edit' },
            { label: <Space size={4}><DesktopOutlined />{t('桌面预览')}</Space>, value: 'desktop' },
            { label: <Space size={4}><MobileOutlined />{t('手机预览')}</Space>, value: 'mobile' },
          ]}
        />
      </div>

      {/* Optional per-contact Outreach Angle memo banner */}
      {outreachAngle && (
        <div
          style={{
            padding: '6px 16px',
            background: '#eff6ff',
            borderBottom: `1px solid ${colors.hairline}`,
            fontSize: 12,
            color: '#1d4ed8',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <ScheduleOutlined />
          <span><strong>{t('当前联系人切入角度备忘')}：</strong>{outreachAngle}</span>
        </div>
      )}

      {/* Email Header Fields (From / To / CC / BCC / Subject) */}
      <div style={{ padding: '10px 16px', borderBottom: `1px solid ${colors.hairline}`, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {/* From */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Text type="secondary" style={{ width: 56, fontSize: 12, flexShrink: 0 }}>{t('发件人')}</Text>
          <Text style={{ fontSize: 13 }}>
            {selectedProfile?.contact_person || settings?.smtp_from_name || t('未设置发件人名')}
            {' '}
            <Text type="secondary" style={{ fontSize: 12 }}>
              &lt;{settings?.smtp_user || selectedProfile?.email || t('未配置 SMTP 邮箱')}&gt;
            </Text>
          </Text>
        </div>

        {/* To */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Text type="secondary" style={{ width: 56, fontSize: 12, flexShrink: 0 }}>{t('收件人')}</Text>
          <div style={{ flex: 1, display: 'flex', gap: 6, alignItems: 'center' }}>
            <Select
              mode="tags"
              maxCount={1}
              value={recipientEmail ? [recipientEmail] : []}
              onChange={(vals) => onRecipientEmailChange((vals[vals.length - 1] || '').trim())}
              placeholder={t('选择联系人邮箱，或直接输入收件邮箱后回车')}
              style={{ flex: 1 }}
              size="small"
              options={recipientOptions}
              tokenSeparators={[',', ';', ' ']}
            />
            <Button
              type="text"
              size="small"
              onClick={() => setShowCcBcc((v) => !v)}
              style={{ fontSize: 12, color: '#64748b' }}
            >
              {showCcBcc ? t('收起抄送') : 'Cc / Bcc'}
            </Button>
          </div>
        </div>

        {/* Optional Cc / Bcc */}
        {showCcBcc && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, paddingLeft: 66 }}>
            <Input
              size="small"
              addonBefore="Cc"
              placeholder={t('抄送邮箱，多个用逗号分隔')}
              value={cc}
              onChange={(e) => onCcChange(e.target.value)}
            />
            <Input
              size="small"
              addonBefore="Bcc"
              placeholder={t('密送邮箱，多个用逗号分隔')}
              value={bcc}
              onChange={(e) => onBccChange(e.target.value)}
            />
          </div>
        )}

        {/* Subject */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Text type="secondary" style={{ width: 56, fontSize: 12, flexShrink: 0 }}>{t('主题')}</Text>
          <Input
            size="small"
            value={subject}
            onChange={(e) => onSubjectChange(e.target.value)}
            placeholder={t('输入清晰具体的商务邮件主题（建议 30–65 字符）')}
            style={{ flex: 1, fontWeight: 500 }}
            suffix={
              <Tooltip title={t('根据当前客户与阶段生成建议主题')}>
                <Button
                  type="link"
                  size="small"
                  onClick={handleSuggestSubject}
                  style={{ padding: 0, height: 18, fontSize: 11 }}
                >
                  {t('建议主题')}
                </Button>
              </Tooltip>
            }
          />
        </div>
      </div>

      {/* Formatting Toolbar (only in Edit mode) */}
      {viewMode === 'edit' && (
        <div
          style={{
            padding: '6px 14px',
            background: '#f8fafc',
            borderBottom: `1px solid ${colors.hairline}`,
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 4,
          }}
        >
          <Tooltip title={t('加粗')}><Button size="small" type="text" icon={<BoldOutlined />} onClick={() => execFormat('bold')} /></Tooltip>
          <Tooltip title={t('斜体')}><Button size="small" type="text" icon={<ItalicOutlined />} onClick={() => execFormat('italic')} /></Tooltip>
          <Tooltip title={t('下划线')}><Button size="small" type="text" icon={<UnderlineOutlined />} onClick={() => execFormat('underline')} /></Tooltip>
          <Divider type="vertical" style={{ margin: '0 4px' }} />
          <Tooltip title={t('无序列表')}><Button size="small" type="text" icon={<UnorderedListOutlined />} onClick={() => execFormat('insertUnorderedList')} /></Tooltip>
          <Tooltip title={t('有序列表')}><Button size="small" type="text" icon={<OrderedListOutlined />} onClick={() => execFormat('insertOrderedList')} /></Tooltip>
          <Tooltip title={t('插入链接')}><Button size="small" type="text" icon={<LinkOutlined />} onClick={() => setLinkModalOpen(true)} /></Tooltip>
          <Tooltip title={t('清除格式')}><Button size="small" type="text" icon={<ClearOutlined />} onClick={() => execFormat('removeFormat')} /></Tooltip>
          <Divider type="vertical" style={{ margin: '0 4px' }} />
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
                  onClick: () => execFormat('insertText', `{${v.key}}`),
                })),
              })),
            }}
            trigger={['click']}
          >
            <Button size="small" type="text" icon={<CodeOutlined />} style={{ fontSize: 12 }}>
              {t('插入通配符')}
            </Button>
          </Dropdown>
          <Tooltip title={t('将主题和正文中的 {FirstName}、{CompanyName} 等通配符立即替换为当前客户与我方数据')}>
            <Button
              size="small"
              type="text"
              icon={<ThunderboltOutlined />}
              onClick={handleReplaceWildcardsInPlace}
              style={{ fontSize: 12 }}
            >
              {t('替换通配符')}
            </Button>
          </Tooltip>
          {templates.length > 0 && (
            <Dropdown
              menu={{
                style: { maxHeight: 280, overflowY: 'auto' },
                items: templates.map((tpl) => ({
                  key: String(tpl.id),
                  label: tpl.step ? `[Step ${tpl.step}] ${tpl.name}` : tpl.name,
                  onClick: () => handleLoadTemplate(tpl),
                })),
              }}
              trigger={['click']}
            >
              <Button size="small" type="text" icon={<FileTextOutlined />} style={{ fontSize: 12 }}>
                {t('载入模板')}
              </Button>
            </Dropdown>
          )}
          <Dropdown
            menu={{
              items: [
                { key: 'insert', icon: <IdcardOutlined />, label: t('插入当前签名'), onClick: handleInsertSignature },
                { key: 'edit', icon: <EditOutlined />, label: t('定义 / 编辑签名...'), onClick: openSignatureModal },
              ],
            }}
            trigger={['click']}
          >
            <Button
              size="small"
              type="text"
              icon={<IdcardOutlined />}
              style={{ fontSize: 12 }}
            >
              {t('签名')}
            </Button>
          </Dropdown>
          <div style={{ flex: 1 }} />
          <Space size={6}>
            <Tooltip title={t('符合 CAN-SPAM / GDPR 商务规范，显著降低客户点“举报垃圾邮件”风险')}>
              <Text type="secondary" style={{ fontSize: 11 }}>{t('合规退订提示')}</Text>
            </Tooltip>
            <Switch size="small" checked={appendOptOut} onChange={setAppendOptOut} />
          </Space>
        </div>
      )}

      {/* Editor Canvas OR Realistic Email Client Preview */}
      {viewMode === 'edit' ? (
        <div style={{ padding: '16px 20px', minHeight: 280, maxHeight: 460, overflowY: 'auto', background: '#ffffff' }}>
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onInput={handleEditorInput}
            data-placeholder={t('在此直接撰写自定义邮件，或在左侧点击「AI 生成」后继续精修排版...')}
            style={{
              outline: 'none',
              minHeight: 220,
              maxWidth: 680,
              fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
              fontSize: 14,
              lineHeight: 1.65,
              color: '#1f2937',
              wordBreak: 'break-word',
            }}
          />
          {optOutPreview && (
            <div
              style={{
                marginTop: 20,
                paddingTop: 10,
                borderTop: '1px solid #e5e7eb',
                fontSize: 12,
                color: '#6b7280',
                maxWidth: 680,
                userSelect: 'none',
              }}
            >
              {optOutPreview}
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            padding: 20,
            background: '#f1f5f9',
            minHeight: 300,
            maxHeight: 480,
            overflowY: 'auto',
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: viewMode === 'mobile' ? 375 : '100%',
              maxWidth: 680,
              background: '#ffffff',
              borderRadius: 10,
              border: '1px solid #e2e8f0',
              boxShadow: '0 2px 10px rgba(0,0,0,0.04)',
              overflow: 'hidden',
            }}
          >
            {/* Simulated Inbox Header (shows resolved wildcards!) */}
            <div style={{ padding: '14px 18px', borderBottom: '1px solid #f1f5f9', background: '#fafafa' }}>
              <div style={{ fontSize: 16, fontWeight: 600, color: '#0f172a', marginBottom: 6 }}>
                {resolvedSubject || t('（无主题）')}
              </div>
              <div style={{ fontSize: 12, color: '#475569' }}>
                <strong>{selectedProfile?.contact_person || settings?.smtp_from_name || 'Sender'}</strong>
                {' '}&lt;{settings?.smtp_user || selectedProfile?.email || 'sender@example.com'}&gt;
              </div>
              <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                To: {recipientEmail || 'recipient@company.com'}
                {cc ? ` · Cc: ${cc}` : ''}
              </div>
            </div>
            {/* Rendered Email Body (shows resolved wildcards!) */}
            <div
              style={{
                padding: '18px 20px',
                fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
                fontSize: 14,
                lineHeight: 1.65,
                color: '#1f2937',
                wordBreak: 'break-word',
              }}
            >
              <div dangerouslySetInnerHTML={{ __html: resolvedHtml || `<p style="color:#94a3b8;">${t('暂无正文内容')}</p>` }} />
              {optOutPreview && (
                <div
                  style={{
                    marginTop: 24,
                    paddingTop: 12,
                    borderTop: '1px solid #e5e7eb',
                    fontSize: 12,
                    color: '#6b7280',
                    lineHeight: 1.5,
                  }}
                >
                  {optOutPreview}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Deliverability & Anti-Spam Pre-flight Issues */}
      {spamCheck && spamCheck.issues.length > 0 && (
        <div style={{ borderTop: `1px solid ${colors.hairline}`, background: '#fffbeb' }}>
          <Collapse
            ghost
            size="small"
            defaultActiveKey={spamCheck.risk_level === 'high' ? ['issues'] : []}
            items={[
              {
                key: 'issues',
                label: (
                  <Space size={6}>
                    {spamCheck.risk_level === 'high' ? (
                      <CloseCircleOutlined style={{ color: '#dc2626' }} />
                    ) : spamCheck.risk_level === 'medium' ? (
                      <WarningOutlined style={{ color: '#d97706' }} />
                    ) : (
                      <CheckCircleOutlined style={{ color: '#16a34a' }} />
                    )}
                    <Text style={{ fontSize: 12, fontWeight: 500 }}>
                      {t('发前送达体检：{count} 项建议', { count: spamCheck.issues.length })}
                    </Text>
                  </Space>
                ),
                children: (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 4 }}>
                    {spamCheck.issues.map((issue, idx) => (
                      <div key={idx} style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                        <Badge
                          color={issue.level === 'error' ? '#dc2626' : issue.level === 'warning' ? '#d97706' : '#3b82f6'}
                          style={{ marginTop: 4 }}
                        />
                        <div>
                          <Text strong style={{ fontSize: 12 }}>{issue.message}</Text>
                          <Text type="secondary" style={{ fontSize: 12 }}> — {issue.suggestion}</Text>
                        </div>
                      </div>
                    ))}
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      {/* Action Footer */}
      <div
        style={{
          padding: '10px 16px',
          background: '#fafafa',
          borderTop: `1px solid ${colors.hairline}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <Space size={8} wrap>
          <Button
            size="small"
            icon={<SaveOutlined />}
            onClick={handleSaveDraft}
            loading={savingDraft}
            disabled={!content.trim()}
          >
            {t('保存草稿')}
          </Button>
          {onOpenQueueModal && (
            <Tooltip title={t('将当前专属邮件加入外联待发队列，自动按同企业冷却期错峰排期')}>
              <Button
                size="small"
                icon={<ScheduleOutlined style={{ color: '#4f46e5' }} />}
                onClick={onOpenQueueModal}
              >
                {t('加入待发队列')}
              </Button>
            </Tooltip>
          )}
          <Tooltip title={t('将当前编辑器内容（含通配符与主题）保存为可复用邮件模板')}>
            <Button
              size="small"
              icon={<FileTextOutlined />}
              onClick={openSaveAsTemplateModal}
              disabled={!content.trim()}
            >
              {t('存为模板')}
            </Button>
          </Tooltip>
          {smtpReady && (
            <Tooltip title={t('发送到您自己的发件邮箱，检查真实客户端排版，不影响客户状态')}>
              <Button
                size="small"
                icon={<ExperimentOutlined />}
                onClick={() => handleSendSmtp(true)}
                loading={testingSelf}
                disabled={!content.trim() || !subject.trim()}
              >
                {t('发测试邮件给自己')}
              </Button>
            </Tooltip>
          )}
        </Space>

        <Space size={8} wrap>
          <Tooltip title={t('复制富文本排版内容到剪贴板，自动标记为「已发送」并更新客户进度')}>
            <Button
              icon={<CopyOutlined />}
              onClick={handleCopyAndMarkSent}
              loading={markingSent}
              disabled={!content.trim()}
            >
              {t('复制并标记已发送')}
            </Button>
          </Tooltip>

          {smtpReady ? (
            spamCheck && spamCheck.risk_level !== 'low' ? (
              <Popconfirm
                title={t('当前送达健康度为 {score}/100，确定仍要发送？', { score: spamCheck.score })}
                description={t('建议先根据体检提示优化内容后再发送，以提高进箱率。')}
                onConfirm={() => handleSendSmtp(false)}
                okText={t('确认发送')}
                cancelText={t('返回优化')}
                disabled={!quota?.can_send_now || !recipientEmail.trim() || !subject.trim() || !content.trim()}
              >
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  loading={sending}
                  disabled={!quota?.can_send_now || !recipientEmail.trim() || !subject.trim() || !content.trim() || (spamCheck?.issues.some((i) => i.level === 'error'))}
                >
                  {t('SMTP 发送邮件')}
                </Button>
              </Popconfirm>
            ) : (
              <Tooltip title={quota?.block_reason || (!recipientEmail.trim() ? t('请先选择或填写收件人邮箱') : '')}>
                <Button
                  type="primary"
                  icon={<SendOutlined />}
                  onClick={() => handleSendSmtp(false)}
                  loading={sending}
                  disabled={!quota?.can_send_now || !recipientEmail.trim() || !subject.trim() || !content.trim() || Boolean(spamCheck?.issues.some((i) => i.level === 'error'))}
                >
                  {t('SMTP 发送邮件')}
                </Button>
              </Tooltip>
            )
          ) : (
            <Tooltip title={t('在设置页配置 SMTP 后即可一键直发')}>
              <Button
                type="primary"
                icon={<SettingOutlined />}
                onClick={() => navigate('/settings')}
              >
                {t('配置 SMTP 发信')}
              </Button>
            </Tooltip>
          )}
        </Space>
      </div>

      {/* Signature Definition Modal */}
      <Modal
        title={
          <Space>
            <IdcardOutlined style={{ color: colors.primary }} />
            <span>{t('定义邮件签名')}</span>
            {selectedProfile && <Tag color="blue">{selectedProfile.company_name || selectedProfile.name}</Tag>}
          </Space>
        }
        open={sigModalOpen}
        onOk={handleSaveSignature}
        onCancel={() => setSigModalOpen(false)}
        confirmLoading={sigSaving}
        okText={t('保存签名')}
        width={620}
        destroyOnClose
      >
        <div style={{ marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('支持纯文本或 HTML 签名，保存在当前「我的企业档案」中，随时一键插入。')}
          </Text>
          <Button
            size="small"
            onClick={() => setSigDraft(buildDefaultSignatureText(selectedProfile))}
          >
            {t('按企业档案自动生成')}
          </Button>
        </div>
        <Input.TextArea
          rows={6}
          value={sigDraft}
          onChange={(e) => setSigDraft(e.target.value)}
          placeholder={"Best regards,\nAlex Chen\nSales Manager | Your Company Ltd.\nTel: +86 ... | Email: sales@company.com\nWeb: https://www.company.com"}
          style={{ fontFamily: 'monospace', fontSize: 13 }}
        />
        <div style={{ marginTop: 12 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>{t('实时效果预览')}：</Text>
          <div
            style={{
              marginTop: 6,
              padding: '10px 14px',
              background: '#fafafa',
              borderRadius: 8,
              border: '1px solid #e5e7eb',
              minHeight: 60,
            }}
            dangerouslySetInnerHTML={{
              __html: sigDraft.trim()
                ? renderSignatureHtml(sigDraft)
                : `<span style="color:#94a3b8;font-size:12px;">${t('暂无签名内容')}</span>`,
            }}
          />
        </div>
      </Modal>

      {/* Save as Template Modal */}
      <Modal
        title={<Space><FileTextOutlined style={{ color: colors.primary }} />{t('保存邮件内容为模板')}</Space>}
        open={saveTplModalOpen}
        onOk={handleConfirmSaveAsTemplate}
        onCancel={() => setSaveTplModalOpen(false)}
        confirmLoading={saveTplLoading}
        okText={t('保存模板')}
        width={480}
        destroyOnClose
      >
        <div style={{ marginBottom: 14 }}>
          <Radio.Group value={saveTplMode} onChange={(e) => setSaveTplMode(e.target.value)}>
            <Radio.Button value="new">{t('保存为新模板')}</Radio.Button>
            {templates.length > 0 && <Radio.Button value="overwrite">{t('覆盖已有模板')}</Radio.Button>}
          </Radio.Group>
        </div>
        <Form form={saveTplForm} layout="vertical" size="middle">
          {saveTplMode === 'new' ? (
            <>
              <Form.Item label={t('模板名称')} name="name" rules={[{ required: true, message: t('请输入模板名称') }]}>
                <Input placeholder={t('如：通用展会跟进模板')} />
              </Form.Item>
              <Form.Item label={t('关联步骤（可选）')} name="step">
                <Select
                  allowClear
                  placeholder={t('留空则保存为通用模板')}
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
            </>
          ) : (
            <Form.Item label={t('选择要覆盖的模板')} name="target_template_id" rules={[{ required: true, message: t('请选择模板') }]}>
              <Select
                options={templates.map((tpl) => ({
                  label: tpl.step ? `[Step ${tpl.step}] ${tpl.name}` : tpl.name,
                  value: tpl.id,
                }))}
              />
            </Form.Item>
          )}
          {subject.trim() && (
            <Form.Item label={t('同时保存邮件主题（首行 Subject: ...）')} name="include_subject" valuePropName="checked">
              <Switch />
            </Form.Item>
          )}
        </Form>
      </Modal>

      {/* Insert Link Modal */}
      <Modal
        title={t('插入超链接')}
        open={linkModalOpen}
        onOk={handleInsertLink}
        onCancel={() => setLinkModalOpen(false)}
        width={420}
        destroyOnClose
      >
        <Alert
          type="info"
          showIcon
          message={t('外贸开发信建议正文外链不超过 2 个，且避免使用短链接域名。')}
          style={{ marginBottom: 12, fontSize: 12 }}
        />
        <Space direction="vertical" style={{ width: '100%' }}>
          <Input
            placeholder="https://yourcompany.com"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            addonBefore="URL"
          />
          <Input
            placeholder={t('显示文字（可选）')}
            value={linkText}
            onChange={(e) => setLinkText(e.target.value)}
            addonBefore={t('文字')}
          />
        </Space>
      </Modal>
    </div>
  );
}
