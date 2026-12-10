/** Shared helpers for employee email selection, company domain extraction, and clipboard copy. */

import { message } from 'antd';
import type { Company, Employee } from '../types';

/** Pick the highest-priority email address for an employee:
 *  is_primary > valid > likely_valid > first deduced/manual > personal_email.
 */
export function pickBestEmail(emp: Pick<Employee, 'emails' | 'personal_email'>): string {
  const emails = emp.emails || [];
  if (emails.length > 0) {
    const sorted = [...emails].sort((a, b) => {
      if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
      const rank = (s: string) => (s === 'valid' ? 0 : s === 'likely_valid' ? 1 : 2);
      return rank(a.verification_status) - rank(b.verification_status);
    });
    if (sorted[0]?.email) return sorted[0].email;
  }
  return (emp.personal_email || '').trim();
}

/** Extract bare domain from a Company record (domain field or website URL). */
export function extractCompanyDomain(company: Pick<Company, 'domain' | 'website'>): string {
  if (company.domain) return company.domain.trim();
  if (!company.website) return '';
  try {
    const url = company.website.startsWith('http') ? company.website : `https://${company.website}`;
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

/** Copy text to clipboard with a consistent toast notification. */
export function copyToClipboard(text: string, successText = '已复制'): void {
  navigator.clipboard.writeText(text).then(() => message.success(successText));
}
