import type { TFunction } from 'i18next';
import { formatDate } from '../shared/constants.ts';
import type { AppNotification, LangCode } from '../shared/types.ts';

const CROP_SLUG_MAP: Record<string, string> = {
  rice: 'rice',
  'rice (paddy / milled)': 'rice',
  tomato: 'tomato',
  onion: 'onion',
  'red onion': 'onion',
  wheat: 'wheat',
  chilli: 'chilli',
  'red chilli': 'chilli',
};

export function formatNotificationMessage(
  notif: AppNotification,
  t: TFunction,
  lang: LangCode
): string {
  const params = notif.params || {};
  const stageVal =
    typeof params.stage === 'string'
      ? t(`stages.${params.stage}`, { defaultValue: params.stage })
      : params.stage;
  const cropKey =
    typeof params.crop === 'string'
      ? CROP_SLUG_MAP[params.crop.toLowerCase()]
      : undefined;
  const cropVal = cropKey
    ? t(`crops.${cropKey}`, { defaultValue: String(params.crop) })
    : params.crop;
  const fpoVal =
    lang === 'hi' && typeof params.fpoHi === 'string'
      ? params.fpoHi
      : lang === 'te' && typeof params.fpoTe === 'string'
      ? params.fpoTe
      : params.fpo;
  const partyVal =
    lang === 'hi' && typeof params.partyHi === 'string'
      ? params.partyHi
      : lang === 'te' && typeof params.partyTe === 'string'
      ? params.partyTe
      : params.party;

  return t(`notifications.${notif.eventType}`, {
    ...params,
    stage: stageVal,
    crop: cropVal,
    fpo: fpoVal,
    party: partyVal,
    defaultValue: String(notif.eventType),
  });
}

export function formatNotificationType(notif: AppNotification, t: TFunction): string {
  return t(`notificationCenter.types.${notif.eventType}`, {
    defaultValue: notif.eventType.replace(/_/g, ' '),
  });
}

export function formatDateTime(dateStr: string | undefined, lang: LangCode = 'en'): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  const datePart = formatDate(dateStr, lang);
  const locale = lang === 'hi' ? 'hi-IN-u-nu-latn' : lang === 'te' ? 'te-IN-u-nu-latn' : 'en-IN';
  try {
    const timePart = d.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    return `${datePart}, ${timePart}`;
  } catch {
    const timePart = d.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    return `${datePart}, ${timePart}`;
  }
}
