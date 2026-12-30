import React from 'react';
import { AlertTriangle, LogOut, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface LogoutConfirmModalProps {
  open: boolean;
  unsentCount: number;
  onCancel: () => void;
  onLogoutKeepQueue: () => void;
  onLogoutClearAll: () => void;
}

export const LogoutConfirmModal: React.FC<LogoutConfirmModalProps> = ({
  open,
  unsentCount,
  onCancel,
  onLogoutKeepQueue,
  onLogoutClearAll,
}) => {
  const { t } = useTranslation();
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-2xl border border-stone-200 shadow-xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-amber-800">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h3 className="font-bold text-base">{t('offline.logoutTitle')}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-stone-700 leading-relaxed">
            {t('offline.logoutWarning', { count: unsentCount })}
          </p>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onLogoutKeepQueue}
              className="w-full py-2.5 px-4 rounded-xl bg-[#1B5E3A] text-white text-sm font-semibold hover:bg-[#14472c] inline-flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              {t('offline.logoutKeepQueue')}
            </button>
            <button
              type="button"
              onClick={onLogoutClearAll}
              className="w-full py-2.5 px-4 rounded-xl border border-red-300 bg-red-50 text-red-800 text-sm font-semibold hover:bg-red-100"
            >
              {t('offline.logoutClearAll')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
