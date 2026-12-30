import type { Response } from 'express';

interface SseClient {
  userId: string;
  role: string;
  fpoId?: string;
  res: Response;
}

const clients = new Set<SseClient>();

export function registerSseClient(client: SseClient): () => void {
  clients.add(client);
  return () => {
    clients.delete(client);
  };
}

export function emitToUsers(
  userIds: Iterable<string>,
  eventName: string,
  payload: Record<string, unknown>,
  includeAdmins = true
): void {
  const targetIds = new Set(userIds);
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    if (targetIds.has(client.userId) || (includeAdmins && client.role === 'admin')) {
      try {
        client.res.write(frame);
      } catch {
        clients.delete(client);
      }
    }
  }
}

export function sendHeartbeat(): void {
  for (const client of clients) {
    try {
      client.res.write(': ping\n\n');
    } catch {
      clients.delete(client);
    }
  }
}
