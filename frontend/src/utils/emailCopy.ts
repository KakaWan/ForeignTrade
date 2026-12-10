/** Shared recipient email copy formatting utility (single source of truth). */

export const DEFAULT_EMAIL_COPY_FORMAT = '"{company_name}-{full_name}-{position}" <{email}>';

export interface EmailCopyData {
  company_name?: string;
  full_name: string;
  position?: string;
  email: string;
}

/** Format an email address using the user's copy format template.
 *
 * Trims all field values first and cleans up dangling separators caused by
 * empty fields (without eating legitimate dashes inside names/companies).
 */
export function formatEmailCopy(template: string | undefined | null, data: EmailCopyData): string {
  const tpl = (template || '').trim() || DEFAULT_EMAIL_COPY_FORMAT;
  const company = (data.company_name || '').trim();
  const fullName = (data.full_name || '').trim();
  const position = (data.position || '').trim();
  const email = (data.email || '').trim();

  let result = tpl
    .replace(/\{company_name\}/g, company)
    .replace(/\{full_name\}/g, fullName)
    .replace(/\{position\}/g, position)
    .replace(/\{email\}/g, email);

  // Clean up dangling dashes/spaces caused by empty placeholders inside quotes
  result = result.replace(/-{2,}/g, '-');
  result = result.replace(/"\s*-+\s*/g, '"');
  result = result.replace(/\s*-+\s*"/g, '"');
  result = result.replace(/\s{2,}/g, ' ');
  result = result.replace(/""\s*/g, '');
  result = result.replace(/"<\s*/g, '<');
  return result.trim();
}
