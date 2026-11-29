/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CardState, CardTemplateConfig, RenderedCardRecord } from '../types/card';

export type DisplaySyncMessageType =
  | 'SYNC_STATE'
  | 'START_COUNTDOWN'
  | 'CANCEL_COUNTDOWN'
  | 'FLASH'
  | 'CARD_COMPLETED'
  | 'GUEST_TRIGGER_SNAP'
  | 'CAPTURE_FROM_GUEST'
  | 'GUEST_PHOTO_CAPTURED'
  | 'PING'
  | 'PONG';

export interface DisplaySyncMessage {
  id?: string;
  type: DisplaySyncMessageType;
  timestamp: number;
  payload?: {
    cardState?: CardState;
    template?: CardTemplateConfig;
    photoUrl?: string | null;
    filename?: string | null;
    countdownSeconds?: number | null;
    renderedCard?: RenderedCardRecord;
    qrDataUrl?: string;
    downloadUrl?: string;
  };
}

const CHANNEL_NAME = 'pokebooth_display_sync';
const STORAGE_KEY = 'pokebooth_display_sync_event';

let broadcastChannel: BroadcastChannel | null = null;
let lastServerPostTime = 0;
let pendingPostTimeout: any = null;
let messageCounter = 0;
const processedMessageIds = new Set<string>();

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined') return null;
  if (!broadcastChannel && 'BroadcastChannel' in window) {
    try {
      broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      broadcastChannel = null;
    }
  }
  return broadcastChannel;
}

/**
 * Sends message to server sync hub with throttling for rapid slider events
 */
function sendToServerHub(message: DisplaySyncMessage) {
  if (typeof fetch === 'undefined') return;

  // Immediate send for non-slider events (layout change, snapshot, countdown, flash, ping)
  const isHighPriority = message.type !== 'SYNC_STATE' ||
    (message.payload?.cardState?.templateId !== undefined);

  const now = Date.now();
  if (isHighPriority || now - lastServerPostTime > 50) {
    if (pendingPostTimeout) {
      clearTimeout(pendingPostTimeout);
      pendingPostTimeout = null;
    }
    lastServerPostTime = now;
    fetch('/api/sync/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message)
    }).catch(() => {});
  } else if (!pendingPostTimeout) {
    // Trailing send for smooth slider dragging
    pendingPostTimeout = setTimeout(() => {
      pendingPostTimeout = null;
      lastServerPostTime = Date.now();
      fetch('/api/sync/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message)
      }).catch(() => {});
    }, 60);
  }
}

/**
 * Broadcasts an event to all connected secondary windows/screens (Local + Server SSE)
 */
export function broadcastDisplayMessage(
  type: DisplaySyncMessageType,
  payload?: DisplaySyncMessage['payload']
) {
  messageCounter += 1;
  const now = Date.now();
  const message: DisplaySyncMessage = {
    id: `${now}_${messageCounter}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    timestamp: now,
    payload
  };

  // 1. Send via BroadcastChannel (0ms memory bus for same-origin tabs)
  const channel = getBroadcastChannel();
  if (channel) {
    try {
      channel.postMessage(message);
    } catch {}
  }

  // 2. Storage event fallback (cross-window on same partition)
  try {
    let sanitizedMessage = message;
    const isHugePhotoDataUrl =
      typeof message.payload?.photoUrl === 'string' &&
      message.payload.photoUrl.startsWith('data:') &&
      message.payload.photoUrl.length > 500000;

    if (
      isHugePhotoDataUrl ||
      (message.payload?.renderedCard?.dataUrl && message.payload.renderedCard.dataUrl.length > 50000)
    ) {
      sanitizedMessage = {
        ...message,
        payload: {
          ...message.payload,
          ...(isHugePhotoDataUrl ? { photoUrl: undefined } : {}),
          ...(message.payload?.renderedCard
            ? {
                renderedCard: {
                  ...message.payload.renderedCard,
                  dataUrl: undefined
                }
              }
            : {})
        }
      };
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizedMessage));
  } catch {}

  // 3. Server-Sent Events Hub (bypasses Chrome iframe storage partitioning & works cross-device)
  sendToServerHub(message);
}

/**
 * Subscribes to events from the main operator window or guest display
 * Listens on BroadcastChannel, localStorage, and Server SSE simultaneously
 */
export function subscribeDisplaySync(
  onMessage: (message: DisplaySyncMessage) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleMessageSafe = (msg: DisplaySyncMessage) => {
    if (!msg || !msg.type) return;
    const dedupeKey = msg.id || `${msg.type}_${msg.timestamp}`;
    if (msg.type !== 'PING' && processedMessageIds.has(dedupeKey)) {
      return;
    }
    if (msg.type !== 'PING') {
      processedMessageIds.add(dedupeKey);
      if (processedMessageIds.size > 200) {
        const first = processedMessageIds.values().next().value;
        if (first) processedMessageIds.delete(first);
      }
    }
    onMessage(msg);
  };

  // 1. BroadcastChannel listener
  const channel = getBroadcastChannel();
  const handleChannelMessage = (event: MessageEvent) => {
    if (event.data && typeof event.data === 'object' && event.data.type) {
      handleMessageSafe(event.data as DisplaySyncMessage);
    }
  };
  if (channel) {
    channel.addEventListener('message', handleChannelMessage);
  }

  // 2. Storage event listener
  const handleStorageEvent = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY && event.newValue) {
      try {
        const parsed = JSON.parse(event.newValue) as DisplaySyncMessage;
        handleMessageSafe(parsed);
      } catch {}
    }
  };
  window.addEventListener('storage', handleStorageEvent);

  // 3. Server-Sent Events listener (cross-origin / partitioned iframe bridge)
  let eventSource: EventSource | null = null;
  try {
    eventSource = new EventSource('/api/sync/stream');
    eventSource.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as DisplaySyncMessage;
        handleMessageSafe(parsed);
      } catch {}
    };
  } catch {}

  // 4. Initial state fetch from server (for instant hydration when opening 2nd window)
  fetch('/api/sync/state')
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data?.message) {
        handleMessageSafe(data.message);
      }
    })
    .catch(() => {});

  return () => {
    if (channel) {
      channel.removeEventListener('message', handleChannelMessage);
    }
    window.removeEventListener('storage', handleStorageEvent);
    if (eventSource) {
      eventSource.close();
    }
  };
}
