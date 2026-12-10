/** Development Letter, Outreach Queue & SMTP Email API methods. */

import api from './client';
import type {
  CompanyPlanSummary,
  DevLetter,
  DevLetterGenerate,
  EmailSendPayload,
  PreviewSegment,
  QueueStatus,
  SendQuotaStatus,
  SpamCheckResult,
} from '../types';

export const devLetterApi = {
  getDefaultPrompt: () =>
    api.get<{ prompt: string }>('/dev-letters/default-prompt').then((r) => r.data),

  getQuota: () =>
    api.get<SendQuotaStatus>('/dev-letters/quota').then((r) => r.data),

  getCompanyPlan: (companyId: number, excludeEmployeeId?: number) =>
    api.get<CompanyPlanSummary>(`/dev-letters/company-plan/${companyId}`, {
      params: { exclude_employee_id: excludeEmployeeId },
    }).then((r) => r.data),

  spamCheck: (data: {
    subject: string;
    content: string;
    body_html?: string;
    to_email?: string;
    company_id?: number;
    employee_id?: number;
    append_opt_out?: boolean;
  }) =>
    api.post<SpamCheckResult>('/dev-letters/spam-check', data).then((r) => r.data),

  send: (data: EmailSendPayload) =>
    api.post<DevLetter>('/dev-letters/send', data).then((r) => r.data),

  generate: (data: DevLetterGenerate & { template_content?: string; sender_profile_id?: number; custom_prompt?: string; step?: number }) =>
    api.post<string>('/dev-letters/generate', data).then((r) => r.data),

  preview: (data: { template_content: string; employee_id?: number; company_id?: number; sender_profile_id?: number }) =>
    api.post<{ segments: PreviewSegment[] }>('/dev-letters/preview', data).then((r) => r.data),

  generateAndSave: (data: DevLetterGenerate & { template_content?: string; sender_profile_id?: number; custom_prompt?: string }) =>
    api.post<DevLetter>('/dev-letters/generate-and-save', data).then((r) => r.data),

  list: (
    employeeId?: number,
    companyId?: number,
    isSent?: boolean,
    extra?: { queue_status?: string; priority?: number; due_only?: boolean; limit?: number },
  ) =>
    api.get<DevLetter[]>('/dev-letters/list', {
      params: {
        employee_id: employeeId,
        company_id: companyId,
        is_sent: isSent,
        queue_status: extra?.queue_status,
        priority: extra?.priority,
        due_only: extra?.due_only,
        limit: extra?.limit,
      },
    }).then((r) => r.data),

  create: (data: {
    employee_id?: number;
    company_id?: number;
    email_id?: number;
    subject?: string;
    recipient_email?: string;
    cc?: string;
    bcc?: string;
    content?: string;
    body_html?: string;
    step?: number;
    language?: string;
    template_name?: string;
    is_sent?: boolean;
    send_method?: string;
    queue_status?: QueueStatus;
    scheduled_for?: string | null;
    priority?: number;
    outreach_angle?: string;
    notes?: string;
  }) =>
    api.post<DevLetter>('/dev-letters/', data).then((r) => r.data),

  update: (id: number, data: Partial<DevLetter>) =>
    api.put<DevLetter>(`/dev-letters/${id}`, data).then((r) => r.data),

  delete: (id: number) =>
    api.delete(`/dev-letters/${id}`),

  batchUpdate: (data: { ids: number[]; queue_status?: QueueStatus; scheduled_for?: string; priority?: number }) =>
    api.post<{ success: boolean; updated: number }>('/dev-letters/batch-update', data).then((r) => r.data),

  batchDelete: (ids: number[]) =>
    api.post<{ success: boolean; deleted: number }>('/dev-letters/batch-delete', { ids }).then((r) => r.data),
};
