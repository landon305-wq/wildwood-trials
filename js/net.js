// Peer-to-peer private lobbies (WebRTC via PeerJS public broker). Host is authoritative.
const PREFIX = 'wwtrials-v1-';
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class Net {
  constructor() { this.peer = null; this.conns = new Map(); this.isHost = false; this.hostConn = null; this.handlers = {}; this.code = null; this.myPeerId = null; }
  on(type, fn) { this.handlers[type] = fn; }
  emit(type, msg, from) { const h = this.handlers[type]; if (h) h(msg, from); }
  get available() { return typeof window.Peer === 'function'; }

  // fixedCode: open a lobby under that exact id (quick-match slots); fails if it is taken
  host(fixedCode) {
    return new Promise((resolve, reject) => {
      if (!this.available) return reject(new Error('Networking library failed to load. Check your connection.'));
      const tryOpen = (attempt) => {
        const code = fixedCode || Array.from({ length: 5 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');
        const peer = new window.Peer(PREFIX + code, { debug: 0 });
        let done = false;
        peer.on('open', (id) => { done = true; this.peer = peer; this.isHost = true; this.code = code; this.myPeerId = id; resolve(code); });
        peer.on('connection', (conn) => this.accept(conn));
        peer.on('error', (e) => {
          if (!done && e.type === 'unavailable-id' && attempt < 4 && !fixedCode) { peer.destroy(); tryOpen(attempt + 1); return; }
          if (!done && fixedCode) { done = true; peer.destroy(); reject(new Error('taken')); return; }
          if (!done) reject(new Error(niceError(e))); else this.emit('_error', niceError(e));
        });
        peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { } });
      };
      tryOpen(0);
    });
  }
  accept(conn) {
    conn.on('open', () => { this.conns.set(conn.peer, conn); });
    conn.on('data', (d) => { if (d && d.type) this.emit(d.type, d, conn.peer); });
    conn.on('close', () => { this.conns.delete(conn.peer); this.emit('_leave', null, conn.peer); });
    conn.on('error', () => { this.conns.delete(conn.peer); this.emit('_leave', null, conn.peer); });
  }
  join(code, raw = false, wait = 12000) {
    return new Promise((resolve, reject) => {
      if (!this.available) return reject(new Error('Networking library failed to load. Check your connection.'));
      code = code.trim().toUpperCase();
      if (!raw && !/^[A-Z0-9]{5}$/.test(code)) return reject(new Error('Lobby codes are 5 letters/numbers.'));
      const peer = new window.Peer({ debug: 0 });
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; peer.destroy(); reject(new Error('Could not reach that lobby. Check the code and try again.')); } }, wait);
      peer.on('open', (id) => {
        this.peer = peer; this.myPeerId = id;
        const conn = peer.connect(PREFIX + code, { reliable: true });
        conn.on('open', () => { if (done) return; done = true; clearTimeout(timer); this.hostConn = conn; this.code = code; resolve(); });
        conn.on('data', (d) => { if (d && d.type) this.emit(d.type, d, 'host'); });
        conn.on('close', () => this.emit('_hostLeft'));
        conn.on('error', () => this.emit('_hostLeft'));
      });
      peer.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); try { peer.destroy(); } catch (x) { } reject(new Error(e.type === 'peer-unavailable' ? 'No lobby found with that code.' : niceError(e))); } });
    });
  }
  send(peerId, msg) { const c = this.conns.get(peerId); if (c && c.open) c.send(msg); }
  broadcast(msg, except) { for (const [id, c] of this.conns) if (id !== except && c.open) c.send(msg); }
  toHost(msg) { if (this.hostConn && this.hostConn.open) this.hostConn.send(msg); }
  close() {
    try { for (const c of this.conns.values()) c.close(); if (this.hostConn) this.hostConn.close(); if (this.peer) this.peer.destroy(); } catch (e) { }
    this.peer = null; this.conns.clear(); this.hostConn = null; this.isHost = false; this.code = null; this.handlers = {};
  }
}
function niceError(e) {
  const t = e && e.type;
  if (t === 'network' || t === 'server-error' || t === 'socket-error') return 'Could not reach the matchmaking server. Check your internet connection.';
  if (t === 'browser-incompatible') return 'Your browser does not support peer-to-peer connections.';
  return (e && e.message) || 'Connection error';
}
