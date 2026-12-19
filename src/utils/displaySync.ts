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
  | 'SHOW_QR_ON_DISPLAY'
  | 'GUEST_TRIGGER_SNAP'
  | 'GUEST_SELECT_TEMPLATE'
  | 'GUEST_UPDATE_CARD'
  | 'GUEST_RETAKE_PHOTO'
  | 'GUEST_KEEP_PHOTO'
  | 'CAPTURE_FROM_GUEST'
  | 'GUEST_PHOTO_CAPTURED'
  | 'PING'
  | 'PONG'
  // Live camera mirror (camera screen -> mirror screens), see cameraMirror.ts
  | 'MIRROR_HELLO'
  | 'MIRROR_FALLBACK'
  | 'RTC_OFFER'
  | 'RTC_ANSWER'
  | 'RTC_ICE';

export interface DisplaySyncMessage {
  id?: string;
  /** Page that sent the message; a page ignores its own messages when they echo back. */
  sender?: string;
  type: DisplaySyncMessageType;
  timestamp: number;
  payload?: {
    cardState?: CardState;
    cardPatch?: Partial<Pick<CardState, 'guestName' | 'selectedAttackIndex' | 'customAttackDescription' | 'pokemonEnergyType'>>;
    template?: CardTemplateConfig;
    templateId?: string;
    templates?: CardTemplateConfig[];
    photoUrl?: string | null;
    filename?: string | null;
    countdownSeconds?: number | null;
    renderedCard?: RenderedCardRecord;
    qrDataUrl?: string;
    downloadUrl?: string;
    /** Address a message to one screen (its sender id); others ignore it. */
    to?: string;
    rtc?: {
      sdp?: RTCSessionDescriptionInit;
      candidate?: RTCIceCandidateInit;
      facing?: 'front' | 'back';
    };
  };
}

const CHANNEL_NAME = 'pokebooth_display_sync';
const STORAGE_KEY = 'pokebooth_display_sync_event';

/** Card-state updates are merged and sent at most this often; the newest state always wins. */
const STATE_INTERVAL_MS = 80;
/** Embedded images larger than this are never sent between screens. */
const MAX_INLINE_IMAGE_CHARS = 200_000;

const SENDER_ID = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
/** This page's id on the sync channel (used to address messages to one screen). */
export const SYNC_SENDER_ID = SENDER_ID;

let broadcastChannel: BroadcastChannel | null = null;
let messageCounter = 0;
let lastStateSentAt = 0;
let pendingState: DisplaySyncMessage | null = null;
let pendingStateTimer: ReturnType<typeof setTimeout> | null = null;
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

const isHeavyDataUrl = (value: unknown, limit = 0): boolean =>
  typeof value === 'string' && value.startsWith('data:') && value.length > limit;

/**
 * Removes embedded image data from a message. Photos travel as file URLs
 * (/incoming_photos/...), never as multi-megabyte data URLs: a capture is uploaded
 * first and its URL follows a moment later. A removed photo is sent as `undefined`,
 * which receivers treat as "keep the current photo", not "clear it".
 */
function slimMessage(message: DisplaySyncMessage): DisplaySyncMessage {
  const p = message.payload;
  if (!p) return message;
  const payload = { ...p };
  if (isHeavyDataUrl(payload.photoUrl)) payload.photoUrl = undefined;
  if (payload.cardState) {
    const cs = { ...payload.cardState };
    // undefined (not null) = "unchanged": receivers keep the photo they have
    if (isHeavyDataUrl(cs.photoUrl)) cs.photoUrl = undefined as unknown as string | null;
    if (isHeavyDataUrl(cs.eventLogoUrl, MAX_INLINE_IMAGE_CHARS)) cs.eventLogoUrl = undefined;
    if (isHeavyDataUrl(cs.boosterPackArtworkUrl, MAX_INLINE_IMAGE_CHARS)) cs.boosterPackArtworkUrl = undefined;
    if (cs.chromaKey && isHeavyDataUrl(cs.chromaKey.customBackgroundUrl, MAX_INLINE_IMAGE_CHARS)) {
      cs.chromaKey = { ...cs.chromaKey, customBackgroundUrl: null };
    }
    payload.cardState = cs;
  }
  if (payload.renderedCard?.dataUrl) payload.renderedCard = { ...payload.renderedCard, dataUrl: undefined };
  return { ...message, payload };
}

function postToServer(message: DisplaySyncMessage) {
  if (typeof fetch === 'undefined') return;
  fetch('/api/sync/broadcast', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message)
  }).catch(() => {});
}

/** Sends one message on all three paths: same-browser tabs, storage events, and the server (other devices). */
function sendNow(message: DisplaySyncMessage) {
  const channel = getBroadcastChannel();
  if (channel) {
    try {
      channel.postMessage(message);
    } catch {}
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(message));
  } catch {}
  postToServer(message);
}

function flushPendingState() {
  if (pendingStateTimer) {
    clearTimeout(pendingStateTimer);
    pendingStateTimer = null;
  }
  if (pendingState) {
    const msg = pendingState;
    pendingState = null;
    lastStateSentAt = Date.now();
    sendNow(msg);
  }
}

/**
 * Broadcasts an event to all connected screens (local tabs + server SSE).
 * SYNC_STATE is coalesced (latest state wins, at most every 80 ms) so typing or
 * dragging sliders can't flood the screens. Other events go out immediately,
 * after any pending state, so the order screens see stays correct.
 */
export function broadcastDisplayMessage(
  type: DisplaySyncMessageType,
  payload?: DisplaySyncMessage['payload']
) {
  messageCounter += 1;
  const now = Date.now();
  const message = slimMessage({
    id: `${now}_${messageCounter}_${Math.random().toString(36).slice(2, 7)}`,
    sender: SENDER_ID,
    type,
    timestamp: now,
    payload
  });

  if (type === 'SYNC_STATE') {
    pendingState = message;
    const wait = STATE_INTERVAL_MS - (now - lastStateSentAt);
    if (wait <= 0) {
      flushPendingState();
    } else if (!pendingStateTimer) {
      pendingStateTimer = setTimeout(flushPendingState, wait);
    }
    return;
  }

  flushPendingState();
  sendNow(message);
}

/**
 * Subscribes to events from the other screens.
 * Listens on BroadcastChannel, localStorage and server SSE at once; duplicates
 * (the same message arriving on several paths) and this page's own echoes are dropped.
 */
export function subscribeDisplaySync(
  onMessage: (message: DisplaySyncMessage) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleMessageSafe = (msg: DisplaySyncMessage) => {
    if (!msg || !msg.type) return;
    if (msg.sender === SENDER_ID) return;
    const dedupeKey = msg.id || `${msg.type}_${msg.timestamp}`;
    if (processedMessageIds.has(dedupeKey)) return;
    processedMessageIds.add(dedupeKey);
    if (processedMessageIds.size > 300) {
      const first = processedMessageIds.values().next().value;
      if (first) processedMessageIds.delete(first);
    }
    onMessage(msg);
  };

  // 1. BroadcastChannel (other tabs in this browser)
  const channel = getBroadcastChannel();
  const handleChannelMessage = (event: MessageEvent) => {
    if (event.data && typeof event.data === 'object' && event.data.type) {
      handleMessageSafe(event.data as DisplaySyncMessage);
    }
  };
  if (channel) {
    channel.addEventListener('message', handleChannelMessage);
  }

  // 2. Storage events (fallback for browsers without BroadcastChannel)
  const handleStorageEvent = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY && event.newValue) {
      try {
        handleMessageSafe(JSON.parse(event.newValue) as DisplaySyncMessage);
      } catch {}
    }
  };
  window.addEventListener('storage', handleStorageEvent);

  // 3. Server-Sent Events (other windows and other devices). The server sends the
  //    latest card state on connect, so a newly opened screen is in sync at once.
  let eventSource: EventSource | null = null;
  try {
    eventSource = new EventSource('/api/sync/stream');
    eventSource.onmessage = (event) => {
      try {
        handleMessageSafe(JSON.parse(event.data) as DisplaySyncMessage);
      } catch {}
    };
  } catch {}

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
