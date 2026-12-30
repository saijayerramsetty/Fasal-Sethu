import React from 'react';
import { useTranslation } from 'react-i18next';

const TONE_MAP: Record<string, string> = {
  open: 'bg-[#EFF6FF] text-[#1E4E79]',
  partially_filled: 'bg-[#FEF7EC] text-[#9A5B13]',
  fulfilled: 'bg-[#ECFDF5] text-[#166534]',
  accepted: 'bg-[#ECFDF5] text-[#166534]',
  active: 'bg-[#ECFDF5] text-[#166534]',
  completed: 'bg-[#ECFDF5] text-[#166534]',
  released: 'bg-[#ECFDF5] text-[#166534]',
  paid: 'bg-[#ECFDF5] text-[#166534]',
  verified: 'bg-[#ECFDF5] text-[#166534]',
  contracted: 'bg-[#ECFDF5] text-[#166534]',
  funded: 'bg-[#EFF6FF] text-[#1E4E79]',
  declared: 'bg-[#EFF6FF] text-[#1E4E79]',
  submitted: 'bg-[#FEF7EC] text-[#9A5B13]',
  sent: 'bg-[#FEF7EC] text-[#9A5B13]',
  pending: 'bg-[#FEF7EC] text-[#9A5B13]',
  negotiating: 'bg-[#FEF7EC] text-[#9A5B13]',
  in_review: 'bg-[#FEF7EC] text-[#9A5B13]',
  requested: 'bg-[#F3F2EE] text-[#536058]',
  draft: 'bg-[#F3F2EE] text-[#536058]',
  closed: 'bg-[#F3F2EE] text-[#536058]',
  disputed: 'bg-[#FEF2F2] text-[#991B1B]',
  rejected: 'bg-[#FEF2F2] text-[#991B1B]',
  dropped: 'bg-[#FEF2F2] text-[#991B1B]',
  cancelled: 'bg-[#FEF2F2] text-[#991B1B]',
  expired: 'bg-[#FEF2F2] text-[#991B1B]',
  withdrawn: 'bg-[#F3F2EE] text-[#536058]',
  countered: 'bg-[#EFF6FF] text-[#1E4E79]',
  agreed: 'bg-[#ECFDF5] text-[#166534]',
  resolved: 'bg-[#ECFDF5] text-[#166534]',
};

export function StatusLabel({ status }: { status: string }) {
  const { t } = useTranslation();
  const tone = TONE_MAP[status] || 'bg-[#F3F2EE] text-[#536058]';
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${tone}`}>
      {t(`status.${status}`, { defaultValue: status })}
    </span>
  );
}

export function FillProgressBar({
  committed,
  total,
  label,
}: {
  committed: number;
  total: number;
  label: string;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((committed / total) * 100)) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-xs text-[#536058]">
        <span className="font-medium text-[#1B241E] tabular-nums">{label}</span>
        <span className="font-mono tabular-nums">{pct}%</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[#E6E3DB]">
        <div
          className={`h-full rounded-full transition-transform duration-300 origin-left ${
            pct >= 100 ? 'bg-[#1B5E3A]' : pct > 0 ? 'bg-[#A16207]' : 'bg-[#CBD2CC]'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function ImageWithFallback({
  src,
  alt,
  className = '',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = React.useState(false);
  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#E8F1EC] text-[#1B5E3A] text-xs font-medium px-3 text-center ${className}`}
      >
        {alt}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
