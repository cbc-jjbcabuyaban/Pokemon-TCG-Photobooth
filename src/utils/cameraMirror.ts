/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { broadcastDisplayMessage, DisplaySyncMessage, SYNC_SENDER_ID } from './displaySync';

/**
 * Live camera mirror: a display with a camera (e.g. an iPhone) streams its live
 * picture to displays set to "camera off" (e.g. an iPad), so both show the guest posing.
 *
 * 1. Direct (WebRTC): video goes device to device over the Wi-Fi; the server only relays
 *    the small connection messages (offer / answer / network candidates) through the
 *    existing sync channel.
 * 2. Backup: if no direct connection comes up within 10 s (venue Wi-Fi that blocks
 *    device-to-device traffic), the camera screen posts small JPEG frames to the server
 *    (~3 per second) and the mirror shows the newest one.
 */

export type MirrorStatus = 'off' | 'connecting' | 'live' | 'backup';
type Facing = 'front' | 'back';

// Public STUN server (Cloudflare) so devices behind a router can find each other.
const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const HELLO_EVERY_MS = 4000;
const BACKUP_AFTER_MS = 10000;
const BACKUP_FRAME_MS = 330;
const BACKUP_REQUEST_EVERY_MS = 15000;
const BACKUP_UPLOAD_WINDOW_MS = 30000;

interface MirrorCallbacks {
  /** Mirror side: a live remote stream arrived (or ended, null). */
  onRemoteStream: (stream: MediaStream | null, facing: Facing) => void;
  /** Mirror side: a backup still frame arrived. */
  onBackupFrame: (img: HTMLImageElement, facing: Facing) => void;
  onStatus: (status: MirrorStatus) => void;
  /** Camera side: the video element showing the local camera (for backup frames). */
  getLocalVideo: () => HTMLVideoElement | null;
}

export class CameraMirror {
  private role: 'camera' | 'viewer' | 'none' = 'none';
  private local: MediaStream | null = null;
  private facing: Facing = 'front';
  private status: MirrorStatus = 'off';

  // camera side: one connection per mirror screen
  private peers = new Map<string, RTCPeerConnection>();
  private peerPendingIce = new Map<string, RTCIceCandidateInit[]>();
  private backupUntil = 0;
  private backupTimer: ReturnType<typeof setInterval> | null = null;
  private backupBusy = false;

  // mirror side
  private viewerPc: RTCPeerConnection | null = null;
  private viewerPeerId: string | null = null;
  private pendingIce: RTCIceCandidateInit[] = [];
  private helloTimer: ReturnType<typeof setInterval> | null = null;
  private backupStartTimer: ReturnType<typeof setTimeout> | null = null;
  private backupRequestTimer: ReturnType<typeof setInterval> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private lastFrameAt = 0;
  private lastFrameUrl: string | null = null;

  constructor(private cb: MirrorCallbacks) {}

  // ---------------------------------------------------------------- camera side

  /** This screen has a running camera (or none: null). Mirrors get the new picture at once. */
  setCamera(stream: MediaStream | null, facing: Facing) {
    if (stream) {
      this.stopViewer();
      this.role = 'camera';
    } else if (this.role === 'camera') {
      this.role = 'none';
    }
    this.local = stream;
    this.facing = facing;
    // Re-offer to every mirror already connected, so they switch to the new camera
    const viewers = [...this.peers.keys()];
    for (const id of viewers) this.closePeer(id);
    if (stream) for (const id of viewers) this.offerTo(id);
    else this.stopBackupUpload();
  }

  private closePeer(id: string) {
    const pc = this.peers.get(id);
    if (pc) {
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.close();
    }
    this.peers.delete(id);
    this.peerPendingIce.delete(id);
  }

  private async offerTo(viewerId: string) {
    if (this.role !== 'camera' || !this.local) return;
    this.closePeer(viewerId);
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.peers.set(viewerId, pc);
    this.local.getVideoTracks().forEach((t) => pc.addTrack(t, this.local!));
    pc.onicecandidate = (e) => {
      if (e.candidate) broadcastDisplayMessage('RTC_ICE', { to: viewerId, rtc: { candidate: e.candidate.toJSON() } });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.closePeer(viewerId);
    };
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      broadcastDisplayMessage('RTC_OFFER', { to: viewerId, rtc: { sdp: pc.localDescription!.toJSON(), facing: this.facing } });
    } catch {
      this.closePeer(viewerId);
    }
  }

  private startBackupUpload() {
    this.backupUntil = Date.now() + BACKUP_UPLOAD_WINDOW_MS;
    if (this.backupTimer) return;
    const canvas = document.createElement('canvas');
    this.backupTimer = setInterval(() => {
      if (Date.now() > this.backupUntil || this.role !== 'camera') return this.stopBackupUpload();
      const video = this.cb.getLocalVideo();
      if (this.backupBusy || !video || video.readyState < 2 || !video.videoWidth) return;
      const scale = Math.min(1, 640 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
      this.backupBusy = true;
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            this.backupBusy = false;
            return;
          }
          fetch('/api/mirror/frame', {
            method: 'POST',
            headers: { 'Content-Type': 'image/jpeg', 'X-Facing': this.facing },
            body: blob
          })
            .catch(() => {})
            .finally(() => {
              this.backupBusy = false;
            });
        },
        'image/jpeg',
        0.6
      );
    }, BACKUP_FRAME_MS);
  }

  private stopBackupUpload() {
    if (this.backupTimer) clearInterval(this.backupTimer);
    this.backupTimer = null;
  }

  // ---------------------------------------------------------------- mirror side

  /** This screen is a mirror: find a camera screen and show its live picture. */
  startViewer() {
    if (this.role === 'viewer') return;
    this.setCamera(null, this.facing);
    this.role = 'viewer';
    this.setStatus('connecting');
    const hello = () => {
      if (this.status !== 'live') broadcastDisplayMessage('MIRROR_HELLO');
    };
    hello();
    this.helloTimer = setInterval(hello, HELLO_EVERY_MS);
    this.armBackup();
  }

  stopViewer() {
    if (this.role !== 'viewer') return;
    this.role = 'none';
    if (this.helloTimer) clearInterval(this.helloTimer);
    this.helloTimer = null;
    this.stopBackupView();
    this.resetViewerPc();
    this.setStatus('off');
  }

  private resetViewerPc() {
    if (this.viewerPc) {
      this.viewerPc.ontrack = null;
      this.viewerPc.onicecandidate = null;
      this.viewerPc.onconnectionstatechange = null;
      this.viewerPc.close();
    }
    this.viewerPc = null;
    this.viewerPeerId = null;
    this.pendingIce = [];
    this.cb.onRemoteStream(null, this.facing);
  }

  /** If no direct connection comes up in time, switch to backup frames through the server. */
  private armBackup() {
    if (this.backupStartTimer) clearTimeout(this.backupStartTimer);
    this.backupStartTimer = setTimeout(() => {
      if (this.role === 'viewer' && this.status !== 'live') this.startBackupView();
    }, BACKUP_AFTER_MS);
  }

  private startBackupView() {
    if (this.pollTimer) return;
    this.setStatus('backup');
    const request = () => broadcastDisplayMessage('MIRROR_FALLBACK');
    request();
    this.backupRequestTimer = setInterval(request, BACKUP_REQUEST_EVERY_MS);
    let busy = false;
    this.pollTimer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const res = await fetch(`/api/mirror/frame?t=${Date.now()}`, { cache: 'no-store' });
        const at = Number(res.headers.get('X-Frame-At') || 0);
        if (res.status === 200 && at > this.lastFrameAt) {
          this.lastFrameAt = at;
          const facing = (res.headers.get('X-Facing') === 'back' ? 'back' : 'front') as Facing;
          const url = URL.createObjectURL(await res.blob());
          const img = new Image();
          img.onload = () => {
            this.cb.onBackupFrame(img, facing);
            if (this.lastFrameUrl) URL.revokeObjectURL(this.lastFrameUrl);
            this.lastFrameUrl = url;
          };
          img.src = url;
        }
      } catch {}
      busy = false;
    }, BACKUP_FRAME_MS);
  }

  private stopBackupView() {
    if (this.backupStartTimer) clearTimeout(this.backupStartTimer);
    if (this.backupRequestTimer) clearInterval(this.backupRequestTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.backupStartTimer = null;
    this.backupRequestTimer = null;
    this.pollTimer = null;
  }

  private async acceptOffer(fromId: string, sdp: RTCSessionDescriptionInit, facing: Facing) {
    // Stay with a working camera; a new offer from the same camera replaces the old one
    if (this.viewerPc && this.viewerPeerId !== fromId && this.viewerPc.connectionState === 'connected') return;
    this.resetViewerPc();
    this.facing = facing;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.viewerPc = pc;
    this.viewerPeerId = fromId;
    pc.ontrack = (e) => {
      this.cb.onRemoteStream(e.streams[0] ?? new MediaStream([e.track]), facing);
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) broadcastDisplayMessage('RTC_ICE', { to: fromId, rtc: { candidate: e.candidate.toJSON() } });
    };
    pc.onconnectionstatechange = () => {
      if (pc !== this.viewerPc) return;
      if (pc.connectionState === 'connected') {
        this.stopBackupView();
        this.setStatus('live');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        this.resetViewerPc();
        if (this.role === 'viewer') {
          this.setStatus('connecting');
          broadcastDisplayMessage('MIRROR_HELLO');
          this.armBackup();
        }
      }
    };
    try {
      await pc.setRemoteDescription(sdp);
      for (const c of this.pendingIce) await pc.addIceCandidate(c).catch(() => {});
      this.pendingIce = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      broadcastDisplayMessage('RTC_ANSWER', { to: fromId, rtc: { sdp: pc.localDescription!.toJSON() } });
    } catch {
      this.resetViewerPc();
    }
  }

  private setStatus(s: MirrorStatus) {
    if (this.status === s) return;
    this.status = s;
    this.cb.onStatus(s);
  }

  // ---------------------------------------------------------------- messages

  /** Feed every sync message here; returns true if it was a mirror message. */
  handleMessage(msg: DisplaySyncMessage): boolean {
    const p = msg.payload;
    const from = msg.sender || '';
    switch (msg.type) {
      case 'MIRROR_HELLO':
        if (this.role === 'camera' && this.local && from) this.offerTo(from);
        return true;
      case 'MIRROR_FALLBACK':
        if (this.role === 'camera' && this.local) this.startBackupUpload();
        return true;
      case 'RTC_OFFER':
        if (this.role === 'viewer' && p?.to === SYNC_SENDER_ID && p.rtc?.sdp) {
          this.acceptOffer(from, p.rtc.sdp, p.rtc.facing === 'back' ? 'back' : 'front');
        }
        return true;
      case 'RTC_ANSWER':
        if (this.role === 'camera' && p?.to === SYNC_SENDER_ID && p.rtc?.sdp) {
          const pc = this.peers.get(from);
          pc?.setRemoteDescription(p.rtc.sdp)
            .then(async () => {
              for (const c of this.peerPendingIce.get(from) ?? []) await pc.addIceCandidate(c).catch(() => {});
              this.peerPendingIce.delete(from);
            })
            .catch(() => this.closePeer(from));
        }
        return true;
      case 'RTC_ICE':
        if (p?.to !== SYNC_SENDER_ID || !p.rtc?.candidate) return true;
        if (this.role === 'camera') {
          const pc = this.peers.get(from);
          if (pc?.remoteDescription) pc.addIceCandidate(p.rtc.candidate).catch(() => {});
          else if (pc) this.peerPendingIce.set(from, [...(this.peerPendingIce.get(from) ?? []), p.rtc.candidate]);
        } else if (this.role === 'viewer' && from === this.viewerPeerId) {
          if (this.viewerPc?.remoteDescription) this.viewerPc.addIceCandidate(p.rtc.candidate).catch(() => {});
          else this.pendingIce.push(p.rtc.candidate);
        }
        return true;
      default:
        return false;
    }
  }

  dispose() {
    this.stopViewer();
    this.setCamera(null, this.facing);
    for (const id of [...this.peers.keys()]) this.closePeer(id);
  }
}
