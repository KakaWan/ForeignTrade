/** Email deduction pattern API methods (routed through unified Axios client). */

import api from './client';
import type { AiPatternItem, EmailPattern } from '../types';

export const emailPatternApi = {
  list: () =>
    api.get<EmailPattern[]>('/email-patterns').then((r) => (Array.isArray(r.data) ? r.data : [])),

  create: (data: {
    name: string;
    pattern: string;
    description?: string;
    template_group: string;
    is_enabled?: boolean;
  }) =>
    api.post<EmailPattern>('/email-patterns', data).then((r) => r.data),

  update: (id: number, data: Partial<Pick<EmailPattern, 'name' | 'pattern' | 'description' | 'is_enabled'>>) =>
    api.put<EmailPattern>(`/email-patterns/${id}`, data).then((r) => r.data),

  delete: (id: number) =>
    api.delete(`/email-patterns/${id}`),

  resetGroup: (group: string) =>
    api.post<{ message: string; count: number }>(`/email-patterns/reset/${group}`).then((r) => r.data),

  aiGenerate: (params: {
    country?: string;
    industry?: string;
    template_group: string;
    prompt?: string;
  }) =>
    api.post<AiPatternItem[]>('/email-patterns/ai-generate', params).then((r) => r.data),
};
