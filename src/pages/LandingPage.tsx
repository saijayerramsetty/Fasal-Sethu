import React from 'react';
import { ArrowRight, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatINR, getLocalized } from '../shared/constants.ts';
import type { LangCode, PublicUser } from '../shared/types.ts';
import { LanguageToggle } from '../components/LanguageToggle.tsx';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { ImageWithFallback } from '../components/StatusText.tsx';
import { TrustScoreBadge } from '../components/TrustScoreBadge.tsx';

export interface PublicDemoAccount {
  id: string;
  role: 'buyer' | 'fpo' | 'farmer' | 'admin';
  nameEn: string;
  nameHi: string;
  nameTe: string;
  orgEn: string;
  orgHi: string;
  orgTe: string;
  villageEn: string;
  villageHi: string;
  villageTe: string;
  districtEn: string;
  districtHi: string;
  districtTe: string;
  stateEn: string;
  stateHi: string;
  stateTe: string;
  avatarUrl?: string;
  trustScore: number;
  completedContracts: number;
}

export interface PublicSummary {
  fpoCount: number;
  farmerCount: number;
  cropCount: number;
  committedTonnes: number;
  paidToFarmersINR: number;
  demoAccounts: PublicDemoAccount[];
  fpos: Array<{
    id: string;
    nameEn: string;
    nameHi: string;
    nameTe: string;
    districtEn: string;
    districtHi: string;
    districtTe: string;
    stateEn: string;
    stateHi: string;
    stateTe: string;
  }>;
}

const HERO_IMG = '/src/assets/images/hero_rice_harvest_1797655895008.jpg';
const WAREHOUSE_IMG = '/src/assets/images/fpo_grain_inspection_1797655896312.jpg';
const HARVEST_IMG = '/src/assets/images/crop_harvest_tomato_1797655896510.jpg';
const DISPATCH_IMG = '/src/assets/images/weighbridge_dispatch_1797655897556.jpg';

export function LandingPage({
  summary,
  lang,
  onLanguageChange,
  onOpenAuth,
  onDemoLogin,
  offlineResumeProfile,
  onResumeOffline,
}: {
  summary: PublicSummary | null;
  lang: LangCode;
  onLanguageChange: (lang: LangCode) => void;
  onOpenAuth: () => void;
  onDemoLogin: (userId: string) => void;
  offlineResumeProfile?: PublicUser | null;
  onResumeOffline?: () => void;
}) {
  const { t } = useTranslation();

  const steps = [
    { num: '01.', title: t('landing.step1Title'), body: t('landing.step1Body') },
    { num: '02.', title: t('landing.step2Title'), body: t('landing.step2Body') },
    { num: '03.', title: t('landing.step3Title'), body: t('landing.step3Body') },
    { num: '04.', title: t('landing.step4Title'), body: t('landing.step4Body') },
    { num: '05.', title: t('landing.step5Title'), body: t('landing.step5Body') },
  ];

  const buyers = (summary?.demoAccounts || []).filter((a) => a.role === 'buyer');
  const fpos = (summary?.demoAccounts || []).filter((a) => a.role === 'fpo');
  const farmers = (summary?.demoAccounts || []).filter((a) => a.role === 'farmer');
  const adminAccount = (summary?.demoAccounts || []).find((a) => a.role === 'admin');

  const featuredByRole: Record<'buyer' | 'fpo' | 'farmer', PublicDemoAccount | undefined> = {
    buyer: buyers[0],
    fpo: fpos[0],
    farmer: farmers[0],
  };

  return (
    <div className="min-h-screen bg-[#F7F6F2] text-[#1B241E]">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#E2DFD7] bg-[#F7F6F2]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 h-16">
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-[#1B5E3A] whitespace-nowrap shrink-0"
          >
            {t('app.name')}
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#536058]">
            <a href="#problem" className="hover:text-[#1B241E] transition-colors whitespace-nowrap shrink-0">
              {t('nav.trust')}
            </a>
            <a href="#how" className="hover:text-[#1B241E] transition-colors whitespace-nowrap shrink-0">
              {t('nav.howItWorks')}
            </a>
            <a href="#demo" className="hover:text-[#1B241E] transition-colors whitespace-nowrap shrink-0">
              {t('nav.roles')}
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <LanguageToggle currentLang={lang} onChange={onLanguageChange} />
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-[#1B5E3A] px-4 py-2 text-sm font-medium text-white hover:bg-[#14482C] transition-colors whitespace-nowrap shrink-0 min-h-[38px] cursor-pointer"
            >
              {t('nav.signIn')}
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-10 pb-12 lg:pt-14 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="text-sm font-medium text-[#1B5E3A]">
                {t('app.name')} · {t('app.demoBadge')}
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-bold tracking-tight leading-[1.08] text-[#1B241E]">
                {t('landing.heroTitle')}
              </h1>
              <p className="max-w-xl text-base sm:text-lg text-[#455049] leading-relaxed">
                {t('landing.heroSubtitle')}
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                {offlineResumeProfile && onResumeOffline && (
                  <button
                    type="button"
                    onClick={onResumeOffline}
                    className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-5 py-3.5 text-sm sm:text-base font-semibold text-white hover:bg-amber-700 transition-colors min-h-[48px] cursor-pointer"
                  >
                    <WifiOff className="h-4 w-4 shrink-0" />
                    <span>
                      {t('offline.continueOfflineAs', {
                        name: getLocalized(offlineResumeProfile, 'name', lang),
                      })}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1B5E3A] px-6 py-3.5 text-base font-medium text-white hover:bg-[#14482C] transition-colors min-h-[48px] cursor-pointer"
                >
                  <span>{t('landing.primaryCta')}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <a
                  href="#demo"
                  className="px-4 py-3 text-base font-medium text-[#1B5E3A] underline underline-offset-4 hover:text-[#14482C]"
                >
                  {t('landing.secondaryCta')}
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] sm:min-h-[380px] overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#E8F1EC]">
                <ImageWithFallback
                  src={HERO_IMG}
                  alt={t('landing.heroTitle')}
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* 4-column proof strip */}
          <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-6 border-y border-[#E2DFD7] py-6">
            <div>
              <div className="font-mono text-2xl sm:text-3xl font-semibold text-[#1B241E] tabular-nums">
                {summary ? `${summary.committedTonnes} ${t('common.tonnes')}` : `93 ${t('common.tonnes')}`}
              </div>
              <div className="text-sm text-[#536058] mt-1">{t('landing.statCommitted')}</div>
            </div>
            <div>
              <div className="font-mono text-2xl sm:text-3xl font-semibold text-[#1B241E] tabular-nums">
                {summary ? summary.fpoCount : 3}
              </div>
              <div className="text-sm text-[#536058] mt-1">{t('landing.statFpos')}</div>
            </div>
            <div>
              <div className="font-mono text-2xl sm:text-3xl font-semibold text-[#1B241E] tabular-nums">
                {summary ? summary.farmerCount : 15}
              </div>
              <div className="text-sm text-[#536058] mt-1">{t('landing.statFarmers')}</div>
            </div>
            <div>
              <div className="font-mono text-2xl sm:text-3xl font-semibold text-[#1B5E3A] tabular-nums">
                {summary ? formatINR(summary.paidToFarmersINR) : '₹6,49,688'}
              </div>
              <div className="text-sm text-[#536058] mt-1">{t('landing.statPaid')}</div>
            </div>
          </div>
        </section>

        {/* Problem Section */}
        <section id="problem" className="border-b border-[#E2DFD7] bg-white">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
            <h2 className="text-2xl sm:text-3xl font-bold text-[#1B241E] max-w-2xl">
              {t('landing.problemTitle')}
            </h2>
            <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-8 lg:gap-12">
              <div className="border-t border-[#1B241E]/20 pt-5 space-y-2">
                <h3 className="text-lg font-semibold text-[#1B241E]">{t('landing.problem1Title')}</h3>
                <p className="text-sm sm:text-base text-[#536058] leading-relaxed">{t('landing.problem1Body')}</p>
              </div>
              <div className="border-t border-[#1B241E]/20 pt-5 space-y-2">
                <h3 className="text-lg font-semibold text-[#1B241E]">{t('landing.problem2Title')}</h3>
                <p className="text-sm sm:text-base text-[#536058] leading-relaxed">{t('landing.problem2Body')}</p>
              </div>
              <div className="border-t border-[#1B241E]/20 pt-5 space-y-2">
                <h3 className="text-lg font-semibold text-[#1B241E]">{t('landing.problem3Title')}</h3>
                <p className="text-sm sm:text-base text-[#536058] leading-relaxed">{t('landing.problem3Body')}</p>
              </div>
            </div>
          </div>
        </section>

        {/* How it works in 5 steps */}
        <section id="how" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
          <h2 className="text-2xl sm:text-3xl font-bold text-[#1B241E] max-w-2xl">
            {t('landing.stepsTitle')}
          </h2>

          <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-6 divide-y divide-[#E2DFD7] border-y border-[#E2DFD7]">
              {steps.map((s) => (
                <div key={s.num} className="py-5 flex gap-4">
                  <span className="font-mono text-sm font-semibold text-[#1B5E3A] shrink-0 pt-0.5 tabular-nums">
                    {s.num}
                  </span>
                  <div className="space-y-1">
                    <h3 className="text-base sm:text-lg font-semibold text-[#1B241E]">{s.title}</h3>
                    <p className="text-sm text-[#536058] leading-relaxed">{s.body}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="lg:col-span-6 grid grid-cols-2 gap-4">
              <div className="col-span-2 aspect-[16/9] overflow-hidden rounded-xl border border-[#E2DFD7]">
                <ImageWithFallback
                  src={WAREHOUSE_IMG}
                  alt={t('landing.step4Title')}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="aspect-[4/3] overflow-hidden rounded-xl border border-[#E2DFD7]">
                <ImageWithFallback
                  src={HARVEST_IMG}
                  alt={t('landing.step1Title')}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="aspect-[4/3] overflow-hidden rounded-xl border border-[#E2DFD7]">
                <ImageWithFallback
                  src={DISPATCH_IMG}
                  alt={t('landing.step5Title')}
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Role Demo Launch */}
        <section id="demo" className="border-t border-[#E2DFD7] bg-white">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-16">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-2xl space-y-3">
                <h2 className="text-2xl sm:text-3xl font-bold text-[#1B241E]">
                  {t('landing.demoSectionTitle')}
                </h2>
                <p className="text-base text-[#536058]">{t('landing.demoSectionBody')}</p>
              </div>
              <button
                type="button"
                onClick={onOpenAuth}
                className="text-sm font-semibold text-[#1B5E3A] underline underline-offset-4 hover:text-[#14482C] cursor-pointer"
              >
                {t('auth.quickDemoTitle')} →
              </button>
            </div>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
              {(['buyer', 'fpo', 'farmer'] as const).map((role) => {
                const account = featuredByRole[role];
                return (
                  <div
                    key={role}
                    className="flex flex-col justify-between rounded-xl border border-[#E2DFD7] bg-[#F7F6F2] p-6 space-y-5"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xl font-bold text-[#1B241E]">{t(`roles.${role}`)}</h3>
                        {account && (
                          <TrustScoreBadge
                            score={account.trustScore}
                            completedContracts={account.completedContracts}
                            lang={lang}
                            interactive={false}
                          />
                        )}
                      </div>
                      <p className="text-sm text-[#536058] leading-relaxed">
                        {t(`roles.${role}Desc`)}
                      </p>
                      {account && (
                        <div className="pt-2 text-xs text-[#3F4A43]">
                          <strong className="text-[#1B241E]">{getLocalized(account, 'name', lang)}</strong>
                          <span className="mx-1.5">·</span>
                          <span>{getLocalized(account, 'village', lang)}</span>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => account ? onDemoLogin(account.id) : onOpenAuth()}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#1B5E3A] px-5 py-3 text-sm font-medium text-white hover:bg-[#14482C] transition-colors min-h-[46px] cursor-pointer"
                    >
                      <span>
                        {t('landing.enterAs')} {t(`roles.${role}`)}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#E2DFD7] pt-5 text-sm text-[#536058]">
              <span>{t('common.simulatedEscrowNote')}</span>
              {adminAccount && (
                <button
                  type="button"
                  onClick={() => onDemoLogin(adminAccount.id)}
                  className="font-medium text-[#1B5E3A] underline underline-offset-4 hover:text-[#14482C] cursor-pointer"
                >
                  {t('landing.enterAs')} {t('roles.admin')}
                </button>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E2DFD7] bg-[#F7F6F2]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 flex flex-wrap items-center justify-between gap-4 text-sm text-[#536058]">
          <span>{t('landing.footerCopy')}</span>
          <LanguageToggle currentLang={lang} onChange={onLanguageChange} />
        </div>
      </footer>
    </div>
  );
}
