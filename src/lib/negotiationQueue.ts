import { apiFetch } from './api.ts';
import type { NegotiationReasonCode } from '../shared/types.ts';

export interface QueuedNegotiationOffer {
  clientRequestId: string;
  bidId: string;
  pricePerTonne: number;
  quantityTonnes: number;
  deliveryDate: string;
  reasonCode: NegotiationReasonCode;
  note: string;
  voiceNote?: {
    dataUrl: string;
    fileName: string;
    durationSec: number;
  };
  createdAt: string;
  fromRole: 'buyer' | 'fpo';
}

const STORAGE_KEY = 'fasal_setu_offline_negotiation_queue_v1';

export function readQueuedOffers(): QueuedNegotiationOffer[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedNegotiationOffer[]) : [];
  } catch {
    return [];
  }
}

function writeQueuedOffers(items: QueuedNegotiationOffer[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent('fasal-setu-queue-change'));
  } catch {
    // ignore storage quota errors
  }
}

export function enqueueNegotiationOffer(item: QueuedNegotiationOffer): void {
  const existing = readQueuedOffers();
  if (existing.some((x) => x.clientRequestId === item.clientRequestId)) return;
  writeQueuedOffers([...existing, item]);
}

export function removeQueuedOffer(clientRequestId: string): void {
  writeQueuedOffers(readQueuedOffers().filter((x) => x.clientRequestId !== clientRequestId));
}

export function getQueuedOffersForBid(bidId: string): QueuedNegotiationOffer[] {
  return readQueuedOffers().filter((x) => x.bidId === bidId);
}

let flushing = false;

export async function flushNegotiationQueue(
  token: string,
  onSynced?: () => Promise<void> | void
): Promise<number> {
  if (flushing || !token) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  const items = readQueuedOffers();
  if (items.length === 0) return 0;

  flushing = true;
  let sentCount = 0;
  try {
    for (const item of items) {
      try {
        await apiFetch(
          `/api/bids/${item.bidId}/negotiation/offers`,
          {
            method: 'POST',
            body: JSON.stringify({
              pricePerTonne: item.pricePerTonne,
              quantityTonnes: item.quantityTonnes,
              deliveryDate: item.deliveryDate,
              reasonCode: item.reasonCode,
              note: item.note,
              clientRequestId: item.clientRequestId,
              ...(item.voiceNote
                ? {
                    voiceNoteDataUrl: item.voiceNote.dataUrl,
                    voiceNoteFileName: item.voiceNote.fileName,
                    voiceNoteDurationSec: item.voiceNote.durationSec,
                  }
                : {}),
            }),
          },
          token
        );
        removeQueuedOffer(item.clientRequestId);
        sentCount += 1;
      } catch (err) {
        // Keep queued on network failures; drop only on explicit server 4xx validation/conflict
        const msg = err instanceof Error ? err.message : '';
        const isClientRejection =
          msg.includes('closed') ||
          msg.includes('expired') ||
          msg.includes('Awaiting') ||
          msg.includes('Not authorized') ||
          msg.includes('Maximum');
        if (isClientRejection) {
          removeQueuedOffer(item.clientRequestId);
        }
      }
    }
    if (sentCount > 0 && onSynced) {
      await onSynced();
    }
  } finally {
    flushing = false;
  }
  return sentCount;
}
