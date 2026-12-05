// Fast track live poll: presenter panel. The key stays in this browser tab only.
document.addEventListener('alpine:init', () => {
  Alpine.data('panel', () => ({
    key: sessionStorage.getItem('ft_key') || '', draft: '',
    data: null, raw: null, error: '', needsInit: false, timer: null,

    init() { if (this.key) this.start(); },
    save() { this.key = this.draft.trim(); sessionStorage.setItem('ft_key', this.key); this.draft = ''; this.start(); },
    forget() { sessionStorage.removeItem('ft_key'); clearInterval(this.timer); Object.assign(this, { key: '', data: null, raw: null, error: '' }); },
    start() { this.load(); clearInterval(this.timer); this.timer = setInterval(() => { if (!document.hidden) this.load(); }, 3000); },

    async call(path, options = {}) {
      const res = await fetch(`/api/ft/${path}`, { ...options, cache: 'no-store', headers: { 'x-ft-key': this.key, 'content-type': 'application/json' } });
      const body = await res.json().catch(() => ({}));
      return { res, body };
    },
    async load() {
      try {
        const { res, body } = await this.call('admin');
        if (res.status === 403) { this.error = 'Zły klucz.'; this.data = null; return; }
        if (res.status === 409) { this.needsInit = true; this.error = 'Baza jest pusta.'; return; }
        if (!res.ok) { this.error = 'Błąd ' + res.status; return; }
        this.data = body; this.error = ''; this.needsInit = false;
        const r = await this.call('results');
        this.raw = r.res.ok && r.body.question ? r.body : null;
      } catch { this.error = 'Brak połączenia.'; }
    },
    async act(payload) {
      const { res, body } = await this.call('admin', { method: 'POST', body: JSON.stringify(payload) });
      if (!res.ok) { this.error = body.error || 'Błąd ' + res.status; return; }
      this.data = body; this.error = ''; this.needsInit = false;
      this.load();
    },
  }));
});
