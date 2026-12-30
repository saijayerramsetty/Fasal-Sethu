import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api.ts';
import { formatINR, getCropName, getLocalized } from '../shared/constants.ts';
import type { LangCode, WorkspacePayload } from '../shared/types.ts';
import { StatusLabel } from '../components/StatusText.tsx';
import { TrustScoreBadge } from '../components/TrustScoreBadge.tsx';

export function AdminDashboard({
  data,
  token,
  lang,
  onRefresh,
}: {
  data: WorkspacePayload;
  token: string;
  lang: LangCode;
  onRefresh: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  async function toggleFpoVerify(id: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/fpos/${id}/verify`, { method: 'PATCH' }, token);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function toggleUserVerify(id: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/users/${id}/verify`, { method: 'PATCH' }, token);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleResetDemo() {
    setBusy(true);
    try {
      await apiFetch('/api/admin/reset-demo', { method: 'POST' }, token);
      setConfirmReset(false);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#1B241E]">{t('admin.title')}</h1>
          <p className="text-sm text-[#536058] mt-1">{t('admin.subtitle')}</p>
        </div>
        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="rounded-lg border border-[#D4D0C5] bg-white px-4 py-2 text-sm font-medium text-[#1B241E] hover:bg-[#F7F6F2] cursor-pointer"
          >
            {t('admin.resetDemo')}
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleResetDemo}
              className="rounded-lg bg-[#991B1B] px-4 py-2 text-sm font-medium text-white cursor-pointer"
            >
              {t('common.confirm')}
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="rounded-lg border border-[#D4D0C5] px-3 py-2 text-sm cursor-pointer"
            >
              {t('common.cancel')}
            </button>
          </div>
        )}
      </div>

      {/* FPO Verification */}
      <section className="rounded-xl border border-[#E2DFD7] bg-white overflow-x-auto">
        <div className="border-b border-[#E2DFD7] px-5 py-3.5 font-semibold text-[#1B241E]">
          {t('admin.fposTable')}
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-[#F7F6F2] text-xs text-[#536058] border-b border-[#E2DFD7]">
            <tr>
              <th className="px-4 py-3">{t('roles.fpo')}</th>
              <th className="px-4 py-3">{t('common.location')}</th>
              <th className="px-4 py-3">{t('common.trustScore')}</th>
              <th className="px-4 py-3">{t('common.status')}</th>
              <th className="px-4 py-3 text-right">{t('common.actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2DFD7]">
            {data.fpos.map((f) => {
              const fpoName = getLocalized(f, 'name', lang);
              const trustRec = data.trustScores.find((r) => r.entityId === f.id && r.entityType === 'fpo');
              return (
                <tr key={f.id}>
                  <td className="px-4 py-3 font-medium">{fpoName}</td>
                  <td className="px-4 py-3 text-[#536058]">
                    {getLocalized(f, 'district', lang)}, {getLocalized(f, 'state', lang)}
                  </td>
                  <td className="px-4 py-3">
                    <TrustScoreBadge
                      score={f.trustScore}
                      completedContracts={f.completedContracts}
                      entityName={fpoName}
                      entityId={f.id}
                      entityType="fpo"
                      record={trustRec}
                      events={data.trustScoreEvents}
                      lang={lang}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <StatusLabel status={f.verified ? 'verified' : 'pending'} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => toggleFpoVerify(f.id)}
                      className="text-sm font-medium text-[#1B5E3A] underline cursor-pointer"
                    >
                      {f.verified ? t('admin.unverify') : t('admin.verify')}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Accounts */}
      {data.allUsers && (
        <section className="rounded-xl border border-[#E2DFD7] bg-white overflow-x-auto">
          <div className="border-b border-[#E2DFD7] px-5 py-3.5 font-semibold text-[#1B241E]">
            {t('admin.usersTable')}
          </div>
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F7F6F2] text-xs text-[#536058] border-b border-[#E2DFD7]">
              <tr>
                <th className="px-4 py-3">{t('auth.fullName')}</th>
                <th className="px-4 py-3">{t('auth.role')}</th>
                <th className="px-4 py-3">{t('auth.email')}</th>
                <th className="px-4 py-3">{t('common.trustScore')}</th>
                <th className="px-4 py-3">{t('common.status')}</th>
                <th className="px-4 py-3 text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2DFD7]">
              {data.allUsers.map((u) => {
                const uName = getLocalized(u, 'name', lang);
                const entityType =
                  u.role === 'fpo' ? 'fpo' : u.role === 'farmer' ? 'farmer' : u.role === 'buyer' ? 'buyer' : undefined;
                const entityId =
                  u.role === 'fpo' ? u.fpoId : u.role === 'farmer' ? u.farmerId : u.id;
                const trustRec =
                  entityType && entityId
                    ? data.trustScores.find((r) => r.entityId === entityId && r.entityType === entityType)
                    : undefined;
                return (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium">{uName}</td>
                    <td className="px-4 py-3">{t(`roles.${u.role}`)}</td>
                    <td className="px-4 py-3 text-[#536058] text-xs">{u.email}</td>
                    <td className="px-4 py-3">
                      {entityType && entityId ? (
                        <TrustScoreBadge
                          score={u.trustScore}
                          completedContracts={u.completedContracts}
                          entityName={uName}
                          entityId={entityId}
                          entityType={entityType}
                          record={trustRec}
                          events={data.trustScoreEvents}
                          lang={lang}
                        />
                      ) : (
                        <span className="text-xs text-[#536058]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusLabel status={u.verified ? 'verified' : 'pending'} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => toggleUserVerify(u.id)}
                        className="text-sm font-medium text-[#1B5E3A] underline cursor-pointer"
                      >
                        {u.verified ? t('admin.unverify') : t('admin.verify')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {/* All Contracts */}
      <section className="rounded-xl border border-[#E2DFD7] bg-white overflow-x-auto">
        <div className="border-b border-[#E2DFD7] px-5 py-3.5 font-semibold text-[#1B241E]">
          {t('admin.allContracts')} ({data.buyerContracts.length})
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-[#F7F6F2] text-xs text-[#536058] border-b border-[#E2DFD7]">
            <tr>
              <th className="px-4 py-3">{t('contractTemplate.codeLabel')}</th>
              <th className="px-4 py-3">{t('common.crop')}</th>
              <th className="px-4 py-3">{t('roles.fpo')}</th>
              <th className="px-4 py-3 text-right">{t('common.quantity')}</th>
              <th className="px-4 py-3 text-right">{t('common.totalValue')}</th>
              <th className="px-4 py-3">{t('common.status')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2DFD7]">
            {data.buyerContracts.map((bc) => {
              const fpo = data.fpos.find((f) => f.id === bc.fpoId);
              return (
                <tr key={bc.id}>
                  <td className="px-4 py-3 font-mono text-xs">{bc.contractCode}</td>
                  <td className="px-4 py-3">{getCropName(data.crops.find((c) => c.id === bc.cropId), lang)}</td>
                  <td className="px-4 py-3">{fpo ? getLocalized(fpo, 'name', lang) : '—'}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {bc.quantityTonnes} {t('common.tonnes')}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatINR(bc.quantityTonnes * bc.buyerPricePerTonne)}
                  </td>
                  <td className="px-4 py-3"><StatusLabel status={bc.status} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
