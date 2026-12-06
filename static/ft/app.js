// Fast track live poll: participant app. Alpine.js, no build step.
const API = '/api/ft';
const YEAR = 60 * 60 * 24 * 7; // cookies live one week

function readCookie(name) {
  const hit = document.cookie.split('; ').find((c) => c.startsWith(name + '='));
  if (!hit) return '';
  try { return decodeURIComponent(hit.slice(name.length + 1)); } catch { return ''; }
}
function writeCookie(name, value, maxAge) {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure}`;
}
function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

document.addEventListener('alpine:init', () => {
  Alpine.data('ft', () => ({
    nick: '', uid: '', draftNick: '',
    question: null, open: false, mine: null, finished: false, ranking: null,
    text: '', picked: [], editing: false,
    sending: false, error: '', offline: false, timer: null,
    endsAt: null, total: null, skew: 0, left: null, ticker: null, // timer: server end time, server clock minus phone clock, ms left

    init() {
      this.nick = readCookie('ft_nick');
      this.uid = readCookie('ft_uid');
      if (this.loggedIn) this.start();
      document.addEventListener('visibilitychange', () => { if (!document.hidden && this.loggedIn) this.poll(); });
    },

    get loggedIn() { return Boolean(this.nick && /^[a-f0-9]{32}$/.test(this.uid)); },
    get tag() { return this.uid.slice(0, 4); },
    get view() {
      if (!this.loggedIn) return 'login';
      if (this.finished) return 'end';
      if (!this.question) return 'wait';
      if (this.mine !== null && !this.editing) return 'sent';
      return this.open ? 'question' : 'closed';
    },
    get canSend() {
      if (this.sending || !this.question) return false;
      if (this.question.type === 'open') return this.text.trim().length > 0;
      return this.picked.length >= 1;
    },
    get clock() {
      if (this.left === null) return '';
      const s = Math.ceil(this.left / 1000);
      return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    },
    get fill() {
      if (this.left === null || !this.total) return 0;
      return Math.min(1, Math.max(0, 1 - this.left / (this.total * 1000)));
    },
    tick() {
      this.left = this.endsAt === null ? null : Math.max(0, this.endsAt - (Date.now() + this.skew));
      // Time is up: show the closed screen at once, the next poll confirms it.
      if (this.left === 0 && this.open) { this.open = false; this.editing = false; }
    },
    get mineText() {
      if (this.mine === null || !this.question) return '';
      if (this.question.type === 'open') return this.mine;
      return [].concat(this.mine).map((i) => this.question.options[i]).join(', ');
    },

    login() {
      const nick = this.draftNick.replace(/\s+/g, ' ').trim().slice(0, 24);
      if (!nick) return;
      this.nick = nick;
      this.uid = this.uid && /^[a-f0-9]{32}$/.test(this.uid) ? this.uid : randomId();
      writeCookie('ft_nick', this.nick, YEAR);
      writeCookie('ft_uid', this.uid, YEAR);
      this.start();
    },
    logout() {
      writeCookie('ft_nick', '', 0);
      writeCookie('ft_uid', '', 0);
      clearInterval(this.timer); clearInterval(this.ticker);
      Object.assign(this, { endsAt: null, left: null, nick: '', uid: '', draftNick: '', question: null, mine: null, finished: false, ranking: null, text: '', picked: [], editing: false, error: '' });
    },

    start() {
      this.poll();
      clearInterval(this.timer);
      this.timer = setInterval(() => { if (!document.hidden) this.poll(); }, 3000);
      clearInterval(this.ticker);
      this.ticker = setInterval(() => this.tick(), 250);
    },
    async poll() {
      try {
        const res = await fetch(`${API}/state`, { credentials: 'same-origin', cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        const changed = (data.question?.id || null) !== (this.question?.id || null);
        if (changed) { this.text = ''; this.picked = []; this.editing = false; this.error = ''; }
        this.question = data.question;
        this.open = data.open;
        this.finished = Boolean(data.finished);
        this.ranking = data.ranking || null;
        this.endsAt = typeof data.endsAt === 'number' ? data.endsAt : null;
        this.total = data.total || null;
        if (typeof data.now === 'number') this.skew = data.now - Date.now();
        this.tick();
        if (!this.sending && !this.editing) this.mine = data.mine;
        this.offline = false;
      } catch { this.offline = true; }
    },

    toggle(i) {
      if (this.question.type === 'single') { this.picked = [i]; return; }
      if (this.picked.includes(i)) this.picked = this.picked.filter((x) => x !== i);
      else if (this.picked.length < this.question.max) this.picked = [...this.picked, i];
    },
    edit() {
      this.editing = true;
      this.error = '';
      if (this.question.type === 'open') this.text = this.mine || '';
      else this.picked = [].concat(this.mine);
    },
    async send() {
      if (!this.canSend) return;
      this.sending = true; this.error = '';
      const q = this.question;
      const value = q.type === 'open' ? this.text.trim() : q.type === 'single' ? this.picked[0] : this.picked;
      try {
        const res = await fetch(`${API}/answer`, {
          method: 'POST', credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ questionId: q.id, value }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) { this.logout(); return; }
        if (res.status === 409) { this.error = 'Pytanie jest już zamknięte.'; this.open = false; this.editing = false; return; }
        if (!res.ok) { this.error = 'Nie udało się wysłać. Spróbuj jeszcze raz.'; return; }
        this.mine = data.value; this.editing = false;
      } catch { this.error = 'Brak połączenia. Spróbuj jeszcze raz.'; }
      finally { this.sending = false; }
    },
  }));
});
