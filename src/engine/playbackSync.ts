import { SectionDmxAction, SlideCueAction, Song } from '../types/audio';

export const MAX_CONNECTED_PCS = 4;

export interface SyncPeerInfo {
  peerId: string;
  name: string;
  role: 'master' | 'receiver';
  shareCode: string;
  lastSeen: number;
  latencyMs: number;
  status: 'online' | 'reconnecting';
  transport: 'ws' | 'local';
}

export interface SyncTransportPayload {
  kind: 'transport';
  shareCode: string;
  senderId: string;
  timestamp: number;
  isPlaying: boolean;
  songId: string;
  songTitle: string;
  originalKey: string;
  transposeSemitones: number;
  bpm: number;
  currentBar: number;
  currentTime?: number;
  currentSection?: string;
  displayBar: number;
  displayBeat: number;
  activeSectionId: string | null;
  activeSectionLabel: string;
  vampMode: boolean;
  mdActive: boolean;
  songSnapshot?: Pick<
    Song,
    'id' | 'title' | 'originalKey' | 'transposeSemitones' | 'bpm' | 'totalBars' | 'sections' | 'lyrics' | 'stems'
  >;
}

export interface SyncControlEventPayload {
  kind: 'control_event';
  shareCode: string;
  senderId: string;
  timestamp: number;
  eventType: 'section' | 'dmx' | 'propresenter' | 'obs' | 'qlc';
  sectionLabel?: string;
  dmxAction?: SectionDmxAction;
  slideCue?: { slideIndex: number; playlistIndex?: number; action: SlideCueAction; label?: string };
  obsScene?: string;
  oscAddress?: string;
  oscValue?: number;
}

export interface SyncPresencePayload {
  kind: 'presence';
  action: 'master_online' | 'master_offline' | 'discover' | 'join_request' | 'join_accept' | 'join_full' | 'ping' | 'pong';
  shareCode: string;
  senderId: string;
  targetId?: string;
  peerName: string;
  role: 'master' | 'receiver';
  timestamp: number;
  pingSentAt?: number;
}

export type MdCommandAction =
  | 'repeat_chorus'
  | 'jump_bridge'
  | 'jump_section'
  | 'toggle_vamp'
  | 'play_pause'
  | 'seek_bar';

export interface SyncMdCommandPayload {
  kind: 'md_command';
  shareCode: string;
  senderId: string;
  timestamp: number;
  action: MdCommandAction;
  sectionId?: string;
  bar?: number;
}

export type SyncAnyPayload =
  | SyncTransportPayload
  | SyncControlEventPayload
  | SyncPresencePayload
  | SyncMdCommandPayload;

const CHANNEL_NAME = 'pulso_playback_sync_v2';
const STORAGE_HEARTBEAT_KEY = 'pulso_sync_heartbeat_v1';
const STORAGE_PRESENCE_KEY = 'pulso_sync_presence_v2';

/**
 * Multi-PC Master <-> up to 4 Receivers sync engine.
 * - Master presses "Empezar / Poner en Línea" to broadcast availability & accept up to 4 simultaneous PCs.
 * - Receivers press "Empezar / Buscar Master" to auto-discover online Masters and lock onto them.
 * - Persistent 1s heartbeat, RTT latency calculation, automatic reconnect with backoff,
 *   plus BroadcastChannel, localStorage cross-tab fallback, and optional LAN WebSocket relay.
 */
class PlaybackSyncEngine {
  private channel: BroadcastChannel | null = null;
  private ws: WebSocket | null = null;
  private wsUrl = '';
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private heartbeatTimer: number | null = null;
  private pruneTimer: number | null = null;

  private senderId = `pc-${Math.random().toString(36).slice(2, 8)}`;
  private localName = `PC-${Math.floor(100 + Math.random() * 899)}`;
  private activeShareCode = 'PULSO-LIVE';
  private masterOnline = false;
  private receiverSearching = false;
  private connectedMasterId: string | null = null;

  private discoveredMasters: Map<string, SyncPresencePayload & { lastSeen: number }> = new Map();
  private peers: Map<string, SyncPeerInfo> = new Map();

  private transportListeners: Set<(payload: SyncTransportPayload) => void> = new Set();
  private controlListeners: Set<(payload: SyncControlEventPayload) => void> = new Set();
  private mdCommandListeners: Set<(payload: SyncMdCommandPayload) => void> = new Set();
  private stateListeners: Set<() => void> = new Set();

  constructor() {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (event: MessageEvent<SyncAnyPayload>) => {
          this.dispatchIncoming(event.data);
        };
      } catch {
        this.channel = null;
      }
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if ((e.key !== STORAGE_HEARTBEAT_KEY && e.key !== STORAGE_PRESENCE_KEY) || !e.newValue) return;
        try {
          const data = JSON.parse(e.newValue) as SyncAnyPayload;
          this.dispatchIncoming(data);
        } catch {
          // ignore malformed sync heartbeat
        }
      });

      this.pruneTimer = window.setInterval(() => {
        this.pruneStalePeers();
      }, 2000);
    }
  }

  private notifyState() {
    this.stateListeners.forEach((cb) => cb());
  }

  private dispatchIncoming(data: SyncAnyPayload | undefined) {
    if (!data || data.senderId === this.senderId) return;
    if (data.kind === 'transport') {
      this.transportListeners.forEach((cb) => cb(data));
      return;
    }
    if (data.kind === 'control_event') {
      this.controlListeners.forEach((cb) => cb(data));
      return;
    }
    if (data.kind === 'md_command') {
      this.mdCommandListeners.forEach((cb) => cb(data));
      return;
    }
    if (data.kind === 'presence') {
      this.handlePresence(data);
    }
  }

  private handlePresence(msg: SyncPresencePayload) {
    const now = Date.now();
    const transport: 'ws' | 'local' = this.isWsConnected() ? 'ws' : 'local';

    if (msg.action === 'master_online') {
      this.discoveredMasters.set(msg.senderId, { ...msg, lastSeen: now });
      if (this.receiverSearching && !this.connectedMasterId) {
        this.requestJoinMaster(msg.senderId, msg.shareCode);
      }
      this.notifyState();
      return;
    }

    if (msg.action === 'master_offline') {
      this.discoveredMasters.delete(msg.senderId);
      if (this.connectedMasterId === msg.senderId) {
        this.connectedMasterId = null;
        this.peers.delete(msg.senderId);
      }
      this.notifyState();
      return;
    }

    if (msg.action === 'discover' && this.masterOnline) {
      this.sendPresence({
        action: 'master_online',
        targetId: msg.senderId,
        shareCode: this.activeShareCode,
        peerName: this.localName,
        role: 'master',
      });
      return;
    }

    if (msg.action === 'join_request' && this.masterOnline && msg.targetId === this.senderId) {
      const existing = this.peers.get(msg.senderId);
      // Total simultaneous PCs = 1 Master + up to 3 Receivers (or 4 total nodes)
      if (!existing && this.peers.size >= MAX_CONNECTED_PCS - 1) {
        this.sendPresence({
          action: 'join_full',
          targetId: msg.senderId,
          shareCode: this.activeShareCode,
          peerName: this.localName,
          role: 'master',
        });
        return;
      }
      this.peers.set(msg.senderId, {
        peerId: msg.senderId,
        name: msg.peerName,
        role: 'receiver',
        shareCode: msg.shareCode,
        lastSeen: now,
        latencyMs: existing?.latencyMs ?? 2,
        status: 'online',
        transport,
      });
      this.sendPresence({
        action: 'join_accept',
        targetId: msg.senderId,
        shareCode: this.activeShareCode,
        peerName: this.localName,
        role: 'master',
      });
      this.notifyState();
      return;
    }

    if (msg.action === 'join_accept' && msg.targetId === this.senderId) {
      this.connectedMasterId = msg.senderId;
      this.receiverSearching = false;
      this.peers.set(msg.senderId, {
        peerId: msg.senderId,
        name: msg.peerName,
        role: 'master',
        shareCode: msg.shareCode,
        lastSeen: now,
        latencyMs: 2,
        status: 'online',
        transport,
      });
      this.startHeartbeatLoop();
      this.notifyState();
      return;
    }

    if (msg.action === 'ping' && (msg.targetId === this.senderId || this.masterOnline)) {
      const existing = this.peers.get(msg.senderId);
      if (existing) {
        existing.lastSeen = now;
        existing.status = 'online';
      }
      this.sendPresence({
        action: 'pong',
        targetId: msg.senderId,
        shareCode: this.activeShareCode,
        peerName: this.localName,
        role: this.masterOnline ? 'master' : 'receiver',
        pingSentAt: msg.pingSentAt,
      });
      return;
    }

    if (msg.action === 'pong' && msg.targetId === this.senderId) {
      const rtt = msg.pingSentAt ? Math.max(1, now - msg.pingSentAt) : 2;
      const existing = this.peers.get(msg.senderId);
      if (existing) {
        existing.lastSeen = now;
        existing.latencyMs = rtt;
        existing.status = 'online';
        existing.transport = transport;
      } else {
        this.peers.set(msg.senderId, {
          peerId: msg.senderId,
          name: msg.peerName,
          role: msg.role,
          shareCode: msg.shareCode,
          lastSeen: now,
          latencyMs: rtt,
          status: 'online',
          transport,
        });
      }
      this.notifyState();
    }
  }

  private pruneStalePeers() {
    const now = Date.now();
    let changed = false;

    for (const [id, m] of this.discoveredMasters.entries()) {
      if (now - m.lastSeen > 8000) {
        this.discoveredMasters.delete(id);
        changed = true;
      }
    }

    for (const [id, p] of this.peers.entries()) {
      const age = now - p.lastSeen;
      if (age > 12000) {
        this.peers.delete(id);
        if (this.connectedMasterId === id) {
          this.connectedMasterId = null;
          if (!this.masterOnline) {
            this.receiverSearching = true;
          }
        }
        changed = true;
      } else if (age > 4500 && p.status !== 'reconnecting') {
        p.status = 'reconnecting';
        changed = true;
      }
    }

    if (changed) this.notifyState();
  }

  private sendPresence(partial: Omit<SyncPresencePayload, 'kind' | 'senderId' | 'timestamp'>) {
    const full: SyncPresencePayload = {
      ...partial,
      kind: 'presence',
      senderId: this.senderId,
      timestamp: Date.now(),
    };
    this.sendRaw(full);
    try {
      window.localStorage.setItem(STORAGE_PRESENCE_KEY, JSON.stringify(full));
    } catch {
      // ignore
    }
  }

  private startHeartbeatLoop() {
    if (this.heartbeatTimer) window.clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = window.setInterval(() => {
      if (this.masterOnline) {
        this.sendPresence({
          action: 'master_online',
          shareCode: this.activeShareCode,
          peerName: this.localName,
          role: 'master',
        });
        this.peers.forEach((peer) => {
          this.sendPresence({
            action: 'ping',
            targetId: peer.peerId,
            shareCode: this.activeShareCode,
            peerName: this.localName,
            role: 'master',
            pingSentAt: Date.now(),
          });
        });
      } else if (this.connectedMasterId) {
        this.sendPresence({
          action: 'ping',
          targetId: this.connectedMasterId,
          shareCode: this.activeShareCode,
          peerName: this.localName,
          role: 'receiver',
          pingSentAt: Date.now(),
        });
      } else if (this.receiverSearching) {
        this.sendPresence({
          action: 'discover',
          shareCode: this.activeShareCode,
          peerName: this.localName,
          role: 'receiver',
        });
      }
    }, 1000);
  }

  public getSenderId(): string {
    return this.senderId;
  }

  public getLocalName(): string {
    return this.localName;
  }

  public setLocalName(name: string) {
    this.localName = name.trim() || this.localName;
    this.notifyState();
  }

  public isMasterOnline(): boolean {
    return this.masterOnline;
  }

  public isReceiverSearching(): boolean {
    return this.receiverSearching;
  }

  public getConnectedMasterId(): string | null {
    return this.connectedMasterId;
  }

  public getPeers(): SyncPeerInfo[] {
    return Array.from(this.peers.values());
  }

  public getDiscoveredMasters(): (SyncPresencePayload & { lastSeen: number })[] {
    return Array.from(this.discoveredMasters.values());
  }

  public startMasterOnline(shareCode: string) {
    this.activeShareCode = shareCode || 'PULSO-LIVE';
    this.masterOnline = true;
    this.receiverSearching = false;
    this.connectedMasterId = null;
    this.sendPresence({
      action: 'master_online',
      shareCode: this.activeShareCode,
      peerName: this.localName,
      role: 'master',
    });
    this.startHeartbeatLoop();
    this.notifyState();
  }

  public stopMasterOnline() {
    if (!this.masterOnline) return;
    this.masterOnline = false;
    this.sendPresence({
      action: 'master_offline',
      shareCode: this.activeShareCode,
      peerName: this.localName,
      role: 'master',
    });
    this.peers.clear();
    if (this.heartbeatTimer) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.notifyState();
  }

  public startReceiverSearch(shareCode: string) {
    this.activeShareCode = shareCode || 'PULSO-LIVE';
    this.masterOnline = false;
    this.receiverSearching = true;
    this.connectedMasterId = null;
    this.sendPresence({
      action: 'discover',
      shareCode: this.activeShareCode,
      peerName: this.localName,
      role: 'receiver',
    });
    this.startHeartbeatLoop();
    this.notifyState();
  }

  public stopReceiverSearch() {
    this.receiverSearching = false;
    this.connectedMasterId = null;
    this.peers.clear();
    if (this.heartbeatTimer && !this.masterOnline) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.notifyState();
  }

  public requestJoinMaster(masterId: string, shareCode: string) {
    this.activeShareCode = shareCode || 'PULSO-LIVE';
    this.sendPresence({
      action: 'join_request',
      targetId: masterId,
      shareCode: this.activeShareCode,
      peerName: this.localName,
      role: 'receiver',
    });
  }

  public disconnectPeer(peerId: string) {
    this.peers.delete(peerId);
    if (this.connectedMasterId === peerId) {
      this.connectedMasterId = null;
    }
    this.notifyState();
  }

  /** Connects optional LAN WebSocket relay with automatic exponential reconnect */
  public configureWsRelay(url: string) {
    const clean = url.trim();
    if (clean === this.wsUrl && this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    this.wsUrl = clean;
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempts = 0;
    this.openWsSocket();
  }

  private openWsSocket() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    this.ws = null;
    const clean = this.wsUrl;
    if (!clean || (!clean.startsWith('ws://') && !clean.startsWith('wss://'))) {
      this.notifyState();
      return;
    }
    try {
      const socket = new WebSocket(clean);
      socket.onopen = () => {
        this.reconnectAttempts = 0;
        if (this.masterOnline) {
          this.sendPresence({
            action: 'master_online',
            shareCode: this.activeShareCode,
            peerName: this.localName,
            role: 'master',
          });
        } else if (this.receiverSearching) {
          this.sendPresence({
            action: 'discover',
            shareCode: this.activeShareCode,
            peerName: this.localName,
            role: 'receiver',
          });
        }
        this.notifyState();
      };
      socket.onmessage = (ev) => {
        try {
          this.dispatchIncoming(JSON.parse(String(ev.data)) as SyncAnyPayload);
        } catch {
          // ignore
        }
      };
      socket.onclose = () => {
        this.notifyState();
        if (this.wsUrl && this.wsUrl === clean) {
          const delay = Math.min(8000, 1000 * Math.pow(1.6, this.reconnectAttempts++));
          this.reconnectTimer = window.setTimeout(() => this.openWsSocket(), delay);
        }
      };
      socket.onerror = () => {
        try {
          socket.close();
        } catch {
          // ignore
        }
      };
      this.ws = socket;
    } catch {
      this.ws = null;
    }
  }

  public isWsConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private sendRaw(full: SyncAnyPayload) {
    try {
      this.channel?.postMessage(full);
    } catch {
      // ignore
    }
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(full));
      } catch {
        // ignore
      }
    }
  }

  public broadcast(payload: Omit<SyncTransportPayload, 'kind' | 'senderId' | 'timestamp'>) {
    const full: SyncTransportPayload = {
      ...payload,
      kind: 'transport',
      senderId: this.senderId,
      timestamp: Date.now(),
    };
    this.sendRaw(full);
    try {
      window.localStorage.setItem(STORAGE_HEARTBEAT_KEY, JSON.stringify(full));
    } catch {
      // ignore quota error
    }
  }

  public broadcastControlEvent(
    payload: Omit<SyncControlEventPayload, 'kind' | 'senderId' | 'timestamp'>
  ) {
    const full: SyncControlEventPayload = {
      ...payload,
      kind: 'control_event',
      senderId: this.senderId,
      timestamp: Date.now(),
    };
    this.sendRaw(full);
  }

  public readLastHeartbeat(): SyncTransportPayload | null {
    try {
      const raw = window.localStorage.getItem(STORAGE_HEARTBEAT_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as SyncTransportPayload;
    } catch {
      return null;
    }
  }

  public subscribe(cb: (payload: SyncTransportPayload) => void): () => void {
    this.transportListeners.add(cb);
    return () => {
      this.transportListeners.delete(cb);
    };
  }

  public subscribeControlEvents(cb: (payload: SyncControlEventPayload) => void): () => void {
    this.controlListeners.add(cb);
    return () => {
      this.controlListeners.delete(cb);
    };
  }

  public broadcastMdCommand(
    action: MdCommandAction,
    opts?: { sectionId?: string; bar?: number; shareCode?: string }
  ) {
    const full: SyncMdCommandPayload = {
      kind: 'md_command',
      shareCode: opts?.shareCode || this.activeShareCode,
      senderId: this.senderId,
      timestamp: Date.now(),
      action,
      sectionId: opts?.sectionId,
      bar: opts?.bar,
    };
    this.sendRaw(full);
    try {
      window.localStorage.setItem(STORAGE_PRESENCE_KEY, JSON.stringify(full));
    } catch {
      // ignore
    }
  }

  public subscribeMdCommands(cb: (payload: SyncMdCommandPayload) => void): () => void {
    this.mdCommandListeners.add(cb);
    return () => {
      this.mdCommandListeners.delete(cb);
    };
  }

  public subscribeState(cb: () => void): () => void {
    this.stateListeners.add(cb);
    return () => {
      this.stateListeners.delete(cb);
    };
  }
}

export const playbackSync = new PlaybackSyncEngine();
