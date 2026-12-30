import React from 'react';
import { Camera } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { readFileAsDataUrl } from '../lib/api.ts';

export function PhotoUploader({
  label,
  value,
  onChange,
}: {
  label?: string;
  value?: string;
  onChange: (dataUrl: string | undefined) => void;
}) {
  const { t } = useTranslation();
  const [error, setError] = React.useState('');

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('PNG, JPG, or WebP only');
      return;
    }
    if (file.size > 3.5 * 1024 * 1024) {
      setError('Image must be under 3.5 MB');
      return;
    }
    const dataUrl = await readFileAsDataUrl(file);
    onChange(dataUrl);
  }

  return (
    <div className="space-y-1.5">
      <label className="inline-flex items-center gap-2 rounded-lg border border-[#D4D0C5] bg-white px-3 py-2 text-sm font-medium text-[#1B241E] hover:bg-[#F7F6F2] cursor-pointer min-h-[42px]">
        <Camera className="h-4 w-4 text-[#1B5E3A]" />
        <span>{value ? t('common.photoSelected') : label || t('common.uploadPhoto')}</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleFile} />
      </label>
      {error && <p className="text-xs text-[#991B1B]">{error}</p>}
      {value && (
        <div className="flex items-center gap-2">
          <img src={value} alt="Preview" className="h-12 w-16 rounded object-cover border border-[#E2DFD7]" />
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="text-xs text-[#536058] underline hover:text-[#1B241E]"
          >
            {t('common.cancel')}
          </button>
        </div>
      )}
    </div>
  );
}
