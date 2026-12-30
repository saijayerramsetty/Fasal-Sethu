import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-[#1B5E3A] bg-[#E8F1EC] font-medium text-[#1B5E3A] hover:bg-[#D5E6DC] whitespace-nowrap cursor-pointer ${
          compact ? 'px-2.5 py-1.5 text-xs min-h-[36px]' : 'px-3.5 py-2 text-xs min-h-[38px]'
        }`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>{t('offline.installApp')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIosGuide(true)}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-[#1B5E3A]/40 bg-white font-medium text-[#1B5E3A] hover:bg-[#E8F1EC] whitespace-nowrap cursor-pointer ${
            compact ? 'px-2.5 py-1.5 text-xs min-h-[36px]' : 'px-3 py-2 text-xs min-h-[38px]'
          }`}
        >
          <Share className="h-3.5 w-3.5 shrink-0" />
          <span>{t('offline.installIosBtn')}</span>
        </button>

        {showIosGuide && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-xl border border-[#E2DFD7] bg-white p-5 shadow-xl space-y-3">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-base font-bold text-[#1B241E]">
                  {t('offline.installIosTitle')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIosGuide(false)}
                  aria-label={t('common.close')}
                  className="rounded-lg p-1 text-[#536058] hover:bg-[#F3F2EE] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="list-decimal list-inside space-y-2 text-sm text-[#3F4A43]">
                <li>{t('offline.installIosStep1')}</li>
                <li>{t('offline.installIosStep2')}</li>
              </ol>
              <p className="text-xs text-[#9A5B13] bg-[#FEF7EC] border border-[#D97706]/25 rounded-lg p-2.5">
                {t('offline.iosLimitationNote')}
              </p>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="w-full rounded-lg bg-[#1B5E3A] py-2.5 text-sm font-medium text-white cursor-pointer"
              >
                {t('common.close')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
