/** Frontend wildcard substitution & preview engine (mirrors backend ai_service.py).
 *
 * Powers:
 *  - Instant 0ms template wildcard preview (never blank or network-dependent)
 *  - Wildcard insertion, in-place replacement, live preview, and pre-send resolution in EmailComposer
 */

import type { Company, Employee, PreviewSegment, SenderProfile } from '../types';

export interface WildcardGroup {
  category: string;
  items: { key: string; label: string }[];
}

export const WILDCARD_GROUPS: WildcardGroup[] = [
  {
    category: '客户联系人',
    items: [
      { key: 'FirstName', label: '名 ({FirstName})' },
      { key: 'LastName', label: '姓 ({LastName})' },
      { key: 'FullName', label: '全名 ({FullName})' },
      { key: 'Position', label: '职位 ({Position})' },
      { key: 'Department', label: '部门 ({Department})' },
      { key: 'Phone', label: '电话 ({Phone})' },
      { key: 'PersonalEmail', label: '个人邮箱 ({PersonalEmail})' },
      { key: 'WhatsApp', label: 'WhatsApp ({WhatsApp})' },
      { key: 'LinkedIn', label: 'LinkedIn ({LinkedIn})' },
    ],
  },
  {
    category: '客户企业',
    items: [
      { key: 'CompanyName', label: '企业名称 ({CompanyName})' },
      { key: 'CompanyProducts', label: '客户主营产品 ({CompanyProducts})' },
      { key: 'CompanyIndustry', label: '行业 ({CompanyIndustry})' },
      { key: 'CompanyCountry', label: '国家 ({CompanyCountry})' },
      { key: 'CompanyRegion', label: '地区 ({CompanyRegion})' },
      { key: 'CompanyWebsite', label: '网站 ({CompanyWebsite})' },
      { key: 'CompanyDomain', label: '域名 ({CompanyDomain})' },
      { key: 'CompanyOpenEmail', label: '公开邮箱 ({CompanyOpenEmail})' },
      { key: 'CompanyPhone', label: '企业电话 ({CompanyPhone})' },
    ],
  },
  {
    category: '我的企业',
    items: [
      { key: 'MyCompanyName', label: '我方企业 ({MyCompanyName})' },
      { key: 'MyProducts', label: '我方产品 ({MyProducts})' },
      { key: 'MyContactPerson', label: '我方联系人 ({MyContactPerson})' },
      { key: 'MyEmail', label: '我方邮箱 ({MyEmail})' },
      { key: 'MyPhone', label: '我方电话 ({MyPhone})' },
      { key: 'MyWebsite', label: '我方网站 ({MyWebsite})' },
      { key: 'MyCountry', label: '我方国家 ({MyCountry})' },
      { key: 'MyIndustry', label: '我方行业 ({MyIndustry})' },
      { key: 'MyIntroduction', label: '企业简介 ({MyIntroduction})' },
      { key: 'MyAddress', label: '我方地址 ({MyAddress})' },
    ],
  },
];

/** Build wildcard key → value map from selected employee, company, and sender profile. */
export function buildWildcardMap(
  employee?: Employee | null,
  company?: Company | null,
  sender?: SenderProfile | null,
): Record<string, string> {
  const map: Record<string, string> = {};

  if (employee) {
    const parts = (employee.full_name || '').trim().split(/\s+/).filter(Boolean);
    map.FirstName = employee.first_name || parts[0] || '';
    map.LastName = employee.last_name || (parts.length > 1 ? parts[parts.length - 1] : parts[0] || '');
    map.FullName = employee.full_name || '';
    map.Position = employee.position || '';
    map.Department = employee.department || '';
    map.Phone = employee.phone || '';
    map.PersonalEmail = employee.personal_email || '';
    map.WhatsApp = employee.whatsapp || '';
    map.LinkedIn = employee.linkedin || '';
  }

  if (company) {
    const productsStr = (company.products || [])
      .map((p) => (p.name_en ? `${p.name} (${p.name_en})` : p.name))
      .join(', ');
    map.CompanyName = company.name || '';
    map.CompanyWebsite = company.website || '';
    map.CompanyIndustry = company.industry || '';
    map.CompanyCountry = company.countries || company.country || '';
    map.CompanyRegion = company.region || '';
    map.CompanyOpenEmail = company.open_email || '';
    map.CompanyPhone = company.phone || '';
    map.CompanyDomain = company.domain || '';
    map.CompanyProducts = productsStr;
  }

  if (sender) {
    map.MyCompanyName = sender.company_name || '';
    map.MyProducts = sender.products || '';
    map.MyWebsite = sender.website || '';
    map.MyCountry = sender.country || '';
    map.MyIndustry = sender.industry || '';
    map.MyIntroduction = sender.introduction || '';
    map.MyContactPerson = sender.contact_person || '';
    map.MyPhone = sender.phone || '';
    map.MyEmail = sender.email || '';
    map.MyAddress = sender.address || '';
  }

  return map;
}

/** Replace {FieldName} wildcards in plain text or HTML. Preserves {AI:...} and unpopulated fields. */
export function replaceWildcards(text: string, dataMap: Record<string, string>): string {
  if (!text) return '';
  return text.replace(/\{(\w+)\}/g, (match, key: string) => {
    const val = dataMap[key];
    return val ? val : match;
  });
}

/** Count how many replaceable {FieldName} wildcards exist in text. */
export function countWildcards(text: string): { total: number; replaceable: number; unresolved: string[] } {
  if (!text) return { total: 0, replaceable: 0, unresolved: [] };
  const matches = text.match(/\{(\w+)\}/g) || [];
  return { total: matches.length, replaceable: 0, unresolved: matches };
}

/** Render segmented preview for colored display (blue = replaced data, purple = AI section). */
export function renderPreviewSegments(
  templateText: string,
  dataMap: Record<string, string>,
): PreviewSegment[] {
  if (!templateText) return [];
  const segments: PreviewSegment[] = [];
  const tokenRe = /\{AI:([\s\S]*?)\}|\{(\w+)\}/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(templateText)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', content: templateText.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      // {AI:instruction} — also substitute any data wildcards inside the instruction
      segments.push({
        type: 'ai',
        content: replaceWildcards(match[1], dataMap),
      });
    } else if (match[2] !== undefined) {
      const key = match[2];
      const val = dataMap[key];
      if (val) {
        segments.push({ type: 'data', content: val, field: key });
      } else {
        // Keep visible placeholder when data is not yet selected/available
        segments.push({ type: 'data', content: `{${key}}`, field: key });
      }
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < templateText.length) {
    segments.push({ type: 'text', content: templateText.slice(lastIndex) });
  }

  return segments;
}
