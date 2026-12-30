import React from 'react';
import { LANGUAGES } from '../shared/constants.ts';
import type { LangCode } from '../shared/types.ts';

interface LanguageToggleProps {
  currentLang: LangCode;
  onChange: (lang: LangCode) => void;
  size?: 'sm' | 'md';
}

export function LanguageToggle({ currentLang, onChange, size = 'sm' }: LanguageToggleProps) {
  return (
    <div
      className="inline-flex items-center gap-0.5 rounded-lg bg-[#EFEDE7] p-0.5 shrink-0"
      role="group"
      aria-label="Language"
    >
      {LANGUAGES.map((lang) => {
        const active = currentLang === lang.code;
        return (
          <button
            key={lang.code}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(lang.code)}
            className={`whitespace-nowrap shrink-0 rounded-md font-medium transition-colors cursor-pointer ${
              size === 'md' ? 'px-3 py-2 text-sm min-h-[40px]' : 'px-2.5 py-1.5 text-xs min-h-[34px]'
            } ${
              active
                ? 'bg-white text-[#1B241E] shadow-xs'
                : 'text-[#536058] hover:text-[#1B241E]'
            }`}
          >
            {lang.nativeLabel}
          </button>
        );
      })}
    </div>
  );
}
