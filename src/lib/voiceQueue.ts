import { apiFetch } from './api.ts';
import type { VoiceNoteTargetType } from '../shared/types.ts';

export interface QueuedVoiceNote {
  clientRequestId: string;
  targetType: VoiceNoteTargetType;
  targetId: string;
  dataUrl: string;
  fileName: string;
  mimeType: string;
  durationSec: number;
  createdAt: string;
  lastError?: string;
}

const DB_NAME = 'fasal_setu_voice_db';
const STORE_NAME = 'queued_voice_notes';
const LS_FALLBACK_KEY = 'fasal_setu_voice_queue_v1';

function emitQueueChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fasal-setu-voice-queue-change'));
  }
}

function openVoiceDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'clientRequestId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readLsFallback(): QueuedVoiceNote[] {
  try {
    const raw = window.localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QueuedVoiceNote[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLsFallback(items: QueuedVoiceNote[]): void {
  try {
    window.localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(items));
  } catch {
    // ignore quota error when IndexedDB is used
  }
}

export async function getAllQueuedVoiceNotes(): Promise<QueuedVoiceNote[]> {
  const db = await openVoiceDb();
  if (!db) return readLsFallback();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as QueuedVoiceNote[];
        resolve(rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
      };
      req.onerror = () => resolve(readLsFallback());
    } catch {
      resolve(readLsFallback());
    }
  });
}

export async function getQueuedVoiceNotesForTarget(
  targetType: VoiceNoteTargetType,
  targetId?: string
): Promise<QueuedVoiceNote[]> {
  const all = await getAllQueuedVoiceNotes();
  return all.filter(
    (item) => item.targetType === targetType && (!targetId || item.targetId === targetId)
  );
}

export async function enqueueVoiceNote(item: QueuedVoiceNote): Promise<boolean> {
  const db = await openVoiceDb();
  if (!db) {
    const existing = readLsFallback().filter((x) => x.clientRequestId !== item.clientRequestId);
    writeLsFallback([...existing, item]);
    emitQueueChange();
    return true;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => {
        emitQueueChange();
        resolve(true);
      };
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function removeQueuedVoiceNote(clientRequestId: string): Promise<void> {
  const db = await openVoiceDb();
  if (!db) {
    writeLsFallback(readLsFallback().filter((x) => x.clientRequestId !== clientRequestId));
    emitQueueChange();
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(clientRequestId);
      tx.oncomplete = () => {
        emitQueueChange();
        resolve();
      };
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

let flushingVoice = false;

export async function flushVoiceNoteQueue(
  token: string,
  onSynced?: (sentCount: number) => void
): Promise<number> {
  if (flushingVoice || !token) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  const items = await getAllQueuedVoiceNotes();
  if (items.length === 0) return 0;

  flushingVoice = true;
  let sentCount = 0;
  try {
    for (const item of items) {
      try {
        await apiFetch(
          '/api/voice-notes',
          {
            method: 'POST',
            body: JSON.stringify({
              targetType: item.targetType,
              targetId: item.targetId,
              dataUrl: item.dataUrl,
              fileName: item.fileName,
              durationSec: item.durationSec,
              clientRequestId: item.clientRequestId,
            }),
          },
          token
        );
        await removeQueuedVoiceNote(item.clientRequestId);
        sentCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        const isClientRejection =
          /not authorized|invalid|target|forbidden|too large|under 2\.5/i.test(msg);
        if (isClientRejection) {
          await removeQueuedVoiceNote(item.clientRequestId);
        }
      }
    }
    if (sentCount > 0) {
      onSynced?.(sentCount);
    }
  } finally {
    flushingVoice = false;
  }
  return sentCount;
}
