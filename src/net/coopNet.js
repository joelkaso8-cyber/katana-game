import Peer from 'peerjs';

const ROOM_PREFIX = 'nk-coop-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeRoomCode() {
    let code = '';
    for (let i = 0; i < 4; i++) {
        code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    return code;
}

function friendlyError(err) {
    if (err.type === 'peer-unavailable') return 'Room not found. Check the code.';
    if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') return 'Cannot reach the connection server. Check internet.';
    return err.message || 'Connection error';
}

class CoopNet {
    constructor() {
        this.peer = null;
        this.conn = null;
        this.role = null; // 'host' | 'guest' | null
        this.roomCode = '';
        this.connected = false;
        this.remoteInput = { left: false, right: false, down: false, jump: false, slash: false, dash: false };
        this.handlers = {};
    }

    on(event, fn) {
        this.handlers[event] = fn;
    }

    emit(event, data) {
        if (this.handlers[event]) this.handlers[event](data);
    }

    host(retries = 3) {
        this.disconnect();
        this.role = 'host';
        this.roomCode = makeRoomCode();
        const peer = (this.peer = new Peer(ROOM_PREFIX + this.roomCode));
        const live = () => this.peer === peer; // events from a replaced peer are ignored

        peer.on('open', () => { if (live()) this.emit('ready', { code: this.roomCode }); });

        peer.on('connection', (conn) => {
            if (!live()) return;
            // A dead earlier attempt must not block a retry; a live partner does.
            if (this.conn && this.conn.open) { conn.close(); return; }
            this.attachConnection(conn);
        });

        peer.on('error', (err) => {
            if (!live()) return;
            if (err.type === 'unavailable-id' && retries > 0) { this.host(retries - 1); return; } // code taken: roll a new one
            this.emit('error', friendlyError(err));
        });

        return this.roomCode;
    }

    join(code) {
        this.disconnect();
        const clean = String(code || '').trim().toUpperCase().slice(0, 4);
        if (clean.length !== 4) {
            this.emit('error', 'Enter a 4-character code');
            return;
        }
        this.role = 'guest';
        this.roomCode = clean;
        const peer = (this.peer = new Peer());
        const live = () => this.peer === peer;
        // Signaling or the Host never answering must not stall the lobby forever.
        this.joinTimer = setTimeout(() => {
            if (live() && !this.connected) this.emit('error', 'No answer. Check the code and that the Host is waiting.');
        }, 12000);

        peer.on('open', () => {
            if (!live()) return;
            this.attachConnection(peer.connect(ROOM_PREFIX + clean, { reliable: true }));
        });

        peer.on('error', (err) => {
            if (live()) this.emit('error', friendlyError(err));
        });
    }

    attachConnection(conn) {
        this.conn = conn;
        conn.on('open', () => {
            if (this.conn !== conn) return;
            clearTimeout(this.joinTimer);
            this.connected = true;
            this.emit('connected', { role: this.role, code: this.roomCode });
        });

        conn.on('data', (msg) => {
            if (!msg || typeof msg !== 'object') return;
            if (msg.t === 'in' && this.role === 'host') {
                this.remoteInput = msg.d;
            } else if (msg.t === 'snap' && this.role === 'guest') {
                this.emit('snapshot', msg.d);
            } else if (msg.t === 'start') {
                this.emit('start', msg.d);
            } else if (msg.t === 'card' && this.role === 'guest') {
                this.emit('card', msg.d);
            } else if (msg.t === 'pick' && this.role === 'host') {
                this.emit('pick', msg.d);
            } else if (msg.t === 'rewind' && this.role === 'guest') {
                this.emit('rewind');
            }
        });

        conn.on('close', () => {
            if (this.conn !== conn) return; // an old or replaced link closing is not a disconnect
            this.connected = false;
            this.remoteInput = { left: false, right: false, down: false, jump: false, slash: false, dash: false };
            this.emit('disconnected');
        });
    }

    sendInput(inputState) {
        if (this.connected && this.role === 'guest' && this.conn) {
            this.conn.send({ t: 'in', d: inputState });
        }
    }

    sendSnapshot(snapshot) {
        if (this.connected && this.role === 'host' && this.conn) {
            this.conn.send({ t: 'snap', d: snapshot });
        }
    }

    sendStart(payload = {}) {
        if (this.connected && this.role === 'host' && this.conn) {
            this.conn.send({ t: 'start', d: payload });
        }
    }

    sendCard(card) {
        if (this.connected && this.role === 'host' && this.conn) this.conn.send({ t: 'card', d: card });
    }

    sendPick(id) {
        if (this.connected && this.role === 'guest' && this.conn) this.conn.send({ t: 'pick', d: id });
    }

    sendRewind() {
        if (this.connected && this.role === 'host' && this.conn) {
            this.conn.send({ t: 'rewind' });
        }
    }

    disconnect() {
        clearTimeout(this.joinTimer);
        if (this.conn) { try { this.conn.close(); } catch (_) {} }
        if (this.peer) { try { this.peer.destroy(); } catch (_) {} }
        this.conn = null;
        this.peer = null;
        this.role = null;
        this.roomCode = '';
        this.connected = false;
        this.remoteInput = { left: false, right: false, down: false, jump: false, slash: false, dash: false };
    }
}

export const coopNet = new CoopNet();