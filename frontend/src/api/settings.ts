/** Settings API methods. */

import api from './client';
import type { AppSettings, SmtpDnsCheckResult } from '../types';

export const settingsApi = {
  get: () =>
    api.get<AppSettings>('/settings/').then((r) => r.data),

  update: (data: Record<string, unknown>) =>
    api.put<AppSettings>('/settings/', data).then((r) => r.data),

  testAi: () =>
    api.post<{ success: boolean; response?: string; error?: string }>('/settings/test-ai').then((r) => r.data),

  testSmtp: (sendTestEmail = false) =>
    api.post<{ success: boolean; message?: string; error?: string }>('/settings/test-smtp', {
      send_test_email: sendTestEmail,
    }).then((r) => r.data),

  smtpDnsCheck: () =>
    api.get<SmtpDnsCheckResult>('/settings/smtp-dns-check').then((r) => r.data),
};
