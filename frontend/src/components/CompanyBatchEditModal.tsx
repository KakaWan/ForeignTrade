/** Reusable Batch Edit Modal for Companies — clean switch-row cards for size, countries, priority, and favorite. */

import { useEffect, useState } from 'react';
import {
  Modal, Select, Segmented, Space, Switch, Tag, Typography, message,
} from 'antd';
import {
  EditOutlined, GlobalOutlined, StarFilled, StarOutlined, TeamOutlined, FlagOutlined,
} from '@ant-design/icons';
import { companyApi } from '../api/companies';
import { COMPANY_PRIORITY_OPTIONS, COMPANY_SIZE_OPTIONS } from '../types';
import { getErrorMessage } from '../utils/errors';
import { useI18n } from '../i18n';

const { Text } = Typography;

export interface CompanyBatchEditModalProps {
  open: boolean;
  selectedIds: number[];
  countries: string[];
  onClose: () => void;
  onSuccess: () => void;
}

export default function CompanyBatchEditModal({
  open,
  selectedIds,
  countries,
  onClose,
  onSuccess,
}: CompanyBatchEditModalProps) {
  const { t } = useI18n();
  const [saving, setSaving] = useState(false);

  const [sizeOn, setSizeOn] = useState(false);
  const [sizeVal, setSizeVal] = useState<string | undefined>(undefined);

  const [countryOn, setCountryOn] = useState(false);
  const [countryVals, setCountryVals] = useState<string[]>([]);

  const [priorityOn, setPriorityOn] = useState(false);
  const [priorityVal, setPriorityVal] = useState<number>(3);

  const [favOn, setFavOn] = useState(false);
  const [favVal, setFavVal] = useState<boolean>(true);

  useEffect(() => {
    if (!open) return;
    setSizeOn(false);
    setSizeVal(undefined);
    setCountryOn(false);
    setCountryVals([]);
    setPriorityOn(false);
    setPriorityVal(3);
    setFavOn(false);
    setFavVal(true);
  }, [open]);

  const activeCount = [sizeOn, countryOn, priorityOn, favOn].filter(Boolean).length;

  const handleSubmit = async () => {
    if (activeCount === 0) {
      message.warning(t('请至少开启一个要修改的字段'));
      return;
    }
    const payload: {
      ids: number[];
      company_size?: string | null;
      countries?: string | null;
      priority?: number;
      is_favorite?: boolean;
    } = { ids: selectedIds };

    if (sizeOn) payload.company_size = sizeVal ?? null;
    if (countryOn) payload.countries = countryVals.join(', ');
    if (priorityOn) payload.priority = priorityVal;
    if (favOn) payload.is_favorite = favVal;

    setSaving(true);
    try {
      const res = await companyApi.batchUpdate(payload);
      message.success(t('已批量更新 {count} 家企业', { count: res.updated }));
      onSuccess();
      onClose();
    } catch (err) {
      message.error(getErrorMessage(err, t('批量更新失败')));
    } finally {
      setSaving(false);
    }
  };

  const rowStyle = (active: boolean): React.CSSProperties => ({
    padding: '12px 14px',
    borderRadius: 10,
    border: active ? '1px solid #818cf8' : '1px solid #e2e8f0',
    background: active ? '#f5f3ff' : '#fafafa',
    transition: 'all 0.18s ease',
  });

  return (
    <Modal
      title={
        <Space size={8}>
          <EditOutlined style={{ color: '#4f46e5' }} />
          <span>{t('批量编辑企业')}</span>
          <Tag color="geekblue" style={{ margin: 0, fontWeight: 500 }}>
            {t('已选 {count} 家', { count: selectedIds.length })}
          </Tag>
        </Space>
      }
      open={open}
      onOk={handleSubmit}
      onCancel={onClose}
      confirmLoading={saving}
      okText={activeCount > 0 ? t('应用修改 ({count} 项)', { count: activeCount }) : t('应用修改')}
      okButtonProps={{ disabled: activeCount === 0 }}
      width={560}
      destroyOnClose
    >
      <div
        style={{
          marginBottom: 14,
          padding: '8px 12px',
          borderRadius: 8,
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          fontSize: 12,
          color: '#64748b',
        }}
      >
        {t('开启或直接点选下方字段即可同时批量更新；未开启的字段保持原值不变。')}
      </div>

      <Space direction="vertical" size={10} style={{ width: '100%' }}>
        {/* 1. 企业规模 */}
        <div style={rowStyle(sizeOn)}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <Space size={8}>
              <Switch size="small" checked={sizeOn} onChange={setSizeOn} />
              <TeamOutlined style={{ color: sizeOn ? '#4f46e5' : '#94a3b8' }} />
              <Text strong style={{ color: sizeOn ? '#1e293b' : '#64748b' }}>{t('企业规模')}</Text>
            </Space>
            <Text type="secondary" style={{ fontSize: 11 }}>
              {sizeOn ? (sizeVal || t('将清空规模')) : t('保持原值')}
            </Text>
          </div>
          <Select
            allowClear
            placeholder={t('选择企业规模（留空则清空）')}
            value={sizeVal}
            onChange={(val) => {
              setSizeVal(val);
              setSizeOn(true);
            }}
            style={{ width: '100%', opacity: sizeOn ? 1 : 0.72 }}
            options={COMPANY_SIZE_OPTIONS.map((s) => ({ value: s, label: s }))}
          />
        </div>

        {/* 2. 国家 */}
        <div style={rowStyle(countryOn)}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <Space size={8}>
              <Switch size="small" checked={countryOn} onChange={setCountryOn} />
              <GlobalOutlined style={{ color: countryOn ? '#4f46e5' : '#94a3b8' }} />
              <Text strong style={{ color: countryOn ? '#1e293b' : '#64748b' }}>{t('国家 / 地区')}</Text>
            </Space>
            <Text type="secondary" style={{ fontSize: 11 }}>
              {countryOn ? (countryVals.length ? t('第一项将设为主国家') : t('将清空国家')) : t('保持原值')}
            </Text>
          </div>
          <Select
            mode="tags"
            placeholder={t('搜索或输入国家，回车添加（可多选）')}
            value={countryVals}
            onChange={(vals) => {
              setCountryVals(vals);
              setCountryOn(true);
            }}
            options={countries.map((c) => ({ value: c, label: c }))}
            tokenSeparators={[',', '、', '/', ';']}
            filterOption={(input, option) => (option?.value ?? '').toLowerCase().includes(input.toLowerCase())}
            style={{ width: '100%', opacity: countryOn ? 1 : 0.72 }}
          />
        </div>

        {/* 3. 重要程度 */}
        <div style={rowStyle(priorityOn)}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <Space size={8}>
              <Switch size="small" checked={priorityOn} onChange={setPriorityOn} />
              <FlagOutlined style={{ color: priorityOn ? '#4f46e5' : '#94a3b8' }} />
              <Text strong style={{ color: priorityOn ? '#1e293b' : '#64748b' }}>{t('重要程度 / 业务契合度')}</Text>
            </Space>
            <Text type="secondary" style={{ fontSize: 11 }}>
              {priorityOn ? t('将统一设为所选等级') : t('保持原值')}
            </Text>
          </div>
          <Space wrap size={6} style={{ opacity: priorityOn ? 1 : 0.72 }}>
            {COMPANY_PRIORITY_OPTIONS.map((opt) => {
              const selected = priorityOn && priorityVal === opt.value;
              return (
                <Tag
                  key={opt.value}
                  color={selected ? (opt.value > 0 ? opt.color : 'processing') : (opt.value > 0 ? opt.color : undefined)}
                  onClick={() => {
                    setPriorityVal(opt.value);
                    setPriorityOn(true);
                  }}
                  style={{
                    cursor: 'pointer',
                    margin: 0,
                    padding: '3px 10px',
                    fontSize: 12,
                    borderRadius: 6,
                    fontWeight: selected ? 600 : 400,
                    outline: selected ? '2px solid #4f46e5' : 'none',
                    outlineOffset: 1,
                  }}
                >
                  {t(opt.label)}
                </Tag>
              );
            })}
          </Space>
        </div>

        {/* 4. 收藏状态 */}
        <div style={rowStyle(favOn)}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Space size={8}>
              <Switch size="small" checked={favOn} onChange={setFavOn} />
              {favVal && favOn
                ? <StarFilled style={{ color: '#f59e0b' }} />
                : <StarOutlined style={{ color: '#94a3b8' }} />}
              <Text strong style={{ color: favOn ? '#1e293b' : '#64748b' }}>{t('收藏状态')}</Text>
            </Space>
            <Segmented
              size="small"
              value={favVal ? 'fav' : 'unfav'}
              style={{ opacity: favOn ? 1 : 0.72 }}
              onChange={(v) => {
                setFavVal(v === 'fav');
                setFavOn(true);
              }}
              options={[
                { label: t('设为收藏'), value: 'fav' },
                { label: t('取消收藏'), value: 'unfav' },
              ]}
            />
          </div>
        </div>
      </Space>
    </Modal>
  );
}
