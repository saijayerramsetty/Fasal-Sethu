import React, { useState } from 'react';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../lib/api.ts';
import { getLocalized } from '../shared/constants.ts';
import type { LangCode, PublicUser, UserRole } from '../shared/types.ts';
import { LanguageToggle } from '../components/LanguageToggle.tsx';
import { TrustScoreBadge } from '../components/TrustScoreBadge.tsx';
import { ImageWithFallback } from '../components/StatusText.tsx';
import type { PublicDemoAccount, PublicSummary } from './LandingPage.tsx';

function getInitials(name: string): string {
  return (name || 'F')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export function AuthPage({
  summary,
  lang,
  onLanguageChange,
  onBack,
  onAuthenticated,
}: {
  summary: PublicSummary | null;
  lang: LangCode;
  onLanguageChange: (lang: LangCode) => void;
  onBack: () => void;
  onAuthenticated: (token: string, user: PublicUser) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<'login' | 'otp' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('9912000101');
  const [otp, setOtp] = useState('');

  const [fullName, setFullName] = useState('');
  const [nameHi, setNameHi] = useState('');
  const [nameTe, setNameTe] = useState('');
  const [translitBusy, setTranslitBusy] = useState(false);
  const [role, setRole] = useState<Exclude<UserRole, 'admin'>>('farmer');
  const [orgName, setOrgName] = useState('');
  const [district, setDistrict] = useState('Nalgonda');
  const [stateName, setStateName] = useState('Telangana');
  const [fpoId, setFpoId] = useState(summary?.fpos[0]?.id || 'fpo-nalgonda');
  const [landAcres, setLandAcres] = useState('4');

  async function handleDemo(userId: string) {
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/demo', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleAutoTransliterate() {
    if (!fullName.trim()) return;
    setTranslitBusy(true);
    try {
      const res = await apiFetch<{ hi: string; te: string }>('/api/transliterate', {
        method: 'POST',
        body: JSON.stringify({ text: fullName.trim() }),
      });
      setNameHi(res.hi);
      setNameTe(res.te);
    } catch {
      // non-blocking
    } finally {
      setTranslitBusy(false);
    }
  }

  async function handleEmailLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleSendOtp() {
    setError('');
    setBusy(true);
    try {
      await apiFetch('/api/auth/otp/request', {
        method: 'POST',
        body: JSON.stringify({ phone }),
      });
      setOtpSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ phone, otp }),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          nameHi: nameHi.trim() || undefined,
          nameTe: nameTe.trim() || undefined,
          email,
          phone,
          password,
          role,
          preferredLanguage: lang,
          organizationName: orgName || undefined,
          district,
          state: stateName,
          fpoId: role === 'farmer' ? fpoId : undefined,
          landAcres: role === 'farmer' ? Number(landAcres) || 3 : undefined,
        }),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  const allDemo = summary?.demoAccounts || [];
  const rawDemoGroups: Array<{ key: UserRole; label: string; items: PublicDemoAccount[] }> = [
    { key: 'buyer', label: t('auth.demoBuyers'), items: allDemo.filter((a) => a.role === 'buyer') },
    { key: 'fpo', label: t('auth.demoFpos'), items: allDemo.filter((a) => a.role === 'fpo') },
    { key: 'farmer', label: t('auth.demoFarmers'), items: allDemo.filter((a) => a.role === 'farmer') },
    { key: 'admin', label: t('auth.demoAdmins'), items: allDemo.filter((a) => a.role === 'admin') },
  ];
  const demoGroups = rawDemoGroups.filter((g) => g.items.length > 0);

  return (
    <div className="min-h-screen bg-[#F7F6F2] flex flex-col">
      <header className="border-b border-[#E2DFD7] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 h-16">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#1B5E3A] hover:text-[#14482C] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{t('auth.backHome')}</span>
          </button>
          <LanguageToggle currentLang={lang} onChange={onLanguageChange} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-8 sm:py-10 space-y-10">
        {/* Login/Register Card */}
        <div className="mx-auto max-w-2xl rounded-xl border border-[#E2DFD7] bg-white p-6 sm:p-8 space-y-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#1B241E]">{t('auth.title')}</h1>
            <p className="mt-1 text-sm text-[#536058]">{t('auth.subtitle')}</p>
          </div>

          <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#EFEDE7] p-1">
            {(['login', 'otp', 'register'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setTab(k);
                  setError('');
                }}
                className={`rounded-md py-2 px-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer min-h-[40px] ${
                  tab === k ? 'bg-white text-[#1B241E] shadow-xs' : 'text-[#536058] hover:text-[#1B241E]'
                }`}
              >
                {t(k === 'login' ? 'auth.tabLogin' : k === 'otp' ? 'auth.tabOtp' : 'auth.tabRegister')}
              </button>
            ))}
          </div>

          {error && (
            <div className="rounded-lg border border-[#DC2626]/30 bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
              {error}
            </div>
          )}

          {tab === 'login' && (
            <form onSubmit={handleEmailLogin} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">{t('auth.email')}</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-[#D4D0C5] px-3.5 py-2.5 text-base min-h-[46px]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">{t('auth.password')}</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#D4D0C5] px-3.5 py-2.5 text-base min-h-[46px]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-[#1B5E3A] py-3 text-base font-medium text-white hover:bg-[#14482C] disabled:opacity-60 min-h-[48px] cursor-pointer"
              >
                {busy ? t('auth.loading') : t('nav.signIn')}
              </button>
            </form>
          )}

          {tab === 'otp' && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">{t('auth.phone')}</label>
                <div className="flex gap-2">
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="flex-1 rounded-lg border border-[#D4D0C5] px-3.5 py-2.5 text-base font-mono min-h-[46px]"
                  />
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={busy}
                    className="rounded-lg border border-[#1B5E3A] px-4 py-2.5 text-sm font-medium text-[#1B5E3A] hover:bg-[#E8F1EC] whitespace-nowrap cursor-pointer"
                  >
                    {t('auth.sendOtp')}
                  </button>
                </div>
              </div>
              {otpSent && (
                <>
                  <div className="rounded-lg bg-[#E8F1EC] px-3.5 py-2 text-xs text-[#14482C]">
                    {t('auth.otpHint')}
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">{t('auth.otp')}</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={otp}
                      onChange={(e) => setOtp(e.target.value)}
                      placeholder="123456"
                      className="w-full rounded-lg border border-[#D4D0C5] px-3.5 py-2.5 text-base font-mono tracking-widest min-h-[46px]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-lg bg-[#1B5E3A] py-3 text-base font-medium text-white hover:bg-[#14482C] min-h-[48px] cursor-pointer"
                  >
                    {busy ? t('auth.loading') : t('auth.verifyOtp')}
                  </button>
                </>
              )}
            </form>
          )}

          {tab === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1.5">{t('auth.role')}</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['buyer', 'fpo', 'farmer'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRole(r)}
                      className={`rounded-lg border py-2.5 text-sm font-medium min-h-[44px] cursor-pointer ${
                        role === r
                          ? 'border-[#1B5E3A] bg-[#E8F1EC] text-[#1B5E3A]'
                          : 'border-[#D4D0C5] bg-white text-[#536058]'
                      }`}
                    >
                      {t(`roles.${r}`)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1">{t('auth.fullName')}</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    onBlur={() => {
                      if (fullName.trim() && !nameHi && !nameTe) void handleAutoTransliterate();
                    }}
                    className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">{t('auth.phone')}</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2.5 text-sm font-mono min-h-[44px]"
                  />
                </div>
              </div>

              {/* Editable Auto-Transliterated Hindi & Telugu Script Names */}
              <div className="rounded-lg border border-[#E2DFD7] bg-[#F7F6F2] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1B241E]">{t('translit.previewTitle')}</span>
                  <button
                    type="button"
                    disabled={translitBusy || !fullName.trim()}
                    onClick={handleAutoTransliterate}
                    className="inline-flex items-center gap-1 rounded-md border border-[#1B5E3A]/30 bg-white px-2.5 py-1 text-xs font-medium text-[#1B5E3A] hover:bg-[#E8F1EC] disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    {translitBusy ? t('translit.transliterating') : t('translit.autoBtn')}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-[#536058] mb-0.5">{t('translit.hiLabel')}</label>
                    <input
                      type="text"
                      value={nameHi}
                      onChange={(e) => setNameHi(e.target.value)}
                      className="w-full rounded-md border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#536058] mb-0.5">{t('translit.teLabel')}</label>
                    <input
                      type="text"
                      value={nameTe}
                      onChange={(e) => setNameTe(e.target.value)}
                      className="w-full rounded-md border border-[#D4D0C5] bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-[#536058]">{t('translit.hint')}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1">{t('auth.email')}</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">{t('auth.password')}</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
              </div>

              {role !== 'farmer' ? (
                <div>
                  <label className="block text-sm font-medium mb-1">{t('auth.organization')}</label>
                  <input
                    type="text"
                    required
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium mb-1">{t('auth.selectFpo')}</label>
                    <select
                      value={fpoId}
                      onChange={(e) => setFpoId(e.target.value)}
                      className="w-full rounded-lg border border-[#D4D0C5] bg-white px-3 py-2.5 text-sm min-h-[44px]"
                    >
                      {(summary?.fpos || []).map((f) => (
                        <option key={f.id} value={f.id}>
                          {getLocalized(f, 'name', lang)} ({getLocalized(f, 'district', lang)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">{t('auth.landAcres')}</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      required
                      value={landAcres}
                      onChange={(e) => setLandAcres(e.target.value)}
                      className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1">{t('auth.district')}</label>
                  <input
                    type="text"
                    required
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">{t('auth.state')}</label>
                  <input
                    type="text"
                    required
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className="w-full rounded-lg border border-[#D4D0C5] px-3 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-[#1B5E3A] py-3 text-base font-medium text-white hover:bg-[#14482C] min-h-[48px] cursor-pointer"
              >
                {busy ? t('auth.loading') : t('auth.createAccount')}
              </button>
            </form>
          )}
        </div>

        {/* Dynamic Grouped One-Click Demo Profiles */}
        <section className="space-y-6">
          <div className="border-b border-[#E2DFD7] pb-3">
            <h2 className="text-xl sm:text-2xl font-bold text-[#1B241E]">
              {t('auth.quickDemoTitle')}
            </h2>
          </div>

          {demoGroups.map((group) => (
            <div key={group.key} className="space-y-3">
              <h3 className="text-sm font-bold uppercase tracking-wide text-[#536058]">
                {group.label} ({group.items.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {group.items.map((acc) => {
                  const displayName = getLocalized(acc, 'name', lang);
                  const displayOrg = getLocalized(acc, 'org', lang);
                  const displayVillage = getLocalized(acc, 'village', lang);
                  const displayDistrict = getLocalized(acc, 'district', lang);
                  const locText =
                    displayVillage && displayVillage !== displayDistrict
                      ? `${displayVillage}, ${displayDistrict}`
                      : displayDistrict;

                  return (
                    <button
                      key={acc.id}
                      type="button"
                      disabled={busy}
                      onClick={() => handleDemo(acc.id)}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-white p-4 text-left hover:border-[#1B5E3A] hover:shadow-sm transition cursor-pointer disabled:opacity-60"
                    >
                      <div className="flex items-start gap-3">
                        {acc.avatarUrl ? (
                          <ImageWithFallback
                            src={acc.avatarUrl}
                            alt={displayName}
                            className="h-11 w-11 rounded-full object-cover border border-[#E2DFD7] shrink-0"
                          />
                        ) : (
                          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#E8F1EC] text-sm font-bold text-[#1B5E3A] border border-[#1B5E3A]/20 shrink-0">
                            {getInitials(acc.nameEn)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-sm text-[#1B241E] truncate">
                            {displayName}
                          </p>
                          <p className="text-xs text-[#536058] truncate">{locText}</p>
                          {displayOrg && displayOrg !== '—' && (
                            <p className="mt-0.5 text-[11px] text-[#3F4A43] truncate">
                              {acc.role === 'farmer' ? `${t('auth.demoMemberOf')} ` : ''}
                              {displayOrg}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F0EDE6]">
                        {acc.role !== 'admin' ? (
                          <TrustScoreBadge
                            score={acc.trustScore}
                            completedContracts={acc.completedContracts}
                            lang={lang}
                            interactive={false}
                          />
                        ) : (
                          <span className="text-[11px] font-medium text-[#536058]">
                            {t(`roles.${acc.role}`)}
                          </span>
                        )}
                        <span className="text-xs font-semibold text-[#1B5E3A]">
                          {t('landing.enterAs')} →
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
