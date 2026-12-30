// Live sync of one organisation between browsers.
//
// The protocol is small because the CRDT does the hard work:
// - when a peer connects, both sides send `hello` with their org id and version;
// - each side answers a `hello` with the updates the other is missing;
// - every local change and merged file is broadcast as an `update`;
// - `presence` carries display name, colour and current selection (never stored).
// Updates can arrive in any order or twice; Loro handles both.

import type { TreeID } from "loro-crdt";
import type { OrgDoc } from "../model/org";

// Type aliases (not interfaces) so they count as JSON for the transport.
export type Hello = {
  orgId: string;
  version: string; // base64 of Loro's encoded version vector
};

export type Presence = {
  name: string;
  selectedId: TreeID | null;
};

export interface Channel<T> {
  send(data: T, to?: string): void;
  on(handler: (data: T, from: string) => void): void;
}

/** What a session needs from the network; see trystero.ts for the real one. */
export interface Transport {
  hello: Channel<Hello>;
  update: Channel<Uint8Array>;
  presence: Channel<Presence>;
  onPeerJoin(handler: (peerId: string) => void): void;
  onPeerLeave(handler: (peerId: string) => void): void;
  leave(): void;
}

export interface Peer {
  id: string;
  name: string;
  colour: string;
  selectedId: TreeID | null;
  /** Set once we have received this peer's state. */
  synced: boolean;
}

// Muted ink colours that read well on white next to the terracotta accent.
const PEER_COLOURS = ["#2f6690", "#5a7d2a", "#7b4f9d", "#a07a00", "#1f7a74", "#9c3d54", "#5c5c5c"];

function peerColour(peerId: string): string {
  let h = 0;
  for (const c of peerId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PEER_COLOURS[h % PEER_COLOURS.length];
}

const newPeer = (id: string): Peer => ({ id, name: "", colour: peerColour(id), selectedId: null, synced: false });

/** Problems shown to the user; translated by the UI. */
export type SessionError = "otherOrg" | null;

export class SyncSession {
  private org: OrgDoc;
  private transport: Transport;
  private me: Presence;
  private peers = new Map<string, Peer>();
  private rejected = new Set<string>();
  private listeners = new Set<() => void>();
  private stopLocal: () => void;
  private snapshot: { peers: Peer[]; error: SessionError } = { peers: [], error: null };
  private error: SessionError = null;

  constructor(org: OrgDoc, transport: Transport, name: string) {
    this.org = org;
    this.transport = transport;
    this.me = { name, selectedId: null };

    transport.onPeerJoin((id) => {
      this.peers.set(id, newPeer(id));
      transport.hello.send(this.hello(), id);
      transport.presence.send(this.me, id);
      this.emit();
    });

    transport.onPeerLeave((id) => {
      this.peers.delete(id);
      this.rejected.delete(id);
      this.emit();
    });

    transport.hello.on((msg, from) => {
      if (msg.orgId && this.org.id && msg.orgId !== this.org.id) {
        // Same link, different organisation: never mix documents.
        this.rejected.add(from);
        this.error = "otherOrg";
        this.emit();
        return;
      }
      if (this.org.ready) transport.update.send(this.org.updatesSince(fromBase64(msg.version)), from);
    });

    transport.update.on((bytes, from) => {
      if (this.rejected.has(from)) return;
      this.org.applyRemote(bytes);
      const peer = this.peers.get(from);
      if (peer && !peer.synced) {
        peer.synced = true;
        this.emit();
      }
    });

    transport.presence.on((p, from) => {
      const peer = this.peers.get(from) ?? newPeer(from);
      this.peers.set(from, { ...peer, name: p.name, selectedId: p.selectedId });
      this.emit();
    });

    this.stopLocal = org.onOutgoing((bytes) => transport.update.send(bytes));
  }

  get state() {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setName(name: string) {
    if (name === this.me.name) return;
    this.me = { ...this.me, name };
    this.transport.presence.send(this.me);
  }

  setSelection(selectedId: TreeID | null) {
    if (selectedId === this.me.selectedId) return;
    this.me = { ...this.me, selectedId };
    this.transport.presence.send(this.me);
  }

  leave() {
    this.stopLocal();
    this.transport.leave();
    this.peers.clear();
    this.emit();
  }

  private hello(): Hello {
    return { orgId: this.org.id, version: toBase64(this.org.versionBytes()) };
  }

  private emit() {
    this.snapshot = { peers: [...this.peers.values()], error: this.error };
    this.listeners.forEach((l) => l());
  }
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
