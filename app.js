/*! Notenheft 7.8 – Stundenplan, Termine & mündliche Noten, Ende-zu-Ende-verschlüsselt. MIT-Lizenz. */
'use strict';
(() => {
  const APP_VERSION = '7.10.2';
  const LS_VAULT = 'notenheft.vault.v1';
  const LS_UI = 'notenheft.ui.v2';
  const LS_PASSKEY = 'notenheft.passkey.v1';
  const KDF_ITER = 600000;
  const GRADES = [1, 2, 3, 4, 5, 6];
  const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const WD_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
  const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const COLORS = ['#5b5bd6', '#0e9f8e', '#e8772e', '#d6409f', '#2f7fd9', '#3e9b4f', '#8e4ec6', '#c98b1a', '#d9463b', '#607089'];
  const EXAM_KINDS = ['Klausur', 'Klassenarbeit', 'Test', 'Vokabeltest', 'Mündliche Prüfung', 'Sonstiges'];
  const DEFAULT_PERIODS = [
    ['08:00', '08:45'], ['08:45', '09:30'], ['09:50', '10:35'], ['10:35', '11:20'], ['11:40', '12:25'],
    ['12:30', '13:15'], ['13:35', '14:20'], ['14:20', '15:05'], ['15:10', '15:55'], ['15:55', '16:40']
  ].map(([start, end]) => ({ start, end }));
  // Abweichendes Raster je Wochentag (1 = Mo): dienstags 8–9 Uhr Gottesdienst, danach verschoben
  const DEFAULT_PERIODS_WD = { 2: [
    ['08:00', '09:00'], ['09:00', '09:45'], ['09:45', '10:30'], ['10:45', '11:30'], ['11:30', '12:15'],
    ['12:30', '13:15'], ['13:20', '14:05'], ['14:20', '15:05'], ['15:10', '15:55'], ['15:55', '16:40']
  ].map(([start, end]) => ({ start, end })) };
  // Notenraster (universitäre Rundung): Bezeichnung ↔ Zahlenwert
  const GRID = [['1+', 0.7], ['1', 1.0], ['1-', 1.3], ['2+', 1.7], ['2', 2.0], ['2-', 2.3], ['3+', 2.7], ['3', 3.0], ['3-', 3.3],
    ['4+', 3.7], ['4', 4.0], ['4-', 4.3], ['5+', 4.7], ['5', 5.0], ['5-', 5.3], ['6', 6.0]];
  const LEVELS = [['SI', 'Sekundarstufe I'], ['EF', 'EF'], ['Q1', 'Q1'], ['Q2', 'Q2']];

  /* =====================================================================
     Hilfsfunktionen
     ===================================================================== */
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), x => x.toString(16).padStart(2, '0')).join('');
  const now = () => Date.now();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  const sum = a => a.reduce((s, x) => s + x, 0);
  const fmtNum = (n, d = 2) => (n == null || isNaN(n)) ? '–' : n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  const collator = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
  const groupBy = (arr, key) => {
    const fn = typeof key === 'function' ? key : x => x[key];
    const m = new Map();
    for (const x of arr) { const k = fn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
    return m;
  };
  const hash = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  // Datum (lokal, ISO-Strings JJJJ-MM-TT)
  const pad = n => String(n).padStart(2, '0');
  const toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
  const addDaysISO = (iso, n) => toISO(addDays(parseISO(iso), n));
  const todayISO = () => toISO(new Date());
  const mondayOf = d => addDays(d, -((d.getDay() + 6) % 7));
  const wdOf = iso => (parseISO(iso).getDay() + 6) % 7; // 0 = Montag
  const diffDays = (a, b) => Math.round((parseISO(b) - parseISO(a)) / 86400000);
  const isoWeek = d => {
    const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = x.getUTCDay() || 7;
    x.setUTCDate(x.getUTCDate() + 4 - day);
    const y0 = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
    return Math.ceil(((x - y0) / 86400000 + 1) / 7);
  };
  const fmtDate = (d, withYear = false) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${withYear ? d.getFullYear() : ''}`;
  const fmtISO = (iso, withYear = false) => fmtDate(parseISO(iso), withYear);
  const fmtLong = iso => { const d = parseISO(iso); return `${WD_LONG[wdOf(iso)]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}`; };
  const fmtShort = iso => `${WD[wdOf(iso)]}, ${fmtISO(iso)}`;
  const weekKey = iso => toISO(mondayOf(parseISO(iso)));
  const timeToMin = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
  const minToTime = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
  const tsOf = (iso, time) => parseISO(iso).getTime() + timeToMin(time) * 60000;
  const relDays = n => n === 0 ? 'heute' : n === 1 ? 'morgen' : n === -1 ? 'gestern' : n > 0 ? `in ${n} Tagen` : `vor ${-n} Tagen`;

  // Base64
  const bytesToB64 = bytes => {
    bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const b64ToBytes = b64 => {
    const s = atob(b64.replace(/\s/g, ''));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  };
  const b64url = bytes => bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64url = s => b64ToBytes(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const utf8 = s => new TextEncoder().encode(s);
  const unutf8 = b => new TextDecoder().decode(b);

  async function gzip(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function gunzip(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /* =====================================================================
     Verschlüsselung: AES-256-GCM, Schlüssel per PBKDF2-SHA256 aus dem Passwort
     ===================================================================== */
  const Vault = {
    password: null,
    salt: null,
    keys: new Map(),
    newSalt() { return bytesToB64(crypto.getRandomValues(new Uint8Array(16))); },
    async key(saltB64, iter, password) {
      const cacheable = password === this.password;
      const ck = saltB64 + ':' + iter;
      if (cacheable && this.keys.has(ck)) return this.keys.get(ck);
      const base = await crypto.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: b64ToBytes(saltB64), iterations: iter, hash: 'SHA-256' },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      if (cacheable) this.keys.set(ck, key);
      return key;
    },
    async encrypt(obj, password = this.password, salt = this.salt) {
      let bytes = utf8(JSON.stringify(obj));
      let z = null;
      const gz = await gzip(bytes);
      if (gz) { bytes = gz; z = 'gzip'; }
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await this.key(salt, KDF_ITER, password);
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
      return { format: 'notenheft', v: 1, kdf: 'PBKDF2-SHA256', iter: KDF_ITER, salt, iv: bytesToB64(iv), z, ct: bytesToB64(ct) };
    },
    async decrypt(blob, password = this.password) {
      if (!blob || blob.format !== 'notenheft' || !blob.ct) { const e = new Error('Keine gültige Notenheft-Datei.'); e.code = 'FORMAT'; throw e; }
      const key = await this.key(blob.salt, blob.iter, password);
      let bytes;
      try {
        bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(blob.iv) }, key, b64ToBytes(blob.ct)));
      } catch {
        const e = new Error('Falsches Passwort.'); e.code = 'WRONG_PW'; throw e;
      }
      if (blob.z === 'gzip') bytes = await gunzip(bytes);
      return JSON.parse(unutf8(bytes));
    },
    clear() { this.password = null; this.salt = null; this.keys.clear(); }
  };

  /* =====================================================================
     Face ID / Windows Hello: Passkey mit PRF-Erweiterung
     Der Passkey liefert einen geräteeigenen Schlüssel, mit dem das Passwort
     lokal verschlüsselt abgelegt wird. Ohne Face ID bleibt es unlesbar.
     ===================================================================== */
  const Passkey = {
    available() { return !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create); },
    rec() { try { return JSON.parse(localStorage.getItem(LS_PASSKEY) || 'null'); } catch { return null; } },
    label() { return isIOS() ? 'Face ID' : /Windows/.test(navigator.userAgent) ? 'Windows Hello' : 'Passkey'; },
    noPrf() { const e = new Error(`Dieses Gerät bzw. dieser Browser unterstützt das Entsperren per ${this.label()} noch nicht (PRF-Erweiterung fehlt).`); e.code = 'NOPRF'; return e; },
    async wrapKey(prfOut) {
      const base = await crypto.subtle.importKey('raw', prfOut, 'HKDF', false, ['deriveKey']);
      return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: utf8('notenheft-passkey-v1'), info: utf8('password-wrap') },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    },
    async evalPrf(credIdB64, saltB64) {
      const a = await navigator.credentials.get({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          allowCredentials: [{ type: 'public-key', id: b64ToBytes(credIdB64) }],
          userVerification: 'required', timeout: 60000,
          extensions: { prf: { eval: { first: b64ToBytes(saltB64) } } }
        }
      });
      const r = a && a.getClientExtensionResults && a.getClientExtensionResults().prf?.results?.first;
      if (!r) throw this.noPrf();
      return r;
    },
    async enroll(password) {
      if (!this.available()) throw this.noPrf();
      const salt = crypto.getRandomValues(new Uint8Array(32));
      const cred = await navigator.credentials.create({
        publicKey: {
          rp: { name: 'Notenheft' },
          user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Notenheft', displayName: 'Notenheft' },
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
          attestation: 'none', timeout: 60000,
          extensions: { prf: { eval: { first: salt } } }
        }
      });
      const ext = (cred.getClientExtensionResults && cred.getClientExtensionResults()) || {};
      if (!ext.prf || ext.prf.enabled === false) throw this.noPrf();
      const credId = bytesToB64(new Uint8Array(cred.rawId));
      const saltB64 = bytesToB64(salt);
      const out = ext.prf.results?.first || await this.evalPrf(credId, saltB64);
      const key = await this.wrapKey(out);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8(password)));
      localStorage.setItem(LS_PASSKEY, JSON.stringify({ credId, salt: saltB64, iv: bytesToB64(iv), ct: bytesToB64(ct), created: now() }));
    },
    async unlock() {
      const r = this.rec();
      if (!r) throw new Error('Kein Passkey eingerichtet.');
      const out = await this.evalPrf(r.credId, r.salt);
      const key = await this.wrapKey(out);
      try { return unutf8(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(r.iv) }, key, b64ToBytes(r.ct))); }
      catch { throw new Error('Der gespeicherte Schlüssel passt nicht mehr. Bitte mit Passwort entsperren.'); }
    },
    remove() { try { localStorage.removeItem(LS_PASSKEY); } catch { /* egal */ } }
  };

  /* =====================================================================
     Zustand & Datenmodell
     ===================================================================== */
  const freshSync = () => ({ state: 'idle', msg: '', last: 0, timer: null, running: false, again: false, promise: null, repoOk: false });
  const S = {
    data: null, device: null,
    view: 'heute',
    heuteDate: null,
    ckDate: null, // Cockpit: angezeigter Tag (null = heute)
    planWeek: toISO(mondayOf(new Date())),
    notenTab: 'erfassen',
    classId: null,
    weekStart: toISO(mondayOf(new Date())),
    day: null, mode: 'liste', cardIdx: 0, onlyMissing: false, nameSort: 'nach', autoNext: true, kidQ: '', cardStay: null,
    ovRange: 'hj', ovFrom: null, ovTo: null, ovSort: 'name', ovTab: 'tabelle',
    detailStudent: null,
    courseId: null, courseTab: 'ueberblick',
    assessId: null, vIdx: 0, vHalf: false, vMode: 'karte', zTerm: null, sqTerm: null, zTab: 'noten', chartRange: 'sj', detailFrom: null,
    setupMode: 'new',
    sync: freshSync(),
    lastActivity: now(), hiddenAt: null
  };

  const MAPS = ['classes', 'students', 'entries', 'events', 'holidays', 'assessments', 'results', 'overrides', 'warnings', 'obs', 'reminders', 'todos', 'kmkeys', 'calendars', 'prefs', 'mehrarbeit', 'wiedervorlagen', 'calrem'];
  const NT = { muendlich: 'erfassen', tests: 'leistungen', uebersicht: 'uebersicht', zeugnis: 'zeugnis', gewichtung: 'gewichtung' };
  const NT_REV = { erfassen: 'muendlich', leistungen: 'tests', uebersicht: 'uebersicht', zeugnis: 'zeugnis', gewichtung: 'gewichtung' };
  Object.defineProperty(S, 'notenTab', { configurable: true, enumerable: true, get() { return NT[S.courseTab] || 'erfassen'; }, set(v) { S.courseTab = NT_REV[v] || 'muendlich'; } });
  Object.assign(S, { weekMode: 'grid', tFilter: 'alle', tPast: false, jRange: 'block', jCourse: null });
  const emptyData = () => {
    const d = { schema: 3, settings: { weighting: 'note', periods: DEFAULT_PERIODS.map(p => ({ ...p })), planStart: null, terms: {}, updatedAt: 0 } };
    for (const k of MAPS) d[k] = {};
    return d;
  };
  const defaultDevice = () => ({ gh: null, lockMinutes: 10, oldPw: null, names: {} });
  function normalizeData(d) {
    const e = emptyData();
    d = d || {};
    const settings = Object.assign(e.settings, d.settings || {});
    if (!Array.isArray(settings.periods) || !settings.periods.length) settings.periods = e.settings.periods;
    if (!settings.terms) settings.terms = {};
    const out = { schema: 3, settings };
    for (const k of MAPS) out[k] = d[k] || {};
    return out;
  }

  /* =====================================================================
     Pseudonymisierung: Klarnamen liegen nur lokal (S.device.names).
     Synchronisiert und online gespeichert werden nur zufällige Kürzel.
     Der Anzeigename s.name ist eine nicht-enumerierbare Eigenschaft und
     landet deshalb nie in JSON (Sync, lokale Daten, Sicherung der Daten).
     ===================================================================== */
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function newCode(used) {
    for (;;) {
      const b = crypto.getRandomValues(new Uint8Array(5));
      const c = Array.from(b, x => CODE_CHARS[x % CODE_CHARS.length]).join('');
      if (!used.has(c)) { used.add(c); return c; }
    }
  }
  const usedCodes = d => new Set(Object.values(d.students || {}).map(x => x.code).filter(Boolean));
  const setStudentName = (st, name) => Object.defineProperty(st, 'name', { value: name, enumerable: false, writable: true, configurable: true });
  function hydrateNames() {
    if (!S.data || !S.device) return;
    const names = S.device.names || (S.device.names = {});
    for (const st of Object.values(S.data.students)) if (!st.deleted) setStudentName(st, names[st.id] || st.code || '???');
  }
  function migrateNames(d = S.data) { // Altbestand: Klarnamen aus den Daten in die lokale Liste verschieben, Kürzel vergeben
    const names = S.device.names || (S.device.names = {});
    const used = usedCodes(d);
    let n = 0;
    for (const st of Object.values(d.students)) {
      if (st.deleted) continue;
      let ch = false;
      if (Object.prototype.propertyIsEnumerable.call(st, 'name')) { if (st.name) names[st.id] = st.name; delete st.name; ch = true; }
      if (!st.code) { st.code = newCode(used); ch = true; }
      if (ch) { st.updatedAt = now(); n++; }
    }
    return n;
  }
  const adoptData = () => { const n = migrateNames(S.data); hydrateNames(); return n; };
  const missingNames = () => live(S.data.students).filter(st => !(S.device.names || {})[st.id]).length;
  const hasLocalName = st => !!(S.device.names || {})[st.id];
  const fullKidName = r => `${r.first} ${r.last}`.trim().slice(0, 80);
  // Kinder mit abgekürztem Nachnamen („Anna M.“), solange die Kürzel-Tabelle auf diesem Gerät noch nicht gelesen wurde
  const kurzeNamen = () => S.device.kzVoll ? 0 : live(S.data.students).filter(s => s.km && /\s\p{L}\.$/u.test((S.device.names || {})[s.id] || '')).length;

  const live = obj => Object.values(obj || {}).filter(x => !x.deleted);
  const classesSorted = () => live(S.data.classes).sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.subject || '', b.subject || ''));
  const nameKey = n => { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? p[p.length - 1] + ' ' + p.slice(0, -1).join(' ') : (p[0] || ''); };
  const byLastName = (a, b) => collator.compare(nameKey(a), nameKey(b));
  // Reihenfolge: wie in der Kürzel-Tabelle (pos = Zeile, nur eine Zahl, kein Name); Kinder ohne pos danach nach Nachname
  const byListPos = (a, b) => (a.pos > 0 ? 0 : 1) - (b.pos > 0 ? 0 : 1) || (a.pos > 0 && b.pos > 0 ? a.pos - b.pos : 0) || byLastName(a.name, b.name);
  const studentsOf = cid => live(S.data.students).filter(s => s.classId === cid).sort(byListPos);
  // Beim Eintragen umschaltbar: Nachname oder Vorname – nur Anzeige, gilt je Gerät.
  // Bei gleichem (abgekürztem) Nachnamen entscheidet die Reihenfolge aus Kurs → Kinder (Verschieben bzw. Kürzel-Tabelle).
  const NAME_SORTS = [['nach', 'Nachname'], ['vor', 'Vorname']];
  const firstKey = n => String(n || '').trim();
  function entryOrder(list) {
    const ln = n => { const p = String(n || '').trim().split(/\s+/); return (p.length > 1 ? p[p.length - 1] : p[0] || '').replace(/\.$/, ''); };
    if (S.nameSort === 'vor') return list.slice().sort((a, b) => collator.compare(firstKey(a.name), firstKey(b.name)) || byListPos(a, b));
    // Nachname: bei Abkürzungen („H.“) zählt nur, was dasteht – Gleichstand löst die Kursreihenfolge
    return list.slice().sort((a, b) => { const x = ln(a.name), y = ln(b.name), k = Math.min(x.length, y.length);
      return collator.compare(x.slice(0, k), y.slice(0, k)) || byListPos(a, b); });
  }
  const entryStudents = cid => entryOrder(studentsOf(cid));
  // Präsentationen gelten nur für die ausgewählten Kinder (a.kids), alle anderen Leistungen für den ganzen Kurs
  const isPraes = a => !!a && a.type === 'praesentation';
  const hasKid = (a, sid) => !isPraes(a) || !Array.isArray(a.kids) || a.kids.includes(sid);
  const assessStudents = a => entryStudents(a.classId).filter(s => hasKid(a, s.id));
  const sortSeg = () => `<div class="seg sortseg" role="group" aria-label="Reihenfolge der Kinder"><span class="sortlbl">Sortieren</span>${NAME_SORTS.map(([k, l]) => `<button type="button" data-action="nameSort" data-k="${k}" class="${(S.nameSort === 'vor' ? 'vor' : 'nach') === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  // Kindersuche (mündliche Noten): passt, wenn jedes Suchwort am Anfang eines Namensteils steht
  const kidMatch = (s, q) => { const w = normName(s.name).split(' '); return normName(q).split(' ').filter(Boolean).every(t => w.some(x => x.startsWith(t))); };
  // Wo wird gerade eingetragen? Liefert die Kinder in Eintragereihenfolge und ob eine Karte (statt Liste) zu sehen ist.
  function kidCtx() {
    if (!S.data || S.view !== 'kurse') return null;
    if (S.courseTab === 'muendlich') { const c = ensureClass(); return c && { key: 'm|' + c.id, students: entryStudents(c.id), card: S.mode === 'karte' }; }
    if (S.courseTab === 'tests' && S.assessId) {
      const a = S.data.assessments[S.assessId]; if (!a || a.deleted) return null;
      return { key: 't|' + a.id, students: assessStudents(a), card: a.type === 'vokabel' && S.vMode !== 'liste', a };
    }
    if (S.courseTab === 'zeugnis') { const c = ensureClass(); return c && { key: 'z|' + c.id + '|' + S.zTab, students: entryStudents(c.id), card: false }; }
    if (S.courseTab === 'tests' || S.courseTab === 'uebersicht') { const c = ensureClass(); return c && { key: S.courseTab + '|' + c.id, students: entryStudents(c.id), card: false }; }
    return null;
  }
  const kidSearchBox = (students, card) => `<div class="ksearch">${icon('search')}<input type="search" id="ksq" value="${esc(S.kidQ || '')}" placeholder="Kind suchen …" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" aria-label="Kind suchen">
      <div id="ksq-res" class="ksq-res" role="listbox">${card ? kidHits(students) : ''}</div></div>`;
  const kidBar = (students, card, extra = '') => `<div class="kidbar">${kidSearchBox(students, card)}${sortSeg()}${extra}</div>`;
  function applyKidFilter() { // Listen/Tabellen: Zeilen mit data-kid ausblenden, die nicht passen
    const q = (S.kidQ || '').trim(), byId = new Map((kidCtx()?.students || []).map(s => [s.id, s]));
    document.querySelectorAll('#app [data-kid]').forEach(r => { const s = byId.get(r.dataset.kid); r.hidden = !!q && !!s && !kidMatch(s, q); });
  }
  function focusKid() { // nach dem Eintragen gleich den nächsten Namen tippen
    const i = document.getElementById('ksq'); if (!i) return;
    try { i.focus(); } catch { /* egal */ }
  }
  function afterKidEntry(always) { // Suche leeren und wieder ins Suchfeld (am Handy kein Fokus – sonst springt die Tastatur auf)
    if (!always && !(S.kidQ || '').trim()) return;
    S.kidQ = ''; render(); if (canHover()) focusKid();
  }
  // Eintrag in einer Liste: Liste bleibt, wo sie ist. Kam das Kind über die Suche, wieder die ganze Liste und zum Kind scrollen.
  function afterListEntry(sid) {
    if (!(S.kidQ || '').trim()) return;
    S.kidQ = ''; render();
    if (canHover()) { focusKid(); return; } // Laptop: gleich den nächsten Namen tippen
    requestAnimationFrame(() => document.getElementById('st-' + sid)?.scrollIntoView({ block: 'center' }));
  }
  // Pro Kind, Kurs und Datum zählt genau EIN Eintrag (bei Altbeständen der zuletzt geänderte)
  const entryKey = e => `${e.classId}|${e.studentId}|${e.date}`;
  let entCache = { src: null, list: [] };
  function liveEntries() {
    if (entCache.src === S.data.entries) return entCache.list;
    const m = new Map();
    for (const e of Object.values(S.data.entries || {})) {
      if (e.deleted) continue;
      const k = entryKey(e), o = m.get(k);
      if (!o || (e.updatedAt || 0) > (o.updatedAt || 0)) m.set(k, e);
    }
    entCache = { src: S.data.entries, list: [...m.values()] };
    return entCache.list;
  }
  const entryOn = (cid, sid, date) => liveEntries().find(e => e.classId === cid && e.studentId === sid && e.date === date) || null;
  const entriesOf = (cid, from, to) => liveEntries().filter(e => e.classId === cid && (!from || e.date >= from) && (!to || e.date <= to));
  const byDate = (a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0);
  const clsLabel = c => c ? (c.subject ? `${c.name} · ${c.subject}` : c.name) : '';
  const clsColor = c => (c && c.color) || COLORS[0];
  const nextColor = () => { const used = live(S.data.classes).map(c => c.color); return COLORS.find(c => !used.includes(c)) || COLORS[used.length % COLORS.length]; };
  // Stundenraster; mit Datum (ISO) oder Wochentag (1–7) ggf. das abweichende Raster dieses Tages
  const periods = (day = null) => {
    const wd = typeof day === 'number' ? day : day ? wdOf(day) + 1 : null;
    const W = S.data.settings.periodsWd || DEFAULT_PERIODS_WD;
    return (wd && W[wd]) || S.data.settings.periods;
  };

  function ensureClass() {
    const cs = classesSorted();
    if (!cs.length) { S.classId = null; return null; }
    const c = S.data.classes[S.classId];
    if (!c || c.deleted) S.classId = cs[0].id;
    return S.data.classes[S.classId];
  }

  // Zusammenführen: pro Datensatz gewinnt die neuere Änderung
  // Gewinnt Datensatz b? Neuere Änderung; bei gleichem Zeitstempel entscheidet der Inhalt, damit alle Geräte dasselbe Ergebnis haben
  function recWins(b, a) {
    const tb = b?.updatedAt || 0, ta = a?.updatedAt || 0;
    if (tb !== ta) return tb > ta;
    return JSON.stringify(sortKeys(b)) > JSON.stringify(sortKeys(a));
  }
  function mergeMaps(a, b) {
    const out = Object.assign({}, a);
    for (const [id, v] of Object.entries(b || {})) {
      if (!out[id] || recWins(v, out[id])) out[id] = v;
    }
    return out;
  }
  function mergeData(a, b) {
    const out = { schema: 3, settings: recWins(b.settings, a.settings) ? b.settings : a.settings };
    for (const k of MAPS) out[k] = mergeMaps(a[k], b[k]);
    return out;
  }
  function sortKeys(v) {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v).sort()) o[k] = sortKeys(v[k]); return o; }
    return v;
  }
  const canon = d => JSON.stringify(sortKeys(d));

  /* =====================================================================
     Kalender: Feiertage, Ferien, Unterrichtsstunden, Prüfungen
     ===================================================================== */
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25),
      g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
      l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
      month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, month - 1, day);
  }
  const feiertagCache = new Map();
  function feiertage(y) { // gesetzliche Feiertage NRW
    if (feiertagCache.has(y)) return feiertagCache.get(y);
    const m = new Map([[`${y}-01-01`, 'Neujahr'], [`${y}-05-01`, 'Tag der Arbeit'], [`${y}-10-03`, 'Tag der Deutschen Einheit'],
      [`${y}-11-01`, 'Allerheiligen'], [`${y}-12-25`, '1. Weihnachtstag'], [`${y}-12-26`, '2. Weihnachtstag']]);
    const e = easter(y);
    for (const [off, name] of [[-2, 'Karfreitag'], [1, 'Ostermontag'], [39, 'Christi Himmelfahrt'], [50, 'Pfingstmontag'], [60, 'Fronleichnam']]) m.set(toISO(addDays(e, off)), name);
    feiertagCache.set(y, m);
    return m;
  }
  function holidayOn(iso) { return live(S.data.holidays).find(h => iso >= h.from && iso <= h.to) || null; }
  function freeReason(iso) {
    const f = feiertage(parseISO(iso).getFullYear()).get(iso);
    if (f) return f;
    const h = holidayOn(iso);
    if (h) return h.name;
    if (wdOf(iso) >= 5) return 'Wochenende';
    return null;
  }
  function periodTimes(from, to, day = null) {
    const P = periods(day);
    return { start: P[from - 1]?.start || '', end: P[to - 1]?.end || P[to - 1]?.start || '' };
  }
  const eventsOn = iso => live(S.data.events).filter(e => e.date === iso);
  // Ein Ausfall gilt für den ganzen Tag oder (mit from/to) nur für einzelne Stunden. Ganztägige zuerst, damit die Reihenfolge überall gleich ist.
  const ausfaelleOn = (iso, cid) => live(S.data.events).filter(e => e.type === 'ausfall' && e.date === iso && (!e.classId || e.classId === cid))
    .sort((a, b) => (a.from == null ? 0 : 1) - (b.from == null ? 0 : 1) || String(a.id).localeCompare(String(b.id)));
  const ausfallCovers = (e, f, t = f) => e.from == null || (e.from <= t && f <= (e.to ?? e.from));
  function ausfallFor(iso, cid, from = null, to = from) {
    const es = ausfaelleOn(iso, cid);
    return (from == null ? es[0] : es.find(e => ausfallCovers(e, from, to))) || null;
  }
  // Stundentausch: gleiche Klasse, anderes Fach (z. B. 06c: statt Deutsch Englisch)
  const normCls = n => String(n || '').toLowerCase().replace(/\s+/g, '').replace(/^0+(?=\d)/, '');
  const partnersOf = c => c ? classesSorted().filter(o => o.id !== c.id && normCls(o.name) === normCls(c.name)) : [];
  const swapName = (c, other) => !c ? '?' : other && normCls(c.name) === normCls(other.name) ? (c.subject || c.name) : clsLabel(c); // „Englisch“ bzw. bei anderer Klasse „05d · Englisch“
  function lessonsOn(iso, cid = null) { // Stundenplan inkl. Tausch, abgeglichen mit WebUntis (Raumänderungen, zusätzliche Stunden)
    const ls = planLessonsOn(iso, cid);
    return ls.length || untisCals().length ? untisApply(iso, cid, ls) : ls;
  }
  function planLessonsOn(iso, cid = null) {
    if (freeReason(iso)) return [];
    const swaps = live(S.data.events).filter(e => e.type === 'tausch' && e.date === iso && S.data.classes[e.toClassId] && !S.data.classes[e.toClassId].deleted);
    if (swaps.length) {
      const all = baseLessonsOn(iso, null);
      const extra = [];
      for (const e of swaps) {
        let l = all.find(x => x.cls.id === e.classId && x.from <= e.from && e.from <= x.to && !x.away);
        if (!l || l.ausfall) continue;
        // Einzelstunde aus einer Doppelstunde tauschen: Block aufteilen
        const eFrom = e.to ? e.from : l.from, eTo = e.to ? Math.min(Math.max(e.to, e.from), l.to) : l.to;
        if (eFrom > l.from || eTo < l.to) {
          const mk = (f, t) => ({ ...l, from: f, to: t, hours: t - f + 1, ...periodTimes(f, t, l.date) });
          const parts = [];
          if (eFrom > l.from) parts.push(mk(l.from, eFrom - 1));
          const mid = mk(eFrom, eTo); parts.push(mid);
          if (eTo < l.to) parts.push(mk(eTo + 1, l.to));
          all.splice(all.indexOf(l), 1, ...parts);
          l = mid;
        }
        const to = S.data.classes[e.toClassId];
        l.cancelled = `Tausch: ${swapName(to, l.cls)} statt ${swapName(l.cls, to)}`;
        l.away = e;
        const aus = ausfallFor(iso, to.id, l.from, l.to);
        extra.push({ ...l, cls: to, away: null, swapIn: e, swapFrom: l.cls, room: l.room || to.room || '', cancelled: aus ? (aus.note || 'Ausfall') : null, ausfall: aus });
      }
      return all.concat(extra).filter(l => !cid || l.cls.id === cid).sort((a, b) => a.from - b.from || collator.compare(a.cls.name, b.cls.name));
    }
    return baseLessonsOn(iso, cid);
  }
  function baseLessonsOn(iso, cid) {
    const wd = wdOf(iso) + 1;
    const out = [];
    for (const c of classesSorted()) {
      if (cid && c.id !== cid) continue;
      for (const sl of (c.slots || [])) {
        if (sl.wd !== wd || !slotValid(sl, iso)) continue;
        // Block nach Ausfällen aufteilen: Fällt nur eine Stunde aus, bleibt der Rest der Doppelstunde bestehen
        const es = ausfaelleOn(iso, c.id), parts = [];
        for (let p = sl.from; p <= sl.to; p++) {
          const e = es.find(x => ausfallCovers(x, p)) || null;
          let part = parts[parts.length - 1];
          if (!part || !part.ausfall !== !e) { part = { from: p, to: p, ausfall: e, ausfaelle: [] }; parts.push(part); }
          part.to = p;
          if (e) {
            const last = part.ausfaelle[part.ausfaelle.length - 1];
            if (last && last.ev === e) last.to = p; else part.ausfaelle.push({ ev: e, from: p, to: p });
          }
        }
        for (const part of parts) {
          const t = periodTimes(part.from, part.to, iso);
          out.push({
            cls: c, date: iso, from: part.from, to: part.to, hours: part.to - part.from + 1,
            room: sl.room || c.room || '', start: t.start, end: t.end,
            cancelled: part.ausfall ? (part.ausfall.note || 'Ausfall') : null, ausfall: part.ausfall, ausfaelle: part.ausfaelle
          });
        }
      }
    }
    return out.sort((a, b) => a.from - b.from || collator.compare(a.cls.name, b.cls.name));
  }
  /* ---------- WebUntis: Abgleich mit dem eigenen Stundenplan ----------
     Untis liefert je Stunde: Titel = Fach („E“), Ort = Raum, Beschreibung = Klasse(n) + Lehrkraft („09b VSC“).
     Bereitschaft („Ber“) und Aufsichten (ohne Titel) stehen als eigene Einträge darin.
     · passt eine Untis-Stunde zu einer eigenen Stunde → Raum übernehmen (Raumänderung sichtbar)
     · kehrt sie Woche für Woche wieder, steht aber nicht im Plan (Aufsicht, Bereitschaft …) → ignorieren
     · sonst ist sie neu: für einen eigenen Kurs als zusätzliche Stunde, sonst als Vertretung („fremd“)
     · fehlt eine wöchentliche Stunde einmal (die Wochen davor/danach ist sie da) → Entfall (siehe kmCalApply). */
  const MA_START = '2026-11-01'; // ab hier wird Mehrarbeit gespeichert
  const untisCals = () => live(S.data?.calendars).filter(c => c.art === 'untis');
  const untisToks = s => String(s || '').toLowerCase().split(/[^0-9a-zäöüß]+/).filter(Boolean).map(normCls);
  function untisInfo(t) { // „05a; 05b VSC“ → Klassen und Lehrkräfte
    const toks = String(t.info || '').split(/[;,\s]+/).filter(Boolean);
    const klassen = toks.filter(x => /^(\d{1,2}[a-z]{0,2}|ef|q1|q2)$/i.test(x));
    return { klassen, lehrer: toks.filter(x => !klassen.includes(x) && /^[A-ZÄÖÜ]{2,5}$/.test(x)) };
  }
  const klassenTxt = ks => ks.length > 4 ? `${ks[0]}–${ks[ks.length - 1]} (${ks.length} Klassen)` : ks.join(', ');
  const untisKey = t => `${wdOf(t.start.slice(0, 10))}|${t.start.slice(11, 16)}|${untisToks(t.titel).join(' ')}|${untisInfo(t).klassen.join(' ').toLowerCase()}`;
  const isBer = t => /^(ber|bereitschaft)$/i.test(String(t.titel || '').trim());
  const normRoom = s => String(s || '').toLowerCase().replace(/raum/g, '').replace(/^\s*r(?=\s*\d)/, '').replace(/[^0-9a-zäöüß]/g, '');
  const tmin = s => timeToMin(String(s).slice(-5));
  const overlapMin = (a1, a2, b1, b2) => Math.max(0, Math.min(tmin(a2), tmin(b2)) - Math.max(tmin(a1), tmin(b1)));
  function untisMe(termine) { // eigenes Kürzel = das Kürzel, das in den meisten Untis-Einträgen steht (z. B. VSC)
    const cnt = new Map(); let n = 0;
    for (const t of termine || []) { const L = untisInfo(t).lehrer; if (!L.length) continue; n++; for (const x of L) cnt.set(x, (cnt.get(x) || 0) + 1); }
    const top = [...cnt].sort((a, b) => b[1] - a[1])[0];
    return top && top[1] * 2 >= n ? top[0] : null;
  }
  // Untis-Stunde, die nicht (mehr) von mir gehalten wird: andere Lehrkraft oder keine eingetragen
  const untisNichtIch = (t, me) => !!me && t.info != null && !!t.titel && !isBer(t) && !untisInfo(t).lehrer.includes(me);
  let untisCache = null;
  function untisData() {
    if (untisCache) return untisCache;
    const byDate = new Map(), seen = new Map(), regular = new Set();
    const alt = addDaysISO(todayISO(), -120);
    for (const c of untisCals()) {
      for (const [k, d] of Object.entries(c.regel || {})) if (d >= alt) regular.add(k);
      for (const t of c.termine || []) {
        if (t.ganztags || !t.start.includes('T')) continue;
        const d = t.start.slice(0, 10);
        if (!byDate.has(d)) byDate.set(d, []);
        byDate.get(d).push(t);
        const k = untisKey(t);
        if (!seen.has(k)) seen.set(k, new Set());
        seen.get(k).add(d);
      }
    }
    for (const [k, ds] of seen) if (ds.size > 1) regular.add(k);
    untisCache = { byDate, regular, days: new Map(), me: untisMe(untisCals().flatMap(c => c.termine || [])) };
    return untisCache;
  }
  function untisRegelKeys(termine) { // Untis-Stunden, die im Zeitraum mehrfach am selben Wochentag zur selben Zeit vorkommen
    const seen = new Map();
    for (const t of termine) if (!t.ganztags && t.start.includes('T')) { const k = untisKey(t); if (!seen.has(k)) seen.set(k, new Set()); seen.get(k).add(t.start.slice(0, 10)); }
    return [...seen].filter(([, ds]) => ds.size > 1).map(([k, ds]) => [k, [...ds].sort().pop()]);
  }
  function untisFehlend(termine) { // wöchentliche Untis-Stunden, die an einem Schultag einmal fehlen → Entfall
    const tage = new Set(), seen = new Map();
    for (const t of termine) {
      if (t.ganztags || !t.start.includes('T') || t.entfall) continue;
      tage.add(t.start.slice(0, 10));
      const k = untisKey(t);
      if (!seen.has(k)) seen.set(k, new Map());
      seen.get(k).set(t.start.slice(0, 10), t);
    }
    const out = [];
    for (const [k, m] of seen) {
      if (m.size < 3) continue;
      const wd = +k.split('|')[0], muster = [...m.values()][0];
      for (const d of tage) {
        if (wdOf(d) !== wd || m.has(d)) continue;
        const has = n => m.has(addDaysISO(d, n));
        if (!(has(7) && has(14)) && !(has(-7) && has(-14))) continue;
        out.push({ id: 'f' + muster.id + d.replace(/-/g, ''), start: d + muster.start.slice(10), ende: d + muster.ende.slice(10), titel: muster.titel, info: muster.info, entfall: true });
      }
    }
    return out;
  }
  function periodRange(t1, t2, iso) { // Stunden des Rasters, die zur Uhrzeit passen
    const P = periods(iso), len = tmin(t2) - tmin(t1);
    const hit = P.map((p, i) => ({ i, o: overlapMin(t1, t2, p.start, p.end || p.start), l: tmin(p.end || p.start) - tmin(p.start) }))
      .filter(x => x.o > 0 && (x.o * 2 >= x.l || x.o * 2 >= len));
    return hit.length ? [hit[0].i + 1, hit[hit.length - 1].i + 1] : null;
  }
  const subjFits = (c, toks) => {
    const s = String(c.subject || '').toLowerCase(); if (!s) return false;
    const ini = s.split(/[^a-zäöüß]+/).filter(Boolean).map(w => w[0]).join(''), flat = s.replace(/[^a-zäöüß]/g, '');
    return toks.some(t => /^[a-zäöüß]{1,4}$/.test(t) && (flat.startsWith(t) || ini === t));
  };
  function untisOwn(toks) { // eigene Kurse, deren Klasse in der Untis-Stunde steht (bei mehreren: passendes Fach)
    const cs = classesSorted().filter(c => { const n = untisToks(c.name); return n.length && n.every(x => toks.includes(x)); });
    if (cs.length < 2) return cs;
    const f = cs.filter(c => subjFits(c, toks));
    return f.length ? f : cs;
  }
  function untisDay(iso) {
    const U = untisData();
    if (U.days.has(iso)) return U.days.get(iso);
    const res = { plan: [], eigen: [], fremd: [], regel: [], handled: new Set() };
    U.days.set(iso, res);
    const all = (U.byDate.get(iso) || []).slice().sort((a, b) => a.start.localeCompare(b.start));
    if (!all.length || freeReason(iso)) return res;
    const bers = all.filter(isBer), base = planLessonsOn(iso, null);
    for (const t of all) {
      if (t.entfall) continue;
      if (isBer(t) || untisNichtIch(t, U.me)) { res.handled.add(t.id); continue; } // vertreten/entfallen: siehe Ausfall
      const time = t.start.slice(11, 16), endT = (t.ende || t.start).slice(11, 16), info = untisInfo(t);
      const toks = untisToks(t.titel + ' ' + info.klassen.join(' '));
      const own = untisOwn(toks), regular = U.regular.has(untisKey(t));
      const hits = base.filter(l => overlapMin(l.start, l.end, time, endT) > 0);
      const pl = hits.find(l => own.some(c => c.id === l.cls.id)) || (!t.info && regular ? hits[0] : null); // ohne Klassenangabe (alte Daten): wöchentliche Stunde zur Planstunde
      if (pl) { res.plan.push({ id: t.id, cls: pl.cls, time, endT, ort: t.ort }); res.handled.add(t.id); continue; }
      const pr = periodRange(time, endT, iso);
      if (regular) { // wöchentlich, aber kein Notenheft-Kurs (z. B. GD, LW): anzeigen, zählt nicht als Mehrarbeit
        res.handled.add(t.id);
        if (!pr || !t.titel || hits.length) continue;
      } else if (!pr || !t.titel) continue; // ohne Stundenraster oder ohne Fach (z. B. Aufsicht) bleibt es ein Kalendereintrag
      const x = { id: t.id, ids: [t.id], from: pr[0], to: pr[1], start: time, end: endT, fach: t.titel.replace(/\s+/g, ' ').trim(), klassen: info.klassen, ort: t.ort,
        cls: own.length === 1 ? own[0] : null, ber: bers.some(b => overlapMin(b.start, b.ende, t.start, t.ende) > 0) };
      x.titel = [x.fach, klassenTxt(x.klassen)].filter(Boolean).join(' · ');
      if (regular) x.regel = true;
      const list = regular ? res.regel : x.cls ? res.eigen : res.fremd, prev = list[list.length - 1];
      res.handled.add(t.id);
      if (prev && prev.to + 1 === x.from && prev.titel === x.titel && prev.cls === x.cls && normRoom(prev.ort) === normRoom(x.ort)) { prev.to = x.to; prev.end = x.end; prev.ids.push(t.id); prev.ber = prev.ber || x.ber; continue; }
      list.push(x);
    }
    return res;
  }
  function untisApply(iso, cid, ls) {
    if (!untisCals().length) return ls;
    const u = untisDay(iso);
    for (const l of ls) { // Raum je Stunde aus Untis (Doppelstunde ggf. in zwei Räumen)
      if (l.away) continue;
      const ps = u.plan.filter(p => p.cls.id === l.cls.id && p.ort && overlapMin(l.start, l.end, p.time, p.endT) > 0).sort((a, b) => a.time.localeCompare(b.time));
      const rooms = [...new Set(ps.map(p => p.ort))];
      if (!rooms.length || rooms.every(r => normRoom(r) === normRoom(l.room))) continue;
      if (l.room) l.roomOld = l.room;
      l.room = rooms.join(' / ');
      if (rooms.length > 1) l.roomDetail = ps.map(p => { const pr = periodRange(p.time, p.endT, iso); return `${pr ? pLabel(pr[0], pr[1]) : p.time}: ${p.ort}`; });
    }
    let add = false;
    for (const e of u.eigen) {
      if (cid && e.cls.id !== cid) continue;
      if (ls.some(l => l.cls.id === e.cls.id && l.from <= e.to && e.from <= l.to)) continue;
      ls.push({ cls: e.cls, date: iso, from: e.from, to: e.to, hours: e.to - e.from + 1, room: e.ort || e.cls.room || '', start: e.start, end: e.end,
        cancelled: null, ausfall: null, untis: e.titel || 'neu', untisId: e.id, ber: e.ber });
      add = true;
    }
    return add ? ls.sort((a, b) => a.from - b.from || collator.compare(a.cls.name, b.cls.name)) : ls;
  }
  // Vertretungen ohne eigenen Kurs: als Stunde im Plan; Antippen öffnet die Mehrarbeit
  // dazu wöchentliche Untis-Stunden ohne eigenen Kurs (GD, LW …) mit regel: true
  const untisFremd = iso => { if (!untisCals().length || freeReason(iso)) return []; const u = untisDay(iso); return u.fremd.concat(u.regel).sort((a, b) => a.from - b.from).map(x => ({ ...x, date: iso, hours: x.to - x.from + 1, fremd: true, ma: x.regel ? null : S.data.mehrarbeit?.['ma-' + x.id] || null })); };
  const roomHtml = l => l.roomOld ? `<b class="room-chg" title="Raumänderung laut WebUntis">${esc(l.room)}</b> statt ${esc(l.roomOld)}` : esc(l.room);
  const byTime = (a, b) => a.from - b.from || String(a.start).localeCompare(String(b.start));
  function lessonsBetween(cid, fromIso, toIso) {
    const out = [];
    if (!fromIso || !toIso || fromIso > toIso) return out;
    for (let d = parseISO(fromIso), end = parseISO(toIso); d <= end; d = addDays(d, 1)) out.push(...lessonsOn(toISO(d), cid));
    return out;
  }
  const lessonStarted = l => tsOf(l.date, l.start) <= now();
  const lessonRunning = l => { const t = now(); return tsOf(l.date, l.start) <= t && t < tsOf(l.date, l.end); };
  function nextLessons(cid, n = 5) {
    const out = [];
    let d = todayISO();
    for (let i = 0; i < 120 && out.length < n; i++, d = addDaysISO(d, 1)) {
      for (const l of lessonsOn(d, cid)) if (!lessonStarted(l) || lessonRunning(l)) out.push(l);
    }
    return out.slice(0, n);
  }
  function examInfo(ev) {
    const days = diffDays(todayISO(), ev.date);
    let lessons = null;
    if (ev.classId && days >= 0) {
      lessons = sum(lessonsBetween(ev.classId, todayISO(), addDaysISO(ev.date, -1))
        .filter(l => !l.cancelled && !lessonStarted(l)).map(l => l.hours));
    }
    return { days, lessons };
  }
  function upcomingExams(cid = null, limitDays = 120) {
    const t = todayISO(), max = addDaysISO(t, limitDays);
    return live(S.data.events).filter(e => e.type === 'pruefung' && e.date >= t && e.date <= max && (!cid || e.classId === cid))
      .sort((a, b) => a.date.localeCompare(b.date));
  }
  function currentBlock() { // aktueller Unterrichtsabschnitt: nach den letzten Ferien bis vor die nächsten
    const t = todayISO();
    const hs = live(S.data.holidays).sort((a, b) => a.from.localeCompare(b.from));
    const next = hs.find(h => h.from > t);
    const prev = [...hs].reverse().find(h => h.to < t);
    let from = prev ? addDaysISO(prev.to, 1) : null;
    const ps = S.data.settings.planStart;
    if (ps && (!from || ps > from) && ps <= t) from = ps;
    if (!from) from = rangeFor('hj')[0];
    const to = next ? addDaysISO(next.from, -1) : addDaysISO(t, 56);
    return { from, to, next };
  }
  function courseStats(cid) {
    const b = currentBlock();
    const ls = lessonsBetween(cid, b.from, b.to).filter(l => !l.away); // getauschte Stunden gehören zum anderen Fach
    const soll = sum(ls.map(l => l.hours));
    const ausgefallen = sum(ls.filter(l => l.cancelled).map(l => l.hours));
    const gehalten = sum(ls.filter(l => !l.cancelled && lessonStarted(l)).map(l => l.hours));
    return { ...b, soll, ausgefallen, gehalten, rest: soll - ausgefallen - gehalten, termine: ls.length };
  }
  const slotValid = (sl, iso) => (!sl.validFrom || iso >= sl.validFrom) && (!sl.validTo || iso <= sl.validTo);
  const currentSlots = c => (c.slots || []).filter(s => slotValid(s, todayISO()) || (s.validFrom && s.validFrom > todayISO() && !(c.slots || []).some(o => o !== s && slotValid(o, todayISO()))));
  const weeklyHours = c => sum((c.slots || []).filter(s => slotValid(s, todayISO())).map(s => s.to - s.from + 1));
  const pLabel = (from, to) => from === to ? `${from}. Std.` : `${from}.–${to}. Std.`;

  /* =====================================================================
     Noten-Statistik
     ===================================================================== */
  function stats(entries) {
    const graded = entries.filter(e => e.kind === 'note' && e.grade).sort(byDate);
    const byWeek = groupBy(graded, e => weekKey(e.date));
    const weekAvgs = [...byWeek.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([week, es]) => ({ week, avg: mean(es.map(e => e.grade)), n: es.length }));
    const avg = !graded.length ? null
      : S.data.settings.weighting === 'woche' ? mean(weekAvgs.map(w => w.avg)) : mean(graded.map(e => e.grade));
    // Tendenz: Schnitt der letzten 4 Wochen gegenüber allen Wochen davor
    let trend = null;
    const cut = addDaysISO(toISO(mondayOf(new Date())), -21);
    const recent = weekAvgs.filter(w => w.week >= cut), before = weekAvgs.filter(w => w.week < cut);
    if (recent.length && before.length) {
      const diff = mean(recent.map(w => w.avg)) - mean(before.map(w => w.avg));
      trend = diff <= -0.3 ? 'up' : diff >= 0.3 ? 'down' : 'flat';
    }
    return {
      count: graded.length, avg, weekAvgs, trend,
      absent: entries.filter(e => e.kind === 'fehlte').length,
      nb: entries.filter(e => e.kind === 'nb').length
    };
  }
  const avgCls = avg => avg == null ? 'none' : 'g' + Math.min(6, Math.max(1, Math.round(avg)));
  const labelEntry = e => e.kind === 'note' ? `Note ${e.grade}` : e.kind === 'fehlte' ? '„fehlte“' : '„ohne Note“';

  /* =====================================================================
     Zeugnisrechnung: Notenraster, Punkte, Zeiträume, Teilnoten
     ===================================================================== */
  const gridValue = label => { const g = GRID.find(x => x[0] === String(label ?? '').trim().replace(/[−–]/g, '-')); return g ? g[1] : null; };
  const gridLabel = v => { if (v == null) return null; let best = GRID[0]; for (const g of GRID) if (Math.abs(g[1] - v) < Math.abs(best[1] - v) - 1e-9) best = g; return best[0]; };
  const toPoints = v => v == null ? null : Math.max(0, Math.min(15, Math.round(17 - 3 * v + 1e-9)));
  const pointsToValue = p => (17 - p) / 3;
  const guessLevel = name => { const n = String(name || '').trim().toUpperCase(); return /^EF\b/.test(n) ? 'EF' : /^Q1\b/.test(n) ? 'Q1' : /^Q2\b/.test(n) ? 'Q2' : 'SI'; };
  const levelOf = c => (c && c.level) || guessLevel(c?.name);
  const isSII = c => levelOf(c) !== 'SI';
  const levelLabel = c => ({ SI: 'Sek I', EF: 'EF', Q1: 'Q1', Q2: 'Q2' })[levelOf(c)];
  function vocabLabel(p) {
    for (const [min, l] of [[9.5, '1'], [8, '2'], [7.5, '2-'], [6, '3'], [5.5, '3-'], [4, '4'], [3.5, '4-'], [2, '5'], [1.5, '5-']]) if (p >= min) return l;
    return '6';
  }
  const fmtPts = p => p == null ? '–' : `${String(p).padStart(2, '0')} P.`;
  // Grammatiktest (irregular verbs): 30 Lücken, nur ganze Noten – 30–29 = 1, 28–23 = 2, 22–17 = 3, 16–11 = 4, 10–5 = 5, 4–0 = 6
  const GRAM_MAX = 30;
  const GRAM_STEPS = [[29, '1'], [23, '2'], [17, '3'], [11, '4'], [5, '5'], [0, '6']];
  const gramLabel = n => GRAM_STEPS.find(([m]) => n >= m)[1];
  const isGram = a => !!a && a.scale === 'gram30';
  const testPts = (a, r) => isGram(a) ? `${r.points}/${GRAM_MAX} richtig` : `${fmtNum(r.points, 1).replace(',0', '')} P.`;
  const testKind = a => isGram(a) ? 'Test – irregular verbs' : 'Vokabeltest';
  const snap = (c, v) => v == null ? null : isSII(c) ? pointsToValue(toPoints(v)) : gridValue(gridLabel(v));
  const gradeText = (c, v) => v == null ? '–' : isSII(c) ? fmtPts(toPoints(v)) : gridLabel(v);
  // Durchschnitte: Sek I als Note mit Komma (2,33), Oberstufe in Punkten mit einer Nachkommastelle (10,0 P.).
  // Ohne Kurs gilt der gerade gewählte Kurs.
  const curCls = () => S.data && S.data.classes ? S.data.classes[S.classId] : null;
  // Punkte stückweise linear zwischen den Rasternoten (2+ = 1,7 → 12 P., 2 → 11 P.), damit eine einzelne Note genau ihre Punktzahl zeigt
  const ptsAvg = v => { if (v <= GRID[0][1]) return 15; for (let i = 1; i < GRID.length; i++) if (v <= GRID[i][1]) { const [, a] = GRID[i - 1], [, b] = GRID[i]; return 15 - (i - 1) - (v - a) / (b - a); } return 0; };
  const avgNum = (v, d = 2, c = curCls()) => v == null || isNaN(v) ? '' : isSII(c) ? fmtNum(ptsAvg(v), 1) : fmtNum(v, d);
  const avgText = (v, d = 2, c = curCls()) => v == null || isNaN(v) ? '–' : avgNum(v, d, c) + (isSII(c) ? ' P.' : '');
  const valCls = v => avgCls(v);

  function schoolYearStart() { const t = new Date(); return t.getMonth() + 1 >= 8 ? t.getFullYear() : t.getFullYear() - 1; }
  function termCfg() {
    const sy = schoolYearStart();
    const T = (S.data.settings.terms || {})[sy] || {};
    const oster = live(S.data.holidays).find(h => /oster/i.test(h.name) && h.from.startsWith(String(sy + 1)));
    return Object.assign({
      start: `${sy}-08-01`, hj1End: `${sy + 1}-01-31`, end: `${sy + 1}-07-31`,
      q1End: `${sy}-11-13`, q3End: `${sy + 1}-04-23`,
      q2q1End: `${sy}-11-13`, q2q3End: `${sy + 1}-02-26`, q2End: oster ? addDaysISO(oster.from, -1) : `${sy + 1}-03-19`,
      warnDeadline: null
    }, T, { sy });
  }
  function termsFor(level) {
    const t = termCfg();
    const nx = iso => addDaysISO(iso, 1);
    // Sek I: Ganzjahresnoten (NRW) – Halbjahreszeugnis = Zwischenstand, Jahreszeugnis aus allen Noten des Schuljahres.
    // Schlüssel HJ2 bleibt (gespeicherte Korrekturen); hjFrom = Beginn des 2. Halbjahres für Diagramme und Halbjahresfilter.
    if (level === 'SI') return [
      { key: 'HJ1', label: 'Halbjahreszeugnis', short: '1. HJ', from: t.start, to: t.hj1End, zeugnis: true },
      { key: 'HJ2', label: 'Jahreszeugnis (ganzes Schuljahr)', short: 'Jahr', from: t.start, to: t.end, hjFrom: nx(t.hj1End), zeugnis: true, year: true }];
    const q1 = level === 'Q2' ? t.q2q1End : t.q1End, q3 = level === 'Q2' ? t.q2q3End : t.q3End, end = level === 'Q2' ? t.q2End : t.end;
    return [
      { key: 'Q1', label: '1. Quartal', short: '1. Qu.', from: t.start, to: q1, quarter: true },
      { key: 'Q2', label: '2. Quartal', short: '2. Qu.', from: nx(q1), to: t.hj1End, quarter: true },
      { key: 'HJ1', label: '1. Halbjahr (Zeugnis)', short: '1. HJ', from: t.start, to: t.hj1End, zeugnis: true, parts: ['Q1', 'Q2'] },
      { key: 'Q3', label: '3. Quartal', short: '3. Qu.', from: nx(t.hj1End), to: q3, quarter: true },
      { key: 'Q4', label: '4. Quartal', short: '4. Qu.', from: nx(q3), to: end, quarter: true },
      { key: 'HJ2', label: '2. Halbjahr (Zeugnis)', short: '2. HJ', from: nx(t.hj1End), to: end, zeugnis: true, parts: ['Q3', 'Q4'] }];
  }
  function currentTerm(level) {
    const t = todayISO();
    const ts = termsFor(level);
    return ts.find(x => x.quarter && t >= x.from && t <= x.to) || ts.find(x => t >= x.from && t <= x.to) || ts[ts.length - 1];
  }
  const inHJ2 = () => todayISO() > termCfg().hj1End;

  const resultOf = (aid, sid) => { const r = S.data.results[aid + '|' + sid]; return r && !r.deleted && hasKid(S.data.assessments[aid], sid) ? r : null; };
  const assessmentsOf = (cid, type, from, to) => live(S.data.assessments)
    .filter(a => a.classId === cid && (!type || a.type === type) && (!from || a.date >= from) && (!to || a.date <= to))
    .sort((a, b) => a.date.localeCompare(b.date) || collator.compare(a.title, b.title));

  // Gewichtung einer Arbeit (Standard 1); mündliche Prüfungen zählen zum schriftlichen Teil
  const weightOf = a => (a && a.weight > 0 ? a.weight : 1);
  const artLabel = a => a.type === 'vokabel' ? 'Vokabeltest' : isPraes(a) ? 'Präsentation (SoMi)' : a.art === 'muendlich' ? 'Mündliche Prüfung' : 'schriftlich';
  // SoMi-Gewichtung je Kurs in Prozent (c.gew, Reiter „Gewichtung“): Tests und Präsentation sind feste Anteile, mündlich ist der Rest.
  // Hat ein Kind keine Präsentation (oder keinen Test), geht dieser Anteil an mündlich – es entsteht kein Nachteil.
  const GEW_STD = { vok: 15, praes: 20 };
  function gewOf(c) {
    const g = (c && c.gew) || {}, pct = (x, d) => Number.isFinite(x) ? Math.min(100, Math.max(0, x)) : d;
    const vok = pct(g.vok, GEW_STD.vok), praes = Math.min(pct(g.praes, GEW_STD.praes), 100 - vok);
    return { vok, praes, muendl: 100 - vok - praes };
  }
  function somiMix(c, mA, vA, pA) { // Schnitte mündlich/Tests/Präsentation → SoMi und tatsächliche Anteile (0–1)
    const g = gewOf(c), v = vA != null ? g.vok : 0, p = pA != null ? g.praes : 0, m = mA != null ? 100 - v - p : 0, all = m + v + p;
    if (!all) return { somi: null, mShare: 0, vShare: 0, pShare: 0 };
    const r = { mShare: m / all, vShare: v / all, pShare: p / all };
    r.somi = r.mShare * (mA ?? 0) + r.vShare * (vA ?? 0) + r.pShare * (pA ?? 0);
    return r;
  }
  const pctT = x => `${Math.round(x * 100)} %`;
  const gewText = (c, withP = true) => { const g = gewOf(c), p = withP ? g.praes : 0; return `mündlich ${100 - g.vok - p} % · Tests ${g.vok} %${p ? ` · Präsentation ${p} %` : ''}`; };
  // Rechenweg einer SoMi-Note, z. B. „85 % × 2,33 + 15 % × 1,00“ (nur, wenn mehrere Teile zählen)
  function somiWeg(r, c) {
    const t = [[r.mShare, r.mAvg], [r.vShare, r.vAvg], [r.pShare, r.pAvg]].filter(x => x[0] > 0 && x[1] != null);
    return t.length > 1 ? t.map(([w, v]) => `${pctT(w)} × ${avgNum(v, 2, c)}`).join(' + ') : '';
  }
  const hasPraes = (c, from, to) => assessmentsOf(c.id, 'praesentation', from, to).length > 0;
  function calcRaw(s, c, from, to) {
    const inR = d => d >= from && d <= to;
    const ment = liveEntries().filter(e => e.studentId === s.id && e.kind === 'note' && e.grade && inR(e.date));
    const mUnits = S.data.settings.weighting === 'woche'
      ? [...groupBy(ment, e => weekKey(e.date)).values()].map(es => mean(es.map(e => e.grade)))
      : ment.map(e => e.grade);
    const vok = [], schr = [], praes = [];
    for (const a of assessmentsOf(c.id, null, from, to)) {
      const r = resultOf(a.id, s.id);
      if (!r || r.value == null) continue;
      if (a.type === 'vokabel') vok.push(r.value); else if (isPraes(a)) praes.push(r.value); else schr.push([r.value, weightOf(a)]);
    }
    const mA = mean(mUnits), vA = mean(vok), pA = mean(praes), mix = somiMix(c, mA, vA, pA);
    const wSum = sum(schr.map(x => x[1]));
    return { mCount: mUnits.length, mAvg: mA, vCount: vok.length, vAvg: vA, pCount: praes.length, pAvg: pA, ...mix, schr: wSum ? sum(schr.map(x => x[0] * x[1])) / wSum : null, sCount: schr.length, weighted: schr.some(x => x[1] !== 1) };
  }
  // Oberstufe: von Hand eingetragene SoMi-Quartalsnote (liegt in overrides, Schlüssel …|<Jahr>-Q1-somi)
  const somiQKey = (c, s, qKey) => `${c.id}|${s.id}|${termCfg().sy}-${qKey}-somi`;
  const somiQOf = (c, s, qKey) => { const o = S.data.overrides[somiQKey(c, s, qKey)]; return o && !o.deleted && o.value != null ? o : null; };
  // Kursübernahme: Ab c.takeover ist der Kurs meiner. Arbeiten des Vorgängers sind normale Arbeiten (prior: true) und
  // zählen wie jede andere. Die SoMi des Vorgängers (eine Note je Kind und Schuljahr, overrides …|<Jahr>-prior-somi)
  // zählt anteilig nach Schulwochen ohne Ferien: Sek I bezogen auf Halbjahr bzw. ganzes Schuljahr, Oberstufe nur im
  // angebrochenen Quartal (volle Quartale des Vorgängers als SoMi-Quartalsnote eintragen).
  function schoolWeeks(from, to) { // Wochen mit mindestens einem Schultag (Mo–Fr, nicht in den Ferien) zwischen from und to
    if (!from || !to || to < from) return 0;
    let n = 0;
    for (let w = weekKey(from); w <= to; w = addDaysISO(w, 7)) {
      for (let i = 0; i < 5; i++) { const d = addDaysISO(w, i); if (d >= from && d <= to && !holidayOn(d)) { n++; break; } }
    }
    return n;
  }
  function takeoverOf(c) { const tc = termCfg(), d = c && c.takeover; return d && d > tc.start && d <= tc.end ? d : null; }
  const priorKey = (c, s) => `${c.id}|${s.id}|${termCfg().sy}-prior-somi`;
  const priorSomiOf = (c, s) => { const o = S.data.overrides[priorKey(c, s)]; return o && !o.deleted && o.value != null ? o : null; };
  function priorShare(c, term) { // Anteil der Zeit vor der Übernahme an diesem Zeitraum (0–1)
    const tk = takeoverOf(c);
    if (!tk || tk <= term.from || term.parts) return 0;
    if (isSII(c) && (!term.quarter || tk > term.to)) return 0;
    const all = schoolWeeks(term.from, term.to);
    return all ? Math.min(1, schoolWeeks(term.from, addDaysISO(tk, -1)) / all) : 0;
  }
  function applyPrior(r, s, c, term) {
    const sh = priorShare(c, term);
    if (!sh) return r;
    const p = priorSomiOf(c, s);
    r.priorShare = sh; r.priorSomi = p ? p.value : null;
    if (!p) return r;
    r.ownSomi = r.somi;
    r.somi = r.somi != null && sh < 1 ? sh * p.value + (1 - sh) * r.somi : p.value;
    return r;
  }
  function priorTerm(c, t) { // Zeitraum, in dem die Vorgänger-SoMi zählt (bei Halbjahren der Oberstufe: das Quartal der Übernahme)
    const tk = takeoverOf(c);
    if (!tk || tk <= t.from) return null;
    if (!isSII(c)) return t;
    const q = termsFor(levelOf(c)).find(x => x.quarter && tk > x.from && tk <= x.to && (t.parts ? t.parts.includes(x.key) : x.key === t.key));
    return q || null;
  }
  function calc(s, term, c) {
    c = c || S.data.classes[s.classId];
    let r;
    if (term.parts) {
      const ts = termsFor(levelOf(c)).filter(t => term.parts.includes(t.key));
      const parts = ts.map(t => { const p = applyPrior(calcRaw(s, c, t.from, t.to), s, c, t), q = isSII(c) && somiQOf(c, s, t.key); if (q) { p.somiCalc = p.somi; p.somi = q.value; p.somiSet = true; } return p; });
      const all = calcRaw(s, c, term.from, term.to);
      const qs = parts.map(p => p.somi).filter(x => x != null);
      r = Object.assign(all, { somi: qs.length ? mean(qs) : null, quarterSomi: parts.map(p => p.somi), quarterSet: parts.map(p => !!p.somiSet) });
    } else {
      r = applyPrior(calcRaw(s, c, term.from, term.to), s, c, term);
      const q = term.quarter && isSII(c) && somiQOf(c, s, term.key);
      if (q) { r.somiCalc = r.somi; r.somi = q.value; r.somiSet = true; }
    }
    r.total = r.somi != null && r.schr != null ? (r.somi + r.schr) / 2 : (r.somi ?? r.schr);
    r.suggest = snap(c, r.total);
    const key = `${c.id}|${s.id}|${termCfg().sy}-${term.key}`;
    const ov = S.data.overrides[key];
    r.override = ov && !ov.deleted ? ov : null;
    r.final = r.override ? r.override.value : r.suggest;
    r.dir = null;
    if (r.override && r.suggest != null) {
      if (isSII(c)) { const d = toPoints(r.override.value) - toPoints(r.suggest); r.dir = d > 0 ? 'up' : d < 0 ? 'down' : null; }
      else { const d = r.override.value - r.suggest; r.dir = d < -1e-9 ? 'up' : d > 1e-9 ? 'down' : null; }
    }
    r.key = key;
    return r;
  }
  function warnInfo(c) {
    const lv = levelOf(c);
    const ts = termsFor(lv);
    const h1 = ts.find(t => t.key === 'HJ1'), h2 = ts.find(t => t.key === 'HJ2');
    const sy = termCfg().sy;
    return studentsOf(c.id).map(s => {
      const a = calc(s, h1, c), b = calc(s, h2, c);
      const hj1 = a.final;
      const w = S.data.warnings[`${c.id}|${s.id}|${sy}`];
      const warned = w && !w.deleted && w.warned ? w : null;
      let was4 = false, was56 = false, drift = false, border = false;
      if (hj1 != null) {
        if (isSII(c)) { const p = toPoints(hj1); was4 = p >= 5 && p <= 6; was56 = p < 5; } // Sek II: unter 5 Punkten = Defizit
        else { was4 = hj1 >= 3.7 - 1e-9 && hj1 <= 4.3 + 1e-9; was56 = hj1 > 4.3 + 1e-9; }
      }
      if (b.total != null) {
        if (isSII(c)) { const p = toPoints(b.total); drift = p < 5; border = p === 5 || p === 6; }
        else { drift = b.total >= 4.5; border = !drift && b.total >= 4.0; }
      }
      return { s, hj1, now: b.total, nowSuggest: b.suggest, was4, was56, drift, border, warned, key: `${c.id}|${s.id}|${sy}` };
    });
  }
  function warnSummary() {
    let open = 0, total = 0;
    for (const c of classesSorted()) for (const w of warnInfo(c)) {
      if (w.was4 || (!w.was56 && w.drift)) { total++; if (!w.warned && w.drift) open++; }
    }
    return { open, total };
  }
  const weekHasLessons = (cid, ws) => lessonsBetween(cid, ws, addDaysISO(ws, 4)).some(l => !l.cancelled && !l.away);
  function lessonWeek(cid, ws, dir) { // nächste (dir 1) bzw. vorige (dir -1) Woche mit Unterricht – Ferienwochen überspringen
    for (let i = 0, w = ws; i < 12; i++) { w = addDaysISO(w, 7 * dir); if (weekHasLessons(cid, w)) return w; }
    return addDaysISO(ws, 7 * dir);
  }
  const weekSkipped = (c, ws) => (c.skipWeeks || []).includes(ws);
  function missingGrades(ws) { // Kurse mit Unterricht in Woche ws, in denen mündliche Noten fehlen
    const we = addDaysISO(ws, 6);
    const out = [];
    for (const c of classesSorted().filter(x => !x.noOral && !weekSkipped(x, ws))) {
      const st = studentsOf(c.id);
      if (!st.length) continue;
      const ls = lessonsBetween(c.id, ws, we).filter(l => !l.cancelled);
      if (!ls.length) continue;
      const has = new Set(entriesOf(c.id, ws, we).map(e => e.studentId));
      const miss = st.filter(s => !has.has(s.id)).length;
      if (miss) out.push({ c, miss, total: st.length });
    }
    return out;
  }
  function weekCourseStatus(ws) { // je Kurs mit Unterricht in Woche ws: wie viele Kinder noch ohne Eintrag sind
    const we = addDaysISO(ws, 6);
    return classesSorted().filter(c => !c.noOral && !weekSkipped(c, ws) && studentsOf(c.id).length && weekHasLessons(c.id, ws)).map(c => {
      const st = studentsOf(c.id), has = new Set(entriesOf(c.id, ws, we).map(e => e.studentId));
      return { c, miss: st.filter(s => !has.has(s.id)).length, total: st.length };
    });
  }
  function reminderWeek() {
    const t = new Date();
    const wd = (t.getDay() + 6) % 7;
    const thisWeek = toISO(mondayOf(t));
    if (wd === 4 && t.getHours() >= 12 || wd >= 5) return thisWeek;
    return addDaysISO(thisWeek, -7);
  }
  function activeReminder() {
    const ws = reminderWeek();
    const r = S.data.reminders[ws];
    if (r && !r.deleted && (r.done || (r.snoozeUntil && now() < r.snoozeUntil))) return null;
    if (S.data.settings.planStart && ws < weekKey(S.data.settings.planStart)) return null;
    const miss = missingGrades(ws);
    return miss.length ? { ws, miss, snoozed: r?.snoozeCount || 0 } : null;
  }

  /* =====================================================================
     Speichern & Änderungen
     ===================================================================== */
  let persistChain = Promise.resolve();
  function persistLocal() {
    persistChain = persistChain.then(async () => {
      if (!S.data || !Vault.password) return;
      const blob = await Vault.encrypt({ data: S.data, device: S.device });
      try { localStorage.setItem(LS_VAULT, JSON.stringify(blob)); }
      catch { toast('Speichern auf dem Gerät fehlgeschlagen (Speicher voll?)', { error: true }); }
    }).catch(err => { console.error(err); toast('Fehler beim Speichern', { error: true }); });
    return persistChain;
  }
  function commit(fn, { sync = true } = {}) {
    entCache.src = null; untisCache = null;
    fn(S.data);
    hydrateNames();
    render();
    persistLocal();
    if (sync) scheduleSync();
  }
  const weekMiss = (cid, ws) => weekCourseStatus(ws).find(x => x.c.id === cid)?.miss || 0;
  function addEntry({ sid, cid, kind = 'note', grade = null, date, note = '' }) {
    const ws0 = weekKey(date), missBefore = weekMiss(cid, ws0);
    // Nur ein Eintrag pro Kind und Termin: vorhandenen Eintrag an diesem Tag ersetzen statt einen zweiten anzulegen
    const dups = Object.values(S.data.entries).filter(x => !x.deleted && x.classId === cid && x.studentId === sid && x.date === date);
    const prev = entryOn(cid, sid, date);
    const e = { id: prev ? prev.id : uid(), classId: cid, studentId: sid, date, kind, grade: kind === 'note' ? grade : null,
      note: note || (prev?.note ?? ''), createdAt: prev?.createdAt || now(), updatedAt: now() };
    commit(d => { for (const x of dups) if (x.id !== e.id) d.entries[x.id] = { id: x.id, deleted: true, updatedAt: now() }; d.entries[e.id] = e; });
    Object.defineProperty(e, 'prev', { value: prev ? Object.assign({}, prev) : null, enumerable: false });
    if (missBefore && !weekMiss(cid, ws0)) setTimeout(() => notenFertig(cid, ws0, e), 450); // letztes Kind: Eintragung schließen
    return e;
  }
  function notenFertig(cid, ws, e) {
    if (S.view !== 'kurse' || S.courseId !== cid || S.courseTab !== 'muendlich' || weekMiss(cid, ws)) return;
    const c = S.data.classes[cid];
    try { weeklyGradeTodo(); } catch { /* egal */ }
    const rest = weekCourseStatus(ws).filter(x => x.miss).length;
    S.view = 'start'; S.courseId = null; S.rSel = null; S.cardIdx = 0; saveUI(); render(); window.scrollTo(0, 0);
    toast(`${clsLabel(c)}: alle Noten für KW ${isoWeek(parseISO(ws))} eingetragen${rest ? ` · noch ${plural(rest, 'Kurs', 'Kurse')} offen` : ''}`,
      { ms: 6000, undo: () => { undoEntry(e); openNoten(cid, e.date); } });
  }
  function undoEntry(e) { // Rückgängig: vorherigen Eintrag wiederherstellen bzw. neuen entfernen
    if (e.prev) commit(d => { d.entries[e.id] = Object.assign({}, e.prev, { updatedAt: now() }); });
    else removeEntry(e.id, false);
  }
  const entryToast = (e, name) => e.prev
    ? `${WD[wdOf(e.date)]} ${fmtISO(e.date)}: ${labelEntry(e.prev)} → ${labelEntry(e)} für ${name} (geändert)`
    : `${labelEntry(e)} für ${name}`;
  function dedupeEntries() { // einmalig beim Entsperren: doppelte Einträge (gleiches Kind, gleicher Tag) bereinigen
    const keep = new Set(liveEntries().map(e => e.id));
    const extra = Object.values(S.data.entries).filter(e => !e.deleted && !keep.has(e.id));
    if (!extra.length) return 0;
    commit(d => { for (const x of extra) d.entries[x.id] = { id: x.id, deleted: true, updatedAt: now() }; });
    return extra.length;
  }
  function removeEntry(id, withUndo) {
    const orig = S.data.entries[id];
    if (!orig) return;
    const copy = Object.assign({}, orig);
    commit(d => { d.entries[id] = { id, deleted: true, updatedAt: now() }; });
    if (withUndo) toast('Eintrag gelöscht', { undo: () => commit(d => { d.entries[id] = Object.assign(copy, { updatedAt: now() }); }) });
  }
  function saveUI() {
    try { localStorage.setItem(LS_UI, JSON.stringify({ classId: S.classId, mode: S.mode, view: S.view, courseId: S.courseId, startMenu: S.startMenu, nameSort: S.nameSort, autoNext: S.autoNext, kaMode: S.kaMode })); } catch { /* egal */ }
  }
  function loadUI() {
    try {
      const u = JSON.parse(localStorage.getItem(LS_UI) || '{}');
      if (u.classId) S.classId = u.classId;
      if (u.mode) S.mode = u.mode;
      if (['nach', 'vor'].includes(u.nameSort)) S.nameSort = u.nameSort;
      if (u.autoNext === false) S.autoNext = false;
      if (u.kaMode === 'karte') S.kaMode = 'karte';
      if (u.view && ['start', 'heute', 'woche', 'termine', 'kurse', 'jahr', 'mehrarbeit', 'mehr', 'todos'].includes(u.view)) S.view = u.view;
      if (u.startMenu === false) S.startMenu = false;
      if (u.courseId) S.courseId = u.courseId;
    } catch { /* egal */ }
  }
  function hasVault() { try { return !!localStorage.getItem(LS_VAULT); } catch { return false; } }
  function requestPersist() { try { navigator.storage?.persist?.(); } catch { /* egal */ } }

  /* =====================================================================
     GitHub-Synchronisierung (nur verschlüsselte Daten verlassen das Gerät)
     ===================================================================== */
  const GH = {
    base: 'https://api.github.com',
    url(g, sub = '') { return `${this.base}/repos/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.repo)}${sub}`; },
    contentsUrl(g) { return this.url(g, '/contents/' + g.path.split('/').map(encodeURIComponent).join('/')); },
    async req(g, url, opts = {}) {
      try {
        return await fetch(url, Object.assign({}, opts, {
          cache: 'no-store',
          headers: Object.assign({ Accept: 'application/vnd.github+json', Authorization: `Bearer ${g.token}` }, opts.headers || {})
        }));
      } catch {
        const e = new Error(navigator.onLine === false ? 'Offline – wird später synchronisiert.' : 'Keine Verbindung zu GitHub.');
        e.code = 'NET'; throw e;
      }
    },
    async fail(r) {
      let msg = '';
      try { msg = (await r.json()).message || ''; } catch { /* egal */ }
      const map = {
        401: 'Token ungültig oder abgelaufen.',
        403: 'Zugriff verweigert – Token-Rechte prüfen („Contents: Read and write“).',
        404: 'Repository nicht gefunden – Name und Token-Freigabe prüfen.'
      };
      const e = new Error(map[r.status] || `GitHub-Fehler ${r.status}${msg ? ': ' + msg : ''}`);
      e.status = r.status; throw e;
    },
    async checkRepo(g) {
      const r = await this.req(g, this.url(g));
      if (!r.ok) await this.fail(r);
      const j = await r.json();
      if (!j.private) {
        const e = new Error('Das Repository ist öffentlich. Aus Datenschutzgründen wird nur mit einem privaten Repository synchronisiert.');
        e.code = 'PUBLIC'; throw e;
      }
      return j;
    },
    async get(g) {
      const u = this.contentsUrl(g);
      const r = await this.req(g, u);
      if (r.status === 404) return null;
      if (!r.ok) await this.fail(r);
      const j = await r.json();
      let text;
      if (j.encoding === 'base64' && j.content) text = unutf8(b64ToBytes(j.content));
      else {
        const r2 = await this.req(g, u, { headers: { Accept: 'application/vnd.github.raw+json' } });
        if (!r2.ok) await this.fail(r2);
        text = await r2.text();
      }
      let blob;
      try { blob = JSON.parse(text); } catch { throw new Error('Die Datei im Repository ist keine Notenheft-Datei.'); }
      return { sha: j.sha, blob };
    },
    async put(g, blob, sha) {
      const body = { message: `Notenheft-Sync ${new Date().toISOString()}`, content: bytesToB64(utf8(JSON.stringify(blob))) };
      if (sha) body.sha = sha;
      const r = await this.req(g, this.contentsUrl(g), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r.status === 409 || r.status === 422) return 'conflict';
      if (!r.ok) await this.fail(r);
      return 'ok';
    },
    // Kleine Klartext-Dateien (nur ohne Personenbezug, z. B. push/status.json)
    async getText(g, path) {
      const r = await this.req(g, this.url(g, '/contents/' + path.split('/').map(encodeURIComponent).join('/')));
      if (r.status === 404) return null;
      if (!r.ok) await this.fail(r);
      const j = await r.json();
      return { sha: j.sha, text: unutf8(b64ToBytes((j.content || '').replace(/\s+/g, ''))) };
    },
    async putText(g, path, text, message) {
      const old = await this.getText(g, path);
      const body = { message, content: bytesToB64(utf8(text)) };
      if (old) { if (old.text === text) return 'same'; body.sha = old.sha; }
      const r = await this.req(g, this.url(g, '/contents/' + path.split('/').map(encodeURIComponent).join('/')), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) await this.fail(r);
      return 'ok';
    },
    async del(g, path, message) {
      const old = await this.getText(g, path);
      if (!old) return;
      const r = await this.req(g, this.url(g, '/contents/' + path.split('/').map(encodeURIComponent).join('/')), { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, sha: old.sha }) });
      if (!r.ok && r.status !== 404) await this.fail(r);
    },
    // Eingang des Klausurmanagers: Dateiliste eines Ordners im selben privaten Repo
    async list(g, dir) {
      const r = await this.req(g, this.url(g, '/contents/' + dir.split('/').map(encodeURIComponent).join('/')));
      if (r.status === 404) return [];
      if (!r.ok) await this.fail(r);
      const j = await r.json();
      return Array.isArray(j) ? j.filter(f => f.type === 'file') : [];
    }
  };
  function parseGh(owner, repo, path, token) {
    owner = (owner || '').trim();
    repo = (repo || '').trim().replace(/\.git$/, '');
    const m = repo.match(/github\.com\/([^/]+)\/([^/?#]+)/) || repo.match(/^([^/\s]+)\/([^/\s]+)$/);
    if (m) { owner = m[1]; repo = m[2].replace(/\.git$/, ''); }
    path = (path || '').trim().replace(/^\/+/, '') || 'notenheft.enc.json';
    return { owner, repo, path, token: (token || '').trim() };
  }
  const ghReady = () => { const g = S.device?.gh; return !!(g && g.owner && g.repo && g.token); };

  function scheduleSync(delay = 6000) {
    if (!ghReady()) return;
    clearTimeout(S.sync.timer);
    if (!S.sync.running) S.sync.state = 'pending';
    renderSyncBadge();
    S.sync.timer = setTimeout(() => { S.sync.timer = null; syncNow(); }, delay);
  }
  function syncNow({ force = false } = {}) {
    if (!S.data || !ghReady()) return Promise.resolve();
    clearTimeout(S.sync.timer); S.sync.timer = null;
    if (S.sync.running) { S.sync.again = true; return S.sync.promise; }
    if (!force && S.sync.state === 'pwchanged') return Promise.resolve();
    S.sync.running = true; S.sync.state = 'running'; renderSyncBadge();
    S.sync.promise = (async () => {
      const g = S.device.gh;
      try {
        if (!S.sync.repoOk) { await GH.checkRepo(g); S.sync.repoOk = true; }
        let done = false;
        for (let attempt = 0; attempt < 4 && !done; attempt++) {
          const remote = await GH.get(g);
          let rdata = null;
          if (remote) {
            let obj;
            try { obj = await Vault.decrypt(remote.blob); }
            catch (e) {
              if (e.code === 'WRONG_PW' && S.device.oldPw) obj = await Vault.decrypt(remote.blob, S.device.oldPw);
              else throw e;
            }
            rdata = normalizeData(obj.data);
          }
          if (!S.data) return;
          const merged = rdata ? mergeData(S.data, rdata) : S.data;
          migrateNames(merged); // falls ein älteres Gerät noch Klarnamen hochgeladen hat
          const mc = canon(merged);
          if (mc !== canon(S.data)) { S.data = merged; hydrateNames(); persistLocal(); softRender(); }
          const needPush = !rdata || mc !== canon(rdata) || !!S.device.oldPw;
          if (needPush) {
            const blob = await Vault.encrypt({ data: merged });
            const res = await GH.put(g, blob, remote?.sha);
            if (res === 'conflict') { await sleep(400 + attempt * 600); continue; }
          }
          if (S.device.oldPw) { S.device.oldPw = null; persistLocal(); }
          done = true;
        }
        if (!done) throw new Error('Konflikt beim Speichern – bitte erneut versuchen.');
        S.sync.state = 'ok'; S.sync.last = now(); S.sync.msg = '';
        kmInbox({ force }).catch(e => console.warn('Klausurmanager:', e));
        try { weeklyGradeTodo(); } catch (e) { console.warn('Noten-To-do:', e); }
        try { maAntragTodo(); } catch (e) { console.warn('Mehrarbeit-To-do:', e); }
        try { examTodos(); } catch (e) { console.warn('Prüfungs-To-do:', e); }
        try { zeugnisSicherungTodo(); } catch (e) { console.warn('Sicherungs-To-do:', e); }
        pushStatusWrite().catch(e => console.warn('Push-Status:', e));
        ewhCatalogRefresh().then(() => softRender()).catch(e => console.warn('Katalog:', e));
        pcExport().catch(e => console.warn('PC-Termine:', e));
        if (!S.sync.nameHint && missingNames()) { S.sync.nameHint = true; toast(`Auf diesem Gerät fehlen ${missingNames()} Namen – Mehr → Einstellungen → „Namen aus Kürzel-Tabelle“.`, { ms: 7000 }); }
      } catch (e) {
        console.warn('Sync:', e);
        if (e.code === 'WRONG_PW') { S.sync.state = 'pwchanged'; S.sync.msg = 'Die Daten im GitHub-Speicher sind mit einem anderen Passwort verschlüsselt.'; }
        else if (e.code === 'NET') { S.sync.state = 'offline'; S.sync.msg = e.message; }
        else {
          S.sync.state = 'error'; S.sync.msg = e.message;
          if (e.code === 'PUBLIC' || [401, 403, 404].includes(e.status)) S.sync.repoOk = false;
        }
      } finally {
        S.sync.running = false;
        renderSyncBadge();
        if (S.sync.again && S.data) { S.sync.again = false; setTimeout(() => syncNow(), 50); }
      }
    })();
    return S.sync.promise;
  }

  /* =====================================================================
     Excel-Import (Ganzjahresplanung.xlsx) – eigener, kleiner XLSX-Leser
     ===================================================================== */
  const colIndex = ref => { let n = 0; for (const ch of ref) { if (ch >= 'A' && ch <= 'Z') n = n * 26 + ch.charCodeAt(0) - 64; else break; } return n - 1; };
  async function readXlsx(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Das ist keine gültige Excel-Datei (.xlsx).');
    const n = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      files[unutf8(buf.subarray(p + 46, p + 46 + nlen))] = { method, csize, off };
      p += 46 + nlen + elen + clen;
    }
    const read = async name => {
      const f = files[name];
      if (!f) return null;
      const start = f.off + 30 + dv.getUint16(f.off + 26, true) + dv.getUint16(f.off + 28, true);
      const data = buf.subarray(start, start + f.csize);
      if (f.method === 0) return unutf8(data);
      if (f.method !== 8) throw new Error('Nicht unterstützte Excel-Kompression.');
      const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return unutf8(new Uint8Array(await new Response(s).arrayBuffer()));
    };
    const xml = s => new DOMParser().parseFromString(s, 'application/xml');
    const textOf = el => [...el.getElementsByTagName('t')].filter(t => ['si', 'r', 'is'].includes(t.parentNode.localName)).map(t => t.textContent).join('');
    const wbXml = await read('xl/workbook.xml');
    if (!wbXml) throw new Error('Das ist keine gültige Excel-Datei (.xlsx).');
    const wb = xml(wbXml);
    const relMap = {};
    for (const r of xml(await read('xl/_rels/workbook.xml.rels') || '<x/>').getElementsByTagName('Relationship')) relMap[r.getAttribute('Id')] = r.getAttribute('Target');
    const ss = [];
    const sst = await read('xl/sharedStrings.xml');
    if (sst) for (const si of xml(sst).getElementsByTagName('si')) ss.push(textOf(si));
    const sheets = {};
    for (const s of wb.getElementsByTagName('sheet')) {
      const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      let target = relMap[rid];
      if (!target) continue;
      target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
      const doc = xml(await read(target) || '<x/>');
      const rows = [];
      for (const row of doc.getElementsByTagName('row')) {
        const arr = rows[+row.getAttribute('r') - 1] = [];
        for (const c of row.getElementsByTagName('c')) {
          const t = c.getAttribute('t');
          const v = c.getElementsByTagName('v')[0]?.textContent;
          let val = null;
          if (t === 's') val = ss[+v] ?? null;
          else if (t === 'inlineStr') val = textOf(c);
          else if (t === 'str') val = v ?? null;
          else if (t === 'b') val = v === '1';
          else if (t === 'e') val = null;
          else if (v != null && v !== '') val = +v;
          arr[colIndex(c.getAttribute('r'))] = val;
        }
      }
      sheets[s.getAttribute('name')] = rows;
    }
    return sheets;
  }
  const normH = s => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  function sheetTable(sheets, nameStart, required) {
    const key = Object.keys(sheets).find(k => normH(k).startsWith(normH(nameStart)));
    if (!key) return [];
    const rows = sheets[key];
    const need = required.map(normH);
    let hi = -1, cols = null;
    for (let i = 0; i < rows.length && hi < 0; i++) {
      const r = (rows[i] || []).map(normH);
      const idx = need.map(h => r.findIndex(c => c && c.startsWith(h)));
      if (idx.every(x => x >= 0)) { hi = i; cols = r; }
    }
    if (hi < 0) return [];
    const out = [];
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.every(v => v == null || v === '')) continue;
      const o = {};
      cols.forEach((h, j) => { if (h) o[h] = r[j]; });
      out.push(o);
    }
    return out;
  }
  const pick = (o, h) => { const k = Object.keys(o).find(x => x.startsWith(normH(h))); return k ? o[k] : null; };
  function xlDate(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }
    const m = String(v).match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
    const m2 = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m2 ? `${m2[1]}-${m2[2]}-${m2[3]}` : null;
  }
  const xlTime = v => typeof v === 'number' ? minToTime(Math.round((v % 1) * 1440)) : null;
  function splitCourse(s) {
    const str = String(s || '').trim();
    const m = str.match(/^(.+?)\s+[–—-]\s+(.+)$/);
    return m ? { name: m[1].trim(), subject: m[2].trim() } : { name: str, subject: '' };
  }
  function parsePeriods(s) {
    const m = String(s ?? '').match(/(\d+)\s*(?:[–—-]\s*(\d+))?/);
    if (!m) return null;
    const from = +m[1], to = m[2] ? +m[2] : from;
    return from >= 1 && to >= from && to <= 14 ? { from, to } : null;
  }
  const WD_MAP = { mo: 1, di: 2, mi: 3, do: 4, fr: 5 };
  const kindOf = s => {
    const t = normH(s);
    if (t.startsWith('klausur')) return 'Klausur';
    if (t.startsWith('klassenarbeit')) return 'Klassenarbeit';
    if (t.includes('münd') || t.includes('mund')) return 'Mündliche Prüfung';
    if (t.includes('vokabel')) return 'Vokabeltest';
    if (t.includes('test')) return 'Test';
    return s ? String(s).trim() : 'Sonstiges';
  };

  function buildImport(sheets) {
    const courseKey = s => { const c = splitCourse(s); return (c.name + '|' + c.subject).toLowerCase(); };
    const courses = new Map();
    const addCourse = (s, room) => {
      if (!s) return null;
      const k = courseKey(s);
      if (!courses.has(k)) courses.set(k, { ...splitCourse(s), room: room || '', slots: [] });
      const c = courses.get(k);
      if (room && !c.room) c.room = room;
      return c;
    };
    for (const r of sheetTable(sheets, 'Raster', ['Kurs', 'Wochentag', 'Stunde'])) {
      const c = addCourse(pick(r, 'kurs'), pick(r, 'raum'));
      const wd = WD_MAP[normH(pick(r, 'wochentag')).slice(0, 2)];
      const pr = parsePeriods(pick(r, 'stunde'));
      if (c && wd && pr) c.slots.push({ wd, from: pr.from, to: pr.to, room: pick(r, 'raum') || '' });
    }
    const starts = {};
    let planStart = null;
    for (const r of sheetTable(sheets, 'Termine', ['Kurs', 'Datum', 'Stunde'])) {
      const c = addCourse(pick(r, 'kurs'), pick(r, 'raum'));
      const d = xlDate(pick(r, 'datum'));
      if (d && (!planStart || d < planStart)) planStart = d;
      const pr = parsePeriods(pick(r, 'stunde'));
      const t = xlTime(pick(r, 'beginn'));
      if (pr && t) starts[pr.from] = t;
      if (c && pr && d && !c.slots.length) {
        const wd = wdOf(d) + 1;
        if (!c.derived) c.derived = new Map();
        c.derived.set(`${wd}|${pr.from}|${pr.to}`, { wd, from: pr.from, to: pr.to, room: pick(r, 'raum') || '' });
      }
    }
    for (const c of courses.values()) { if (!c.slots.length && c.derived) c.slots = [...c.derived.values()]; delete c.derived; }
    const events = [];
    for (const r of sheetTable(sheets, 'Countdown', ['Kurs', 'Art', 'Datum'])) {
      const d = xlDate(pick(r, 'datum'));
      const kurs = pick(r, 'kurs');
      if (!d || !kurs) continue;
      addCourse(kurs);
      const kind = kindOf(pick(r, 'art'));
      events.push({ id: 'imp-p-' + hash(`${courseKey(kurs)}|${d}|${kind}`), type: 'pruefung', kind, date: d, course: courseKey(kurs), note: String(pick(r, 'bemerkung') || '').trim() });
    }
    for (const r of sheetTable(sheets, 'Ausf', ['Datum', 'Kurs', 'Grund'])) {
      const d = xlDate(pick(r, 'datum'));
      if (!d) continue;
      const kurs = pick(r, 'kurs');
      if (kurs) addCourse(kurs);
      events.push({ id: 'imp-a-' + hash(`${kurs ? courseKey(kurs) : '*'}|${d}`), type: 'ausfall', date: d, course: kurs ? courseKey(kurs) : null, note: String(pick(r, 'grund') || '').trim() });
    }
    const holidays = [];
    for (const r of sheetTable(sheets, 'Ferien', ['Ferien', 'Von', 'Bis'])) {
      const name = String(pick(r, 'ferien') || '').trim();
      const from = xlDate(pick(r, 'von')), to = xlDate(pick(r, 'bis'));
      if (!name || !from || !to) continue;
      holidays.push({ id: 'imp-h-' + hash(`${name}|${from}`), name, from, to });
    }
    return { courses: [...courses.values()], events, holidays, starts, planStart };
  }

  async function importPlanning(file) {
    if (!file) return;
    let plan;
    try {
      const sheets = await readXlsx(file);
      if (sheets['_Notenheft']) return toast('Diese Ganzjahresplanung wird automatisch aus dem Notenheft erzeugt – Änderungen bitte direkt im Notenheft eintragen.', { error: true, ms: 7000 });
      plan = buildImport(sheets);
    }
    catch (e) { console.warn(e); return toast(e.message || 'Datei konnte nicht gelesen werden', { error: true }); }
    if (!plan.courses.length && !plan.events.length && !plan.holidays.length) return toast('In der Datei wurden keine passenden Tabellenblätter gefunden.', { error: true });
    const existing = classesSorted();
    const findCls = pc => existing.find(c => c.name.toLowerCase() === pc.name.toLowerCase() && (c.subject || '').toLowerCase() === pc.subject.toLowerCase());
    const newCount = plan.courses.filter(pc => !findCls(pc)).length;
    const slotCount = sum(plan.courses.map(c => c.slots.length));
    const exams = plan.events.filter(e => e.type === 'pruefung').length;
    const aus = plan.events.filter(e => e.type === 'ausfall').length;
    const ok = await openModal({
      title: 'Ganzjahresplanung importieren',
      body: `<div class="import-sum">
          <div><strong>${plan.courses.length}</strong><span>Kurse${newCount ? ` (${newCount} neu)` : ''}</span></div>
          <div><strong>${slotCount}</strong><span>Blöcke im Stundenplan</span></div>
          <div><strong>${exams}</strong><span>Prüfungen</span></div>
          <div><strong>${aus}</strong><span>Ausfälle</span></div>
          <div><strong>${plan.holidays.length}</strong><span>Ferienzeiträume</span></div>
          <div><strong>${Object.keys(plan.starts).length}</strong><span>Stundenzeiten</span></div>
        </div>
        <p class="muted small">Vorhandene Kurse mit gleichem Namen werden aktualisiert (Stundenplan und Raum), Schülerlisten und Noten bleiben unverändert. Du kannst die Datei später erneut importieren – Einträge werden dann aktualisiert statt doppelt angelegt.</p>`,
      actions: [{ label: 'Abbrechen', value: false }, { label: 'Importieren', cls: 'primary', value: true }]
    });
    if (!ok) return;
    // Hat sich der Stundenplan eines vorhandenen Kurses geändert? Dann „gültig ab“ abfragen.
    const sig = sl => sl.map(x => `${x.wd}|${x.from}|${x.to}`).sort().join(',');
    const changed = plan.courses.filter(pc => { const c = findCls(pc); if (!c || !pc.slots.length) return false; const cur = (c.slots || []).filter(x => !x.validTo || x.validTo >= todayISO()); return cur.length && sig(cur) !== sig(pc.slots); });
    let validFrom = null;
    if (changed.length) {
      const nextMon = addDaysISO(toISO(mondayOf(new Date())), 7);
      validFrom = await openModal({
        title: 'Neuer Stundenplan – gültig ab?',
        body: `<p>Für ${changed.map(pc => `<strong>${esc(pc.name)} ${esc(pc.subject)}</strong>`).join(', ')} unterscheidet sich der Stundenplan vom bisherigen.</p>
          <label class="field"><span>Neuer Stundenplan gilt ab</span><input type="date" id="m-vf" value="${nextMon}"></label>
          <p class="muted small">Bis zum Vortag gilt der alte Plan weiter – vergangene Stunden, Ausfälle und Statistiken bleiben dadurch richtig.</p>`,
        actions: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', cls: 'primary', run: root => root.querySelector('#m-vf').value || false }]
      });
      if (!validFrom) return;
    }
    commit(d => {
      const t = now();
      const idByKey = {};
      for (const pc of plan.courses) {
        let c = findCls(pc);
        if (c) {
          let slots = c.slots || [];
          if (pc.slots.length) {
            if (validFrom && changed.includes(pc)) {
              const dayBefore = addDaysISO(validFrom, -1);
              slots = slots.filter(x => !x.validFrom || x.validFrom < validFrom).map(x => (!x.validTo || x.validTo > dayBefore) ? Object.assign({}, x, { validTo: dayBefore }) : x)
                .concat(pc.slots.map(x => Object.assign({}, x, { validFrom })));
            } else if (!changed.includes(pc)) {
              slots = slots.filter(x => x.validTo && x.validTo < todayISO()).concat(pc.slots.map(x => { const o = (c.slots || []).find(y => y.wd === x.wd && y.from === x.from && y.to === x.to && (!y.validTo || y.validTo >= todayISO())); return Object.assign({}, x, o && o.validFrom ? { validFrom: o.validFrom } : {}); }));
            }
          }
          d.classes[c.id] = Object.assign({}, d.classes[c.id], { room: pc.room || c.room || '', slots, updatedAt: t });
        } else {
          const id = uid();
          const level = guessLevel(pc.name);
          c = d.classes[id] = { id, name: pc.name, subject: pc.subject, room: pc.room, color: nextColor(), slots: pc.slots, level, vocab: level === 'SI' && /englisch|franz|latein|spanisch/i.test(pc.subject), updatedAt: t };
          existing.push(c);
        }
        idByKey[(pc.name + '|' + pc.subject).toLowerCase()] = c.id;
      }
      for (const ev of plan.events) {
        const classId = ev.course ? idByKey[ev.course] || null : null;
        const cur = d.events[ev.id];
        d.events[ev.id] = Object.assign({}, cur && !cur.deleted ? cur : {}, { id: ev.id, type: ev.type, kind: ev.kind || null, date: ev.date, classId, note: ev.note, updatedAt: t });
      }
      for (const h of plan.holidays) d.holidays[h.id] = { ...h, updatedAt: t };
      const P = d.settings.periods.map(p => ({ ...p }));
      for (const [n, start] of Object.entries(plan.starts)) {
        const i = +n - 1;
        while (P.length <= i) P.push({ start: '', end: '' });
        const keepEnd = P[i]?.end && timeToMin(P[i].end) > timeToMin(start) && timeToMin(P[i].end) - timeToMin(start) <= 60;
        P[i] = { start, end: keepEnd ? P[i].end : minToTime(timeToMin(start) + 45) };
      }
      d.settings = Object.assign({}, d.settings, { periods: P, planStart: plan.planStart || d.settings.planStart, updatedAt: t });
    });
    toast('Ganzjahresplanung importiert');
  }

  /* =====================================================================
     Symbole
     ===================================================================== */
  const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    home: '<path d="M3 11 12 3l9 8"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-6h4v6"/>',
    today: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/><circle cx="12" cy="15.5" r="1.6" fill="currentColor"/>',
    grid: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    book: '<path d="M4 19.5V5a2 2 0 0 1 2-2h14v16H6.5A2.5 2.5 0 0 0 4 21.5v-2Z"/><path d="M8 7h8M8 11h6"/>',
    more: '<circle cx="5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="19" cy="12" r="1.7" fill="currentColor"/>',
    chart: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-9"/>',
    users: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1"/><path d="M16 4.1a4 4 0 0 1 0 7.8M22 21v-1a5 5 0 0 0-3.5-4.8"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9Z"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    cards: '<rect x="3" y="5" width="14" height="16" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v14"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    upload: '<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>',
    pencil: '<path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
    key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
    calc: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h8"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    pin: '<path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="10" r="2.5"/>',
    flag: '<path d="M4 22V4M4 4h13l-2 4 2 4H4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    face: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9v1M15 9v1M12 9v4h-1M9 16c1.5 1 4.5 1 6 0"/>',
    sheet: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 3v18"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    todo: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/>',
    swap: '<path d="m7 4-4 4 4 4"/><path d="M3 8h13"/><path d="m17 12 4 4-4 4"/><path d="M21 16H8"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
    exam: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
    cal: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 9h18M8 13.5h3M8 17h7"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    week: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 9v12M13 9v12M18 9v12"/>',
    year: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 9h18M7 13h2M11 13h2M15 13h2M7 17h2M11 17h2M15 17h2"/>',
    award: '<circle cx="12" cy="9" r="6"/><path d="m8.2 13.8-1.7 7.2L12 18l5.5 3-1.7-7.2"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>'
  };
  const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

  /* =====================================================================
     Dialoge & Hinweise
     ===================================================================== */
  function openModal({ title, body = '', actions = [{ label: 'OK', cls: 'primary', value: true }], mount, autofocus = false }) {
    return new Promise(resolve => {
      const root = $('#modal-root');
      root.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="modal-grip"></div>
        <h2>${esc(title)}</h2><div class="modal-body">${body}</div>
        <div class="modal-actions">${actions.map((a, i) => `<button type="button" class="btn ${a.cls || ''}" data-mi="${i}">${esc(a.label)}</button>`).join('')}</div>
      </div></div>`;
      const onKey = e => {
        if (e.key === 'Escape') close(null);
        if (e.key === 'Enter' && e.target.matches('input:not([type=checkbox]):not([type=radio])')) {
          e.preventDefault();
          const p = actions.findIndex(a => (a.cls || '').includes('primary'));
          if (p >= 0) root.querySelector(`[data-mi="${p}"]`).click();
        }
      };
      let closed = false;
      // Hintergrund festhalten, solange das Fenster offen ist (sonst scrollt er beim Wischen mit)
      const bs = document.body.style, scrollY = window.scrollY, lockedHere = bs.position !== 'fixed';
      if (lockedHere) Object.assign(bs, { position: 'fixed', top: `-${scrollY}px`, left: '0', right: '0' });
      const unlockBg = () => { if (!lockedHere) return; Object.assign(bs, { position: '', top: '', left: '', right: '' }); window.scrollTo(0, scrollY); };
      const close = v => { if (closed) return; closed = true; document.removeEventListener('keydown', onKey, true); root.innerHTML = ''; root.close = null; unlockBg(); resolve(v); };
      document.addEventListener('keydown', onKey, true);
      root.querySelector('.modal-backdrop').addEventListener('click', e => { if (e.target.classList.contains('modal-backdrop')) close(null); });
      root.querySelectorAll('[data-mi]').forEach(b => b.addEventListener('click', async () => {
        const a = actions[+b.dataset.mi];
        if (a.run) {
          b.disabled = true;
          let r;
          try { r = await a.run(root); } finally { b.disabled = false; }
          if (r === false) return;
          close(r === undefined ? a.value : r);
        } else close(a.value === undefined ? null : a.value);
      }));
      root.close = close;
      // Nach unten wischen schließt das Fenster (wie Abbrechen)
      const m = root.querySelector('.modal');
      let y0 = null, dy = 0;
      m.addEventListener('touchstart', e => { y0 = m.scrollTop <= 0 && !e.target.closest('textarea, select, input[type=range]') ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
      m.addEventListener('touchmove', e => { if (y0 == null) return; dy = e.touches[0].clientY - y0; if (dy > 0) { if (e.cancelable) e.preventDefault(); m.style.transform = `translateY(${dy}px)`; m.style.transition = 'none'; } }, { passive: false });
      m.addEventListener('touchend', () => { if (y0 == null) return; m.style.transition = ''; if (dy > 90) close(null); else m.style.transform = ''; y0 = null; });
      if (mount) mount(root, close);
      if (autofocus) setTimeout(() => root.querySelector('input, textarea')?.focus(), 60);
    });
  }
  const closeModal = () => { const r = $('#modal-root'); if (r.close) r.close(null); r.innerHTML = ''; };
  // Kein Zoomen per Doppeltippen oder zwei Fingern
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('touchmove', e => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
  const confirmDialog = (title, text, okLabel = 'OK', danger = false) => openModal({
    title, body: `<p>${text}</p>`,
    actions: [{ label: 'Abbrechen', value: false }, { label: okLabel, cls: danger ? 'danger-fill' : 'primary', value: true }]
  });
  function modalErr(root, msg) { const p = root.querySelector('.err'); if (p) { p.textContent = msg; p.hidden = false; } }
  function shake(el) { if (!el) return; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }

  let toastTimer;
  function toast(msg, { undo, error = false, ms = 3200 } = {}) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button class="toast-btn" type="button">Rückgängig</button>' : ''}`;
    t.className = 'show' + (error ? ' error' : '');
    const hide = () => { t.className = ''; };
    if (undo) t.querySelector('.toast-btn').addEventListener('click', () => { hide(); undo(); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hide, undo || error ? 5000 : ms);
  }

  /* =====================================================================
     Grundgerüst
     ===================================================================== */
  const TABS = [['start', 'Cockpit', 'home'], ['planer', 'Plan', 'week'], ['neu', 'Eintragen', 'plus'], ['kurse', 'Kurse', 'book'], ['mehr', 'Mehr', 'more']];
  const TAB_OF = { neu: 'neu', start: 'start', heute: 'start', todos: 'start', fehlend: 'kurse', woche: 'planer', termine: 'planer', jahr: 'planer', mehrarbeit: 'planer', kurse: 'kurse', mehr: 'mehr' };
  const PLANER = [['woche', 'Woche'], ['termine', 'Termine'], ['jahr', 'Jahr'], ['mehrarbeit', 'Mehrarbeit']];
  const planerSeg = () => `<div class="seg full planer-seg">${PLANER.map(([k, l]) => `<button type="button" data-action="goto" data-view="${k}" class="${S.view === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const canHover = () => matchMedia('(hover: hover)').matches;

  /* ---------- Zurück-Navigation (Wischen vom linken Rand, Browser-/Android-Zurück, Zurück-Knopf) ---------- */
  const USE_HISTORY = true;
  const NAV_KEYS = ['view', 'courseId', 'courseTab', 'detailStudent', 'assessId', 'zTab', 'todoFilter'];
  const Nav = { stack: [], last: null, skip: false, hist: 0 };
  function trackNav() {
    const snap = {};
    for (const k of NAV_KEYS) snap[k] = S[k] ?? null;
    const key = JSON.stringify(snap);
    if (Nav.last && key !== Nav.last.key && !Nav.skip) {
      Nav.stack.push({ ...Nav.last.snap, y: window.scrollY });
      if (Nav.stack.length > 40) Nav.stack.shift();
      if (USE_HISTORY) { try { history.pushState({ nh: Nav.stack.length }, ''); Nav.hist++; } catch { /* egal */ } }
    }
    Nav.skip = false;
    Nav.last = { key, snap };
  }
  function goBack(fromPop = false) {
    if (!Nav.stack.length || !S.data) return false;
    if (!fromPop && Nav.hist > 0) { history.back(); return true; } // popstate ruft goBack(true)
    if (fromPop) Nav.hist = Math.max(0, Nav.hist - 1);
    const snap = Nav.stack.pop();
    closeModal();
    for (const k of NAV_KEYS) S[k] = snap[k];
    if (S.courseId) S.classId = S.courseId;
    Nav.skip = true;
    saveUI(); render();
    window.scrollTo(0, snap.y || 0);
    return true;
  }
  const navReset = () => { Nav.stack = []; Nav.last = null; };
  addEventListener('popstate', () => { goBack(true); });

  // Waagerechte Leisten (Kursregister, Unterreiter, Filter) behalten ihre Scroll-Position
  const KEEP_SCROLL = '.course-tabs-row, .subtabs, .chipbar, .plan-wrap, .table-wrap, .ycal-wrap';
  function render() {
    const app = $('#app');
    const kc = kidCtx()?.key || null;
    if (kc !== S.kidCtxKey) { S.kidCtxKey = kc; S.kidQ = ''; }
    const kept = {};
    app.querySelectorAll(KEEP_SCROLL).forEach((el, i) => { kept[S.view + '|' + el.className.split(' ')[0] + '|' + i] = el.scrollLeft; });
    renderInner();
    stickyVars();
    if ((S.kidQ || '').trim()) applyKidFilter();
    app.querySelectorAll(KEEP_SCROLL).forEach((el, i) => {
      const v = kept[S.view + '|' + el.className.split(' ')[0] + '|' + i];
      if (v) el.scrollLeft = v;
      const on = el.matches('.course-tabs-row, .subtabs') && el.querySelector('.on');
      if (on) { // aktive Karte sichtbar halten
        const l = on.offsetLeft - el.offsetLeft, r = l + on.offsetWidth;
        if (l < el.scrollLeft + 8) el.scrollLeft = Math.max(0, l - 16);
        else if (r > el.scrollLeft + el.clientWidth - 8) el.scrollLeft = r - el.clientWidth + 16;
      }
    });
  }
  // Dunkler Kopfbalken bleibt stehen: Höhe der Kopfzeile (Handy) und des Balkens als CSS-Variablen
  // Breite Notentabellen (PC): Kopfzeile bleibt beim Scrollen stehen; passt die Tabelle nicht in die Breite,
  // klebt ihr Scrollbalken unten am Fenster statt erst am Tabellenende
  function tableFix() {
    for (const w of document.querySelectorAll('.tw-fix')) {
      const tb = w.querySelector('table'), head = tb.tHead, bar = w.nextElementSibling;
      const pc = matchMedia('(min-width: 860px)').matches;
      w.classList.remove('fits');
      weeksFit(w, tb, pc);
      const fits = pc && tb.offsetWidth <= w.clientWidth + 1;
      w.classList.toggle('fits', fits);
      bar.hidden = !pc || fits;
      if (!bar.hidden) { bar.firstElementChild.style.width = w.scrollWidth + 'px'; bar.scrollLeft = w.scrollLeft; }
      if (!bar.dataset.on) {
        bar.dataset.on = '1';
        bar.addEventListener('scroll', () => { if (Math.abs(w.scrollLeft - bar.scrollLeft) > 1) w.scrollLeft = bar.scrollLeft; });
        w.addEventListener('scroll', () => { if (Math.abs(w.scrollLeft - bar.scrollLeft) > 1) bar.scrollLeft = w.scrollLeft; });
      }
      head.style.transform = '';
      if (!bar.hidden) tableHead();
    }
  }
  // Wird die Notenübersicht zu breit, rücken die ältesten Wochen in eine Spalte mit ihrem Schnitt zusammen
  function weeksFit(w, tb, pc) {
    const alt = tb.querySelectorAll('.ov-old'), ths = [...tb.querySelectorAll('thead .ov-w')];
    if (!alt.length) return;
    const zeilen = [...tb.rows].map(r => [...r.querySelectorAll('.ov-w')]);
    const zeige = n => { alt.forEach(x => { x.hidden = !n; }); zeilen.forEach(z => z.forEach((x, i) => { x.hidden = i < n; })); };
    zeige(0);
    if (!pc || S.ovAllWk) return;
    const max = ths.length - 4; // die letzten vier Wochen bleiben immer einzeln
    const fuellen = n => {
      alt[0].firstElementChild.innerHTML = `KW ${ths[0].dataset.kw}–${ths[n - 1].dataset.kw}<small>${n} Wochen Ø ▸</small>`;
      const je = [...tb.tBodies[0].rows].map(r => {
        const g = [...r.querySelectorAll('.ov-w')].slice(0, n).map(x => (x.dataset.g || '').split(',').filter(Boolean).map(Number)).filter(x => x.length);
        const a = !g.length ? null : mean(S.data.settings.weighting === 'woche' ? g.map(mean) : g.flat());
        r.querySelector('.ov-old').innerHTML = a == null ? '' : `<span class="avg ${avgCls(a)}">${avgText(a)}</span>`;
        return a;
      }).filter(x => x != null);
      tb.tFoot.querySelector('.ov-old').textContent = je.length ? avgText(mean(je)) : '';
    };
    let n = 0;
    while (tb.offsetWidth > w.clientWidth + 1 && n < max) {
      n = Math.min(max, Math.max(2, n + Math.max(1, Math.floor((tb.offsetWidth - w.clientWidth) / 60))));
      fuellen(n); zeige(n);
    }
  }
  function tableHead() {
    for (const w of document.querySelectorAll('.tw-fix:not(.fits)')) {
      if (w.nextElementSibling.hidden) continue;
      const tb = w.querySelector('table'), head = tb.tHead, cs = getComputedStyle(document.documentElement);
      const oben = (parseFloat(cs.getPropertyValue('--toph')) || 0) + (parseFloat(cs.getPropertyValue('--headh')) || 0);
      const y = Math.min(Math.max(0, oben - w.getBoundingClientRect().top), Math.max(0, tb.offsetHeight - head.offsetHeight * 2));
      head.style.transform = y ? `translateY(${Math.round(y)}px)` : '';
    }
  }
  window.addEventListener('scroll', () => tableHead(), { passive: true });
  function stickyVars() {
    const tb = document.querySelector('.topbar'), st = document.documentElement.style;
    const th = tb && getComputedStyle(tb).position === 'sticky' ? tb.offsetHeight : 0;
    const h = document.querySelector('.main > .page-head:first-child, .main > .start-head:first-child, .main > .chead.cdark');
    st.setProperty('--toph', th + 'px');
    st.setProperty('--headh', (h ? h.offsetHeight : 0) + 'px');
    tableFix();
  }
  window.addEventListener('resize', () => { try { stickyVars(); } catch { /* egal */ } });
  function renderInner() {
    const app = $('#app');
    entCache.src = null; untisCache = null;
    if (!S.data) {
      navReset();
      document.body.classList.add('locked');
      app.innerHTML = hasVault() ? viewUnlock() : viewWelcome();
      if (canHover() && !Passkey.rec()) setTimeout(() => app.querySelector('input[type=password]')?.focus(), 30);
      return;
    }
    document.body.classList.remove('locked');
    trackNav();
    const views = { start: viewStart, heute: viewHeute, woche: viewWoche, termine: viewTermine, kurse: viewKurse, jahr: viewJahr, mehrarbeit: viewMehrarbeit, mehr: viewMehr, todos: viewTodos, fehlend: viewFehlend, neu: viewNeu };
    const v0 = views[S.view] || viewStart;
    const tabNow = TAB_OF[S.view] || 'start';
    if (tabNow === 'planer') S.planLast = S.view;
    const v = tabNow === 'planer' ? () => planerSeg() + v0() : v0;
    const tabs = TABS.map(([k, l, i]) => { const view = k === 'planer' ? (S.planLast || 'woche') : k; return `<button type="button" data-action="goto" data-view="${view}" class="${k === 'neu' ? 'tab-plus ' : ''}${tabNow === k ? 'on' : ''}" ${tabNow === k ? 'aria-current="page"' : ''}>${icon(i)}<span>${l}</span></button>`; }).join('');
    app.innerHTML = `<header class="topbar">
        ${Nav.stack.length ? `<button type="button" class="back-btn" data-action="back" aria-label="Zurück" title="Zurück (auch: vom linken Rand wischen)">${icon('left')}</button>` : ''}
        <div class="brand" data-action="goto" data-view="start" role="button" title="Startmenü"><img src="icons/icon.svg" alt="" width="28" height="28"><span>Notenheft</span></div>
        <nav class="tabs-top" aria-label="Bereiche">${tabs}</nav>
        ${sideCourses()}
        <div class="top-actions">
          <button type="button" id="sync-badge" class="sync-badge" data-action="sync"></button>
          <button type="button" class="icon-btn ${S.view === 'mehr' ? 'on' : ''}" data-action="goto" data-view="mehr" aria-label="Einstellungen" title="Einstellungen">${icon('gear')}</button>
          <button type="button" class="icon-btn" data-action="lock" aria-label="Sperren" title="Sperren">${icon('lock')}</button>
        </div>
      </header>
      <main class="main view-${S.view}">${v()}</main>
      <nav class="tabs-bottom" aria-label="Bereiche">${tabs}</nav>`;
    renderSyncBadge();
    drawCharts();
  }
  function sideCourses() { // nur am Laptop sichtbar: Kurse mit offenen Noten dieser Woche
    const cs = classesSorted();
    if (!cs.length) return '';
    const st = new Map(weekCourseStatus(weekKey(todayISO())).map(x => [x.c.id, x.miss]));
    return `<div class="side-courses"><small>Kurse</small>${cs.map(c => `<button type="button" class="${S.view === 'kurse' && S.courseId === c.id ? 'on' : ''}" ${ccStyle(c)} data-action="openCourse" data-cid="${c.id}"><i></i><span>${esc(clsLabel(c))}</span>${st.get(c.id) ? `<b>${st.get(c.id)}</b>` : ''}</button>`).join('')}</div>`;
  }
  function softRender() {
    const a = document.activeElement;
    if (a && $('#app').contains(a) && a.matches('input, textarea, select')) a.addEventListener('blur', () => setTimeout(render, 0), { once: true });
    else if ($('#modal-root').children.length) setTimeout(softRender, 1500);
    else render();
  }
  function syncInfo() {
    if (!ghReady()) return { txt: 'Nur lokal', cls: 'muted', long: 'Noch nicht mit GitHub verbunden – Daten liegen nur verschlüsselt auf diesem Gerät.' };
    const last = S.sync.last ? new Date(S.sync.last).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : null;
    switch (S.sync.state) {
      case 'running': return { txt: 'Sync …', cls: 'busy', long: 'Synchronisiere …' };
      case 'pending': return { txt: 'Ausstehend', cls: 'pending', long: 'Änderungen werden gleich hochgeladen.' };
      case 'ok': return { txt: 'Gesichert', cls: 'ok', long: `Synchronisiert um ${last} Uhr.` };
      case 'offline': return { txt: 'Offline', cls: 'pending', long: S.sync.msg };
      case 'pwchanged': return { txt: 'Passwort?', cls: 'err', long: S.sync.msg + ' Tippe oben auf „Passwort?“.' };
      case 'error': return { txt: 'Sync-Fehler', cls: 'err', long: S.sync.msg };
      default: return { txt: 'Bereit', cls: 'muted', long: last ? `Zuletzt synchronisiert um ${last} Uhr.` : 'Verbunden.' };
    }
  }
  function renderSyncBadge() {
    const i = syncInfo();
    const b = document.getElementById('sync-badge');
    if (b) { b.className = 'sync-badge ' + i.cls; b.innerHTML = icon('cloud') + `<span>${i.txt}</span>`; b.title = i.long; }
    const st = document.getElementById('sync-status');
    if (st) { st.className = 'sync-status ' + i.cls; st.textContent = i.long; }
  }
  const emptyState = (title, text, btn = '', ic = 'book') =>
    `<div class="empty"><div class="empty-ic">${icon(ic)}</div><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${btn}</div>`;
  function classSelect(action = 'setClass') {
    if (S.view === 'kurse') return '';
    const cs = classesSorted();
    return `<label class="sel"><span class="sr">Kurs</span><select data-change="${action}">${cs.map(c => `<option value="${c.id}" ${c.id === S.classId ? 'selected' : ''}>${esc(clsLabel(c))}</option>`).join('')}</select></label>`;
  }
  const iosHint = () => (isIOS() && !isStandalone())
    ? `<div class="hint-box">${icon('info')}<div><strong>Tipp fürs iPhone:</strong> In Safari auf <strong>Teilen</strong> → <strong>Zum Home-Bildschirm</strong> tippen und Notenheft dann von dort öffnen. Erst dort einrichten – die Home-Bildschirm-App hat einen eigenen Speicher.</div></div>`
    : '';
  const pageHead = (title, sub = '', right = '') => `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${right}</div>`;
  const ccStyle = c => `style="--cc:${esc(clsColor(c))}"`;
  // Design B: Tasten nach Note gruppiert – je Note ein farbiger Kasten mit allen Werten, die zu ihr führen
  const gOf = v => Math.min(6, Math.max(1, Math.round(v + 1e-9)));
  function gradeGroups(items, { cols = 4, two = false, id = '', label = 'Noten' } = {}) {
    const by = {};
    for (const it of items) (by[it.g] = by[it.g] || []).push(it.html);
    return `<div class="ggroups${two ? ' two' : ''}" ${id ? `id="${id}"` : ''} role="group" aria-label="${esc(label)}" style="--gcols:${cols}">${[1, 2, 3, 4, 5, 6].filter(g => by[g]).map(g =>
      `<div class="ggroup g${g}"><span class="ggl" aria-hidden="true"><small>Note</small>${g}</span><div class="ggb">${by[g].join('')}</div></div>`).join('')}</div>`;
  }

  /* ---------- Anmelden / Einrichten ---------- */
  function viewWelcome() {
    const m = S.setupMode;
    return `<div class="auth"><div class="auth-card">
      <img class="auth-logo" src="icons/icon.svg" alt="">
      <h1>Notenheft</h1>
      <p class="muted">Stundenplan, Termine und mündliche Noten – verschlüsselt, auf Handy und Laptop.</p>
      ${iosHint()}
      <div class="seg full" role="tablist">
        <button type="button" data-action="setupMode" data-m="new" class="${m === 'new' ? 'on' : ''}">Neu anlegen</button>
        <button type="button" data-action="setupMode" data-m="connect" class="${m === 'connect' ? 'on' : ''}">Gerät verbinden</button>
      </div>
      ${m === 'new' ? `<form data-submit="setupNew" novalidate>
        <input class="sr" type="text" name="username" autocomplete="username" value="Notenheft" tabindex="-1" aria-hidden="true">
        <label class="field"><span>Passwort wählen (mind. 10 Zeichen)</span><input type="password" name="pw" autocomplete="new-password" required></label>
        <label class="field"><span>Passwort wiederholen</span><input type="password" name="pw2" autocomplete="new-password" required></label>
        <label class="check"><input type="checkbox" name="ok"> <span>Mir ist klar: Ohne dieses Passwort lassen sich die Daten nicht wiederherstellen. Es gibt keinen Generalschlüssel.</span></label>
        <p class="err" hidden></p>
        <button class="btn primary full" type="submit">Notenheft anlegen</button>
        <p class="muted small">Tipp: Ein Satz ist sicher und gut zu merken, z. B. „Kreide und Tafel sind 2 alte Freunde“. Danach kannst du ${Passkey.label()} zum Entsperren einrichten.</p>
      </form>` : `<form data-submit="setupConnect" novalidate>
        <p class="muted small">Auf dem Gerät, auf dem Notenheft schon läuft: <em>Mehr → Einrichtungscode</em>. Den Code hier einfügen.</p>
        <label class="field"><span>Einrichtungscode</span><textarea name="code" rows="3" placeholder="NH1.…" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></label>
        <details><summary>Stattdessen GitHub-Daten von Hand eingeben</summary>${ghFields({})}</details>
        <input class="sr" type="text" name="username" autocomplete="username" value="Notenheft" tabindex="-1" aria-hidden="true">
        <label class="field"><span>Passwort</span><input type="password" name="pw" autocomplete="current-password" required></label>
        <p class="err" hidden></p>
        <button class="btn primary full" type="submit">Verbinden</button>
      </form>`}
    </div></div>`;
  }
  function ghFields(g) {
    const attrs = 'autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off"';
    return `<label class="field"><span>GitHub-Benutzername</span><input name="owner" value="${esc(g.owner || '')}" ${attrs} placeholder="z. B. andi-lehrer"></label>
      <label class="field"><span>Privates Repository</span><input name="repo" value="${esc(g.repo || '')}" ${attrs} placeholder="z. B. notenheft-daten"></label>
      <label class="field"><span>Dateiname</span><input name="path" value="${esc(g.path || 'notenheft.enc.json')}" ${attrs}></label>
      <label class="field"><span>Zugriffs-Token</span><input name="token" type="password" ${attrs} placeholder="${g.token ? 'gespeichert – leer lassen zum Beibehalten' : 'github_pat_…'}"></label>`;
  }
  function viewUnlock() {
    const pk = Passkey.rec();
    return `<div class="auth"><div class="auth-card">
      <img class="auth-logo" src="icons/icon.svg" alt="">
      <h1>Notenheft</h1>
      <p class="muted">Gesperrt</p>
      ${pk ? `<button type="button" class="btn primary full big-btn" data-action="passkeyUnlock">${icon('face')} Mit ${Passkey.label()} entsperren</button>
        <p class="err" id="pk-err" hidden></p>
        <div class="or"><span>oder mit Passwort</span></div>` : ''}
      <form data-submit="unlock" novalidate>
        <input class="sr" type="text" name="username" autocomplete="username" value="Notenheft" tabindex="-1" aria-hidden="true">
        <label class="field"><span>Passwort</span><input type="password" name="pw" autocomplete="current-password" required></label>
        <p class="err" hidden></p>
        <button class="btn ${pk ? '' : 'primary'} full" type="submit">Entsperren</button>
      </form>
      <button type="button" class="link" data-action="forgot">Passwort vergessen?</button>
      ${iosHint()}
    </div></div>`;
  }

  /* ---------- Piktogramme & gemeinsame Bausteine ---------- */
  const PICTO = {
    pruefung: ['exam', 'p-exam', 'Prüfung'], ausfall: ['ban', 'p-aus', 'Ausfall'], termin: ['cal', 'p-term', 'Termin'],
    ferien: ['sun', 'p-fer', 'Ferien'], feiertag: ['star', 'p-fei', 'Feiertag'], lesson: ['book', 'p-less', 'Unterricht'],
    noten: ['edit', 'p-note', 'Noten'], warn: ['bell', 'p-warn', 'Hinweis'], tausch: ['swap', 'p-swap', 'Stundentausch'], todo: ['todo', 'p-todo', 'To-dos'],
    't-upload': ['upload', 'p-t-upload', 'Hochladen'], 't-vokabel': ['exam', 'p-t-vokabel', 'Vokabeltest'], 't-kopie': ['copy', 'p-t-kopie', 'Kopieren'],
    't-korrektur': ['check', 'p-t-korrektur', 'Korrigieren'], 't-vorbereiten': ['book', 'p-t-vorb', 'Vorbereiten'], 't-sonst': ['list', 'p-t-sonst', 'Sonstiges']
  };
  const picto = (type, extra = '') => { const p = PICTO[type] || PICTO.termin; return `<span class="picto ${p[1]} ${extra}" title="${p[2]}">${icon(p[0])}</span>`; };
  const evTitle = e => e.type === 'pruefung' ? (e.kind || 'Prüfung') : e.type === 'ausfall' ? 'Ausfall' : e.type === 'tausch' ? 'Stundentausch' : (e.kind || 'Termin');
  function swapText(e) { // „2. Std. · Deutsch → Englisch“
    const a = S.data.classes[e.classId], b = S.data.classes[e.toClassId];
    const l = lessonsOn(e.date, e.classId).find(x => x.away && x.away.id === e.id);
    return `${l ? pLabel(l.from, l.to) : e.from + '. Std.'} · ${esc(swapName(a, b))} → ${esc(swapName(b, a))}`;
  }
  const clsChip = c => c ? `<span class="cls-chip" ${ccStyle(c)}><i></i>${esc(c.name)} ${esc(c.subject || '')}</span>` : '<span class="cls-chip all"><i></i>alle Kurse</span>';
  function lessonsUntilExam(cid, examDate, fromDate, fromPeriod) { // Stunden ab (inkl.) dieser Stunde bis vor die Prüfung, ohne Ausfälle
    return sum(lessonsBetween(cid, fromDate, addDaysISO(examDate, -1))
      .filter(l => !l.cancelled && (l.date > fromDate || l.from >= fromPeriod)).map(l => l.hours));
  }
  const nextExamOf = (cid, afterIso) => live(S.data.events).filter(e => e.type === 'pruefung' && e.classId === cid && e.date > afterIso).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
  function glance(items, bold = false) { // Kennzahlen: ruhige Leiste oder plakative Farbfelder
    return `<div class="sumbar ${bold ? 'bold' : ''}">${items.map(it => `<button type="button" class="sum-item ${it.tone || ''}" ${it.action ? `data-action="${it.action}"` : 'tabindex="-1"'} ${it.data || ''}>
      <strong>${it.value}</strong><span>${it.label}</span></button>`).join('')}</div>`;
  }
  function eventRow(e, { showCountdown = false, why = '' } = {}) {
    const t = todayISO();
    const c = e.classId ? S.data.classes[e.classId] : null;
    let right = '';
    if (showCountdown && e.date >= t) {
      const days = diffDays(t, e.date);
      right = `<span class="ev-right"><b>${days === 0 ? 'heute' : days === 1 ? 'morgen' : `in ${days} T.`}</b>${e.type === 'pruefung' && c ? `<small>noch ${examInfo(e).lessons ?? 0} Std.</small>` : ''}</span>`;
    }
    if (why) right = `<span class="ev-right"><b>${e.date >= t ? relTag(e.date) : ''}</b><small>${esc(why)}</small></span>`;
    const zeit = e.time ? `${e.time}${e.timeEnd ? '–' + e.timeEnd : ''} Uhr` : '';
    return `<button type="button" class="ev-row ${e.date < t ? 'past' : ''}" data-action="editEvent" data-eid="${e.id}">
      ${picto(e.type)}
      <span class="ev-date"><b>${WD[wdOf(e.date)]}</b>${fmtISO(e.date)}</span>
      <span class="ev-main"><strong>${esc(evTitle(e))}</strong>${clsChip(c)}${e.type === 'tausch' ? `<small>${swapText(e)}${e.note ? ' · ' + esc(e.note) : ''}</small>` : e.note || e.from != null || zeit ? `<small>${[zeit, ausRangeText(e), esc(e.note || '')].filter(Boolean).join(' · ')}</small>` : ''}</span>
      ${right}</button>`;
  }
  const fremdSub = x => `${pLabel(x.from, x.to)}${x.ort ? ' · ' + esc(x.ort) : ''}${x.ma?.fuer ? ' · für ' + esc(x.ma.fuer) : ''}${x.ber ? ' · in der Bereitschaft' : ''}`;
  function fremdCard(x) { // Vertretung laut WebUntis (kein eigener Kurs) – Antippen: Details/Mehrarbeit
    const running = lessonRunning(x), past = !running && lessonStarted(x) && x.date === todayISO();
    return `<button type="button" class="lrow untis-fremd ${x.regel ? 'regel' : ''} ${running ? 'running' : ''} ${past ? 'past' : ''}" data-action="maOpen" data-uid="${esc(x.id)}" data-date="${x.date}">
      <span class="lr-time"><b>${esc(x.start)}</b><small>${esc(x.end)}</small></span>
      <span class="lr-bar"></span>
      <span class="lr-main"><span class="lr-title"><b>${esc(x.titel || 'Stunde')}</b> ${x.regel ? '' : '<span class="lr-swap untis">Vertretung</span>'}${running ? ' <span class="lr-now">jetzt</span>' : ''}</span>
        <small>${fremdSub(x)}</small></span>
    </button>`;
  }
  function lessonCard(l, { compact = false, showDate = false } = {}) {
    const c = l.cls;
    const examToday = eventsOn(l.date).find(e => e.type === 'pruefung' && e.classId === c.id);
    const running = !l.cancelled && lessonRunning(l);
    const past = !running && lessonStarted(l) && l.date === todayISO();
    const nx = !l.cancelled && !examToday ? nextExamOf(c.id, l.date) : null;
    const left = nx ? lessonsUntilExam(c.id, nx.date, l.date, l.from) : null;
    let badge = '';
    if (l.away) badge = `<span class="lr-badge s">${icon('swap')}getauscht</span>`;
    else if (l.cancelled) badge = `<span class="lr-badge x">${icon('ban')}entfällt</span>`;
    else if (examToday) badge = `<span class="lr-badge e">${icon('exam')}${esc(examToday.kind || 'Prüfung')}</span>`;
    else if (nx && !compact) badge = `<span class="lr-count" title="${esc(nx.kind || 'Prüfung')} am ${fmtShort(nx.date)} – mit dieser Stunde noch ${left} Stunden"><b>${left}</b><small>Std. bis<br>${esc(shortKind(nx.kind))}</small></span>`;
    return `<button type="button" class="lrow ${l.cancelled ? 'cancelled' : ''} ${running ? 'running' : ''} ${past ? 'past' : ''}" ${ccStyle(c)}
        data-action="lessonSheet" data-cid="${c.id}" data-date="${l.date}" data-from="${l.from}">
      <span class="lr-time">${showDate ? `<b>${WD[wdOf(l.date)]}</b><small>${fmtISO(l.date)}</small>` : `<b>${esc(l.start)}</b><small>${esc(l.end)}</small>`}</span>
      <span class="lr-bar"></span>
      <span class="lr-main"><span class="lr-title"><b>${esc(c.name)}</b> ${esc(c.subject || '')}${l.swapIn ? ` <span class="lr-swap">${icon('swap')}statt ${esc(swapName(l.swapFrom, c))}</span>` : ''}${l.untis ? ` <span class="lr-swap untis">zusätzlich${l.ber ? ' · Bereitschaft' : ''}</span>` : ''}${running ? ' <span class="lr-now">jetzt</span>' : ''}</span>
        <small>${pLabel(l.from, l.to)}${l.hours > 1 ? ' · Doppelstunde' : ''}${l.room ? ' · ' + roomHtml(l) : ''}${l.away ? ` · stattdessen ${esc(S.data.classes[l.away.toClassId]?.subject || '')}` : l.cancelled && l.cancelled !== true ? ' · ' + esc(l.cancelled) : ''}</small></span>
      ${badge}
    </button>`;
  }
  const shortKind = k => { const x = (k || 'Prüfung').toLowerCase(); return x.includes('klausur') ? 'Klausur' : x.includes('klassenarbeit') ? 'KA' : x.includes('mündl') ? 'Prüfung' : (k || 'Prüfung').slice(0, 10); };
  function examTile(ev) {
    const c = S.data.classes[ev.classId];
    const inf = examInfo(ev);
    return `<button type="button" class="xrow" ${ccStyle(c)} data-action="editEvent" data-eid="${ev.id}">
      <span class="xr-days"><b>${inf.days}</b><small>${inf.days === 1 ? 'Tag' : 'Tage'}</small></span>
      <span class="xr-main"><b>${esc(ev.kind || 'Prüfung')}</b> <span class="xr-c"><i></i>${esc(c ? clsLabel(c) : 'ohne Kurs')}</span>
        <small>${WD[wdOf(ev.date)]} ${fmtISO(ev.date)}${inf.lessons != null ? ` · noch ${plural(inf.lessons, 'Stunde', 'Stunden')}` : ''}</small></span>
      ${icon('right')}
    </button>`;
  }
  const noCourses = () => emptyState('Willkommen!', 'Importiere deine Ganzjahresplanung (Excel) oder lege Kurse von Hand an.',
    `<div class="btnrow center"><button type="button" class="btn primary" data-action="goto" data-view="jahr">${icon('sheet')} Ganzjahresplanung importieren</button><button type="button" class="btn" data-action="newClass">${icon('plus')} Kurs anlegen</button></div>`, 'today');


  /* ---------- To-dos (tages- oder kursabhängig) ---------- */
  const TODO_CATS = [['upload', 'Hochladen', 'Dateien hochladen'], ['vokabel', 'Vokabeltest', 'Vokabeltest erstellen'], ['kopie', 'Kopieren', 'Kopien machen'],
    ['korrektur', 'Korrigieren', 'Korrigieren'], ['vorbereiten', 'Vorbereiten', 'Material vorbereiten'], ['sonst', 'Sonstiges', '']];
  const todoCat = k => TODO_CATS.find(c => c[0] === k) || TODO_CATS[5];
  const openTodos = () => live(S.data.todos).filter(t => !t.done);
  function weeklyGradeTodo() {
    if (!S.data) return;
    const ws = weekKey(todayISO()), id = 'noten-' + ws, td = S.data.todos[id];
    const days = [4, 3, 2, 1, 0].map(i => addDaysISO(ws, i)).filter(x => !freeReason(x));
    const withLessons = classesSorted().some(c => studentsOf(c.id).length && !c.noOral && !weekSkipped(c, ws) && weekHasLessons(c.id, ws));
    const done = !missingGrades(ws).length;
    if (!td) {
      if (!days.length || !withLessons) return; // Ferienwoche: kein To-do
      commit(d => { d.todos[id] = { id, auto: 'noten', cat: 'sonst', text: 'Mündliche Noten eintragen', classId: null, date: days[0], done, autoDone: done, doneAt: done ? now() : null, createdAt: now(), updatedAt: now() }; }, { sync: true });
      return;
    }
    if (td.deleted) return;
    // Selbst abhaken, wenn alle Noten da sind; wieder öffnen nur, was auch selbst abgehakt wurde – von Hand Abgehaktes bleibt
    if (done && !td.done) commit(d => { d.todos[id] = Object.assign({}, td, { done: true, autoDone: true, doneAt: now(), updatedAt: now() }); });
    else if (!done && td.done && td.autoDone) commit(d => { d.todos[id] = Object.assign({}, td, { done: false, autoDone: false, doneAt: null, updatedAt: now() }); });
  }
  const hasLessonOn = (cid, d) => lessonsOn(d, cid).some(l => !l.away && !l.cancelled);
  function nextLessonDate(cid, after = todayISO()) { // nächster Unterrichtstag des Kurses ab heute (inkl.)
    let d = after;
    for (let i = 0; i < 90; i++, d = addDaysISO(d, 1)) if (lessonsOn(d, cid).some(l => !l.away && !l.cancelled && (d > todayISO() || !lessonStarted(l) || lessonRunning(l)))) return d;
    return null;
  }
  const todoDue = t => t.date || (t.classId ? nextLessonDate(t.classId) : null); // ohne Datum + Kurs → zur nächsten Stunde
  const todoSort = (a, b) => (todoDue(a) || '9999').localeCompare(todoDue(b) || '9999') || (a.createdAt || 0) - (b.createdAt || 0);
  function todosForDay(d) {
    const t = todayISO();
    return openTodos().filter(x => x.date ? (x.date === d || (d === t && x.date < t)) : (x.classId && (d === t ? todoDue(x) === t : hasLessonOn(x.classId, d) && todoDue(x) === d))).sort(todoSort);
  }
  function todoWhen(x) {
    const t = todayISO();
    if (x.date) {
      if (x.date < t && !x.done) return `<span class="td-late">überfällig · ${WD[wdOf(x.date)]} ${fmtISO(x.date)}</span>`;
      return (x.date === t ? 'heute' : x.date === addDaysISO(t, 1) ? 'morgen' : `${WD[wdOf(x.date)]} ${fmtISO(x.date)}`) + (x.time ? ` ${x.time} Uhr` : '');
    }
    if (x.classId) { const n = nextLessonDate(x.classId); return n ? `zur nächsten Stunde (${n === t ? 'heute' : `${WD[wdOf(n)]} ${fmtISO(n)}`})` : 'zur nächsten Stunde'; }
    return 'ohne Datum';
  }
  function todoRow(x, { course = true } = {}) {
    const c = x.classId ? S.data.classes[x.classId] : null;
    const cat = todoCat(x.cat);
    const meta = [course && c ? `<span class="td-c" ${ccStyle(c)}><i></i>${esc(clsLabel(c))}</span>` : '', todoWhen(x)].filter(Boolean).join(' · ');
    return `<div class="todo ${x.done ? 'done' : ''}">
      <button type="button" class="tk" data-action="todoToggle" data-id="${x.id}" aria-label="${x.done ? 'Wieder öffnen' : 'Erledigt'}">${icon('check')}</button>
      <button type="button" class="td-main" data-action="${x.auto === 'noten' ? 'startNoten' : 'todoEdit'}" data-id="${x.id}">${picto('t-' + cat[0], 'sm')}<span class="td-txt"><b>${esc(x.text || cat[2] || cat[1])}</b>${x.nsFor && x.nsFor.length ? `<small class="td-ns">${esc(x.nsFor.map(sid => S.data.students[sid]?.name).filter(Boolean).join(', '))}</small>` : ''}${x.note ? `<small class="td-note">${esc(x.note.split('\n').find(l => l.trim()) || '')}</small>` : ''}<small>${meta}</small></span></button>
    </div>`;
  }
  const todoList = (xs, opts, empty = 'Nichts zu erledigen.') => xs.length ? `<div class="glist todo-list">${xs.map(x => todoRow(x, opts)).join('')}</div>` : `<p class="empty-line">${empty}</p>`;
  async function todoDialog(td, preset = {}) {
    const isNew = !td;
    let cat = td?.cat || preset.cat || 'sonst';
    const cid = td ? (td.classId || '') : (preset.cid ?? (S.view === 'kurse' && S.courseId) ?? '') || '';
    const date = td ? (td.date || '') : (preset.date ?? todayISO());
    const cs = classesSorted();
    const res = await openModal({
      title: isNew ? 'Neues To-do' : 'To-do bearbeiten', autofocus: isNew && canHover(),
      body: `<div class="cat-chips" id="t-cats">${TODO_CATS.map(([k, l]) => `<button type="button" data-k="${k}" class="${k === cat ? 'on' : ''}">${picto('t-' + k, 'xs')}${l}</button>`).join('')}</div>
        <label class="field"><span>Was ist zu tun?</span><input id="t-text" maxlength="160" value="${esc(td?.text || '')}" placeholder="z. B. Arbeitsblatt 25× kopieren"></label>
        <label class="field"><span>Notizen (optional)</span><textarea id="t-note" rows="3" maxlength="2000" placeholder="z. B. Seite 34, Nr. 2 · Datei liegt im Ordner Klasse 6">${esc(td?.note || '')}</textarea></label>
        <label class="field"><span>Kurs (optional)</span><select id="t-cls"><option value="">ohne Kurs</option>${cs.map(c => `<option value="${c.id}" ${c.id === cid ? 'selected' : ''}>${esc(clsLabel(c))}</option>`).join('')}</select></label>
        <div class="field"><span>Bis wann?</span><div class="quick-row" id="t-quick"><button type="button" data-q="today">Heute</button><button type="button" data-q="tomorrow">Morgen</button><button type="button" data-q="next">Nächste Stunde</button><button type="button" data-q="none">Ohne Datum</button></div>
          <input type="date" id="t-date" value="${date}"></div>
        <div class="two-col"><label class="field"><span>Uhrzeit (optional)</span><input type="time" id="t-time" value="${esc(td?.time || '')}"></label>
          <label class="check t-morning"><input type="checkbox" id="t-morning" ${td?.morning ? 'checked' : ''}><span>Am Morgen des Fälligkeitstags um 7:15 Uhr erinnern</span></label></div>
        <p class="muted small">Mit Uhrzeit kommt bei Fälligkeit eine Push-Nachricht (wenn unter Mehr eingeschaltet; kann bis zu 30 Minuten später eintreffen).</p>
        <p class="muted small" id="t-info"></p><p class="err" hidden></p>`,
      mount: root => {
        const $$ = q => root.querySelector(q);
        const upd = () => {
          root.querySelectorAll('#t-cats [data-k]').forEach(b => b.classList.toggle('on', b.dataset.k === cat));
          const d = $$('#t-date').value, c = $$('#t-cls').value;
          let info = '';
          if (!d && c) { const n = nextLessonDate(c); info = n ? `Ohne Datum: erscheint zur nächsten Stunde von ${clsLabel(S.data.classes[c])} (${fmtLong(n)}).` : ''; }
          else if (!d) info = 'Ohne Datum und Kurs: steht nur in der To-do-Liste.';
          else if (c && !hasLessonOn(c, d)) { const n = nextLessonDate(c, d); info = n ? `Hinweis: An diesem Tag hat der Kurs keinen Unterricht – nächste Stunde ${fmtLong(n)}.` : ''; }
          $$('#t-info').textContent = info;
        };
        $$('#t-cats').addEventListener('click', e => {
          const b = e.target.closest('[data-k]'); if (!b) return;
          const inp = $$('#t-text'), old = todoCat(cat)[2];
          cat = b.dataset.k;
          if (!inp.value.trim() || inp.value === old) inp.value = todoCat(cat)[2];
          upd();
        });
        $$('#t-quick').addEventListener('click', e => {
          const b = e.target.closest('[data-q]'); if (!b) return;
          const q = b.dataset.q, c = $$('#t-cls').value;
          if (q === 'today') $$('#t-date').value = todayISO();
          else if (q === 'tomorrow') $$('#t-date').value = addDaysISO(todayISO(), 1);
          else if (q === 'none') $$('#t-date').value = '';
          else if (q === 'next') {
            if (!c) { modalErr(root, 'Für „Nächste Stunde“ bitte zuerst einen Kurs wählen.'); return; }
            $$('#t-date').value = nextLessonDate(c, addDaysISO(todayISO(), 1)) || '';
          }
          upd();
        });
        $$('#t-cls').addEventListener('change', upd);
        $$('#t-date').addEventListener('change', upd);
        upd();
      },
      actions: [
        ...(isNew ? [] : [{ label: 'Löschen', cls: 'danger', value: 'delete' }]),
        { label: 'Abbrechen', value: null },
        {
          label: 'Speichern', cls: 'primary', run: root => {
            const text = root.querySelector('#t-text').value.trim() || todoCat(cat)[2];
            if (!text) { modalErr(root, 'Bitte kurz eintragen, was zu tun ist.'); shake(root.querySelector('#t-text')); return false; }
            const d = root.querySelector('#t-date').value;
            const tm = root.querySelector('#t-time').value;
            const note = root.querySelector('#t-note').value.trim();
            return { text, note: note || null, cat, classId: root.querySelector('#t-cls').value || null, date: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null, time: /^\d{2}:\d{2}$/.test(tm) ? tm : null, morning: root.querySelector('#t-morning').checked };
          }
        }
      ]
    });
    if (!res) return;
    if (res === 'delete') {
      const copy = Object.assign({}, S.data.todos[td.id]);
      commit(d => { d.todos[td.id] = { id: td.id, deleted: true, updatedAt: now() }; });
      toast('To-do gelöscht', { undo: () => commit(d => { d.todos[td.id] = Object.assign(copy, { updatedAt: now() }); }) });
      return;
    }
    const id = td?.id || uid();
    commit(d => { d.todos[id] = Object.assign({ done: false, createdAt: now() }, td || {}, res, { id, updatedAt: now() }); });
    toast(isNew ? 'To-do gespeichert' : 'Geändert');
  }
  function todoToggle(id) {
    const x = S.data.todos[id]; if (!x) return;
    const done = !x.done;
    commit(d => { d.todos[id] = Object.assign({}, x, { done, autoDone: false, doneAt: done ? now() : null, updatedAt: now() }); });
    if (done) toast('Erledigt', { undo: () => commit(d => { d.todos[id] = Object.assign({}, S.data.todos[id], { done: false, doneAt: null, updatedAt: now() }); }) });
  }
  function viewTodos() {
    const t = todayISO(), f = S.todoFilter || '';
    const cs = classesSorted();
    const all = live(S.data.todos).filter(x => !f || (f === '-' ? !x.classId : x.classId === f));
    const open = all.filter(x => !x.done).sort(todoSort), done = all.filter(x => x.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    let html = pageHead('To-dos', `${plural(open.length, 'offene Aufgabe', 'offene Aufgaben')}`, `<button type="button" class="btn primary small" data-action="newTodo" data-cid="${f && f !== '-' ? f : ''}">${icon('plus')} Neu</button>`);
    html += `<div class="chipbar"><button type="button" class="fchip ${!f ? 'on' : ''}" data-action="todoFilter" data-f="">Alle</button>
      ${cs.map(c => `<button type="button" class="fchip ${f === c.id ? 'on' : ''}" ${ccStyle(c)} data-action="todoFilter" data-f="${c.id}"><i class="dot"></i>${esc(c.name)} <small>${esc(c.subject || '')}</small></button>`).join('')}
      <button type="button" class="fchip ${f === '-' ? 'on' : ''}" data-action="todoFilter" data-f="-">ohne Kurs</button></div>`;
    const we = addDaysISO(weekKey(t), 6);
    const groups = [['Überfällig', x => x.date && x.date < t], ['Heute', x => todoDue(x) === t], ['Morgen', x => todoDue(x) === addDaysISO(t, 1)],
      ['Diese Woche', x => todoDue(x) > addDaysISO(t, 1) && todoDue(x) <= we], ['Später', x => todoDue(x) > we], ['Ohne Datum', x => !todoDue(x)]];
    const used = new Set();
    for (const [name, fn] of groups) {
      const xs = open.filter(x => !used.has(x.id) && fn(x));
      xs.forEach(x => used.add(x.id));
      if (xs.length) html += `<section class="section"><div class="section-head"><h2>${name}</h2><span class="muted small">${xs.length}</span></div>${todoList(xs)}</section>`;
    }
    if (!open.length) html += emptyState('Alles erledigt', 'Trage ein, was du vor einer Stunde oder an einem Tag erledigen musst – z. B. Dateien hochladen, Vokabeltest erstellen, kopieren.', `<button type="button" class="btn primary" data-action="newTodo">${icon('plus')} To-do anlegen</button>`, 'todo');
    if (done.length) {
      html += `<section class="section"><div class="section-head"><h2>Erledigt</h2><button type="button" class="link" data-action="todoShowDone">${S.todoDone ? 'ausblenden' : `anzeigen (${done.length})`}</button></div>
        ${S.todoDone ? todoList(done.slice(0, 40)) + `<div class="btnrow"><button type="button" class="btn small ghost danger" data-action="todoClean">${icon('trash')} Erledigte entfernen</button></div>` : ''}</section>`;
    }
    return html;
  }


  /* ---------- Startmenü ---------- */
  // Design B: Cockpit – dunkler Kopf mit Tagesstreifen, darunter alles Offene an einer Stelle (je Zeile EIN Knopf)
  const fremdKurz = x => x.klassen?.length && !x.regel ? `${klassenTxt(x.klassen)} ${(x.fach || '').slice(0, 1)}` : (x.fach || 'Vertr.').slice(0, 6);
  function cockpitStrip(t) {
    const ls = lessonsOn(t).filter(l => !l.away), fr = untisFremd(t);
    const maxP = Math.max(8, ...ls.map(l => l.to), ...fr.map(x => x.to));
    const cells = [], notes = [];
    for (let p = 1; p <= maxP;) {
      const l = ls.find(x => x.from <= p && p <= x.to && !x.cancelled) || ls.find(x => x.from <= p && p <= x.to);
      const v = (!l || l.cancelled) && fr.find(x => x.from <= p && p <= x.to);
      // Doppelstunden als EIN Block; ein ausgefallener Block endet vor einer Vertretung, die in ihn fällt
      let end = v ? Math.min(v.to, maxP) : l ? Math.min(l.to, maxP) : p;
      if (!v && l && l.cancelled) for (let q = p + 1; q <= end; q++) if (fr.some(x => x.from <= q && q <= x.to)) { end = q - 1; break; }
      const nr = end > p ? `${p}–${end}` : String(p), span = end > p ? ` style="grid-column:span ${end - p + 1}"` : '';
      if (v) { // Vertretung bzw. Untis-Stunde ohne eigenen Kurs – Antippen öffnet Details/Mehrarbeit
        cells.push(`<button type="button" class="ck-p"${span} data-action="maOpen" data-uid="${esc(v.id)}" data-date="${t}" aria-label="${nr}. Stunde: ${v.regel ? '' : 'Vertretung '}${esc(v.titel)}">
        <small>${nr}</small><i class="ck-c fr ${v.regel ? 'regel' : ''} ${lessonRunning(v) ? 'now' : ''}">${esc(fremdKurz(v))}</i></button>`);
      } else if (!l) cells.push(`<span class="ck-p"><small>${p}</small><i class="ck-c free"></i></span>`);
      else {
        const c = l.cls, run = !l.cancelled && lessonRunning(l);
        cells.push(`<button type="button" class="ck-p"${span} data-action="lessonSheet" data-cid="${c.id}" data-date="${t}" data-from="${l.from}" aria-label="${nr}. Stunde: ${esc(clsLabel(c))}${l.cancelled ? ', entfällt' : ''}">
        <small>${nr}</small><i class="ck-c ${l.cancelled ? 'x' : ''} ${run ? 'now' : ''}" ${ccStyle(c)}>${esc(c.name)} ${esc((c.subject || '').slice(0, 1))}</i></button>`);
      }
      p = end + 1;
    }
    const run = ls.find(l => !l.cancelled && lessonRunning(l));
    if (run) notes.push(`<span>▲ jetzt: ${pLabel(run.from, run.to)}</span>`);
    // Ausfälle mit gleichem Grund zusammenfassen: „1.–2. und 5.–6. Std. entfallen – Unterrichtsgang Herne“
    const grund = new Map();
    for (const l of ls.filter(x => x.cancelled)) {
      const g = l.cancelled === true || l.cancelled === 'Ausfall' ? '' : String(l.cancelled);
      if (!grund.has(g)) grund.set(g, { r: [], h: 0 });
      const x = grund.get(g), r = l.from === l.to ? `${l.from}.` : `${l.from}.–${l.to}.`;
      if (!x.r.includes(r)) { x.r.push(r); x.h += l.hours; }
    }
    for (const [g, x] of grund) {
      const r = x.r.length > 1 ? `${x.r.slice(0, -1).join(', ')} und ${x.r[x.r.length - 1]}` : x.r[0];
      notes.push(`<span class="aus">${icon('ban')}${r} Std. ${x.h === 1 ? 'entfällt' : 'entfallen'}${g ? ` – ${esc(g)}` : ''}</span>`);
    }
    for (const x of fr) if (!x.regel) notes.push(`<span>${pLabel(x.from, x.to)} Vertretung ${esc(x.titel)}</span>`);
    return `<div class="ck-strip" style="--n:${maxP}">${cells.join('')}</div>${notes.length ? `<div class="ck-notes">${notes.slice(0, 4).join('')}</div>` : ''}`;
  }
  function cockpitOffen(t) {
    const rows = [];
    const row = (tag, tagCls, title, sub, btn, action, data = '', label = '') => rows.push(`<div class="ck-row"><span class="ck-tag ${tagCls}">${tag}${label ? `<small>${label}</small>` : ''}</span><div class="ck-txt"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div><button type="button" class="btn small ck-btn" data-action="${action}" ${data}>${btn}</button></div>`);
    const ws = weekKey(t);
    const stat = weekCourseStatus(ws);
    const miss = sum(stat.map(x => x.miss));
    if (miss) row(String(miss), 'o', `Mündliche Noten KW ${isoWeek(parseISO(ws))}`, `fehlen in ${stat.filter(x => x.miss).map(x => esc(clsLabel(x.c))).join(', ')}`, 'Eintragen', 'startNoten', '', miss === 1 ? 'Note' : 'Noten');
    const fehl = missingOverview().filter(r => r.ws < ws);
    if (fehl.length) row(String(fehl.length), 'o', 'Ältere Noten fehlen', `${plural(fehl.length, 'Kurswoche', 'Kurswochen')} aus früheren Wochen`, 'Ansehen', 'goto', 'data-view="fehlend"', fehl.length === 1 ? 'Woche' : 'Wochen');
    if (missingNames() || kurzeNamen()) row('Aa', 'i', missingNames() ? `${missingNames()} Namen fehlen` : 'Volle Nachnamen anzeigen', 'Einmal die Kürzel-Tabelle auswählen – gelesen wird nur auf diesem Gerät', 'Auswählen', 'kzWaehlen');
    const kzn = kmKzOffen();
    if (kzn.length) row('Kz', 'i', kzn.length === 1 ? 'Kürzel geändert' : `${kzn.length} Kürzel geändert`, kzn.slice(0, 8).map(s => `${hasLocalName(s) ? esc(s.name) + ': ' : ''}${esc(s.kmNeu.alt)} → ${esc(s.km)} (${esc(S.data.classes[s.classId].name)})`).join(' · ') + (kzn.length > 8 ? ' …' : ''), 'OK', 'kmKzOk');
    for (const x of kmAbgl().slice(0, 4)) row(String(x.rows.length), 'r', `${abglText(x)}: ${esc(x.main.titel)}`, `${esc(clsLabel(x.c))} · im Klausurmanager korrigiert${x.rows.some(r => r.art === 'nt' || r.e.ns || r.e.war) ? ' · Nachschrift?' : ''}`, 'Prüfen', 'kmAbgl', `data-id="${esc(x.id)}"`, x.rows.length === 1 ? 'Note' : 'Noten');
    for (const e of kmMissingResults().slice(0, 3)) row('KA', 'r', `Noten fehlen: ${esc(e.titel)}`, `${esc(e.kurs)} · seit ${esc(e.fertig)} fertig korrigiert`, 'Einfügen', 'kmAsk', `data-eid="${e.id}"`);
    const tds = todosHeute(t);
    if (tds.length) row(String(tds.length), 'i', 'To-dos heute &amp; morgen', tds.slice(0, 3).map(x => esc(x.text || x.title || 'To-do')).join(' · '), 'Ansehen', 'startTodos', '', tds.length === 1 ? 'To-do' : 'To-dos');
    const tc = termCfg();
    const zEnds = [[tc.hj1End, 'Halbjahreszeugnis'], [tc.end, 'Jahreszeugnis']].filter(([d]) => d && diffDays(t, d) <= 21 && diffDays(t, d) >= -10);
    if (zEnds.length && classesSorted().some(c => studentsOf(c.id).length)) { const [d, l] = zEnds[0]; const n = diffDays(t, d); row('Z', 'p', 'Zeugnisnoten festlegen', `${l} ${n > 0 ? `in ${n} Tagen` : n === 0 ? 'heute' : 'steht an'}`, 'Öffnen', 'startZeugnis'); }
    if (inHJ2() && tc.warnDeadline) {
      const n = diffDays(t, tc.warnDeadline), wsum = warnSummary();
      if (n >= 0 && n <= 30 && wsum.total) row('!', 'r', 'Blaue Briefe prüfen', `Frist ${relDays(n)}${wsum.open ? ` · ${wsum.open} offen` : ''}`, 'Öffnen', 'openWarn');
    }
    if (maAlt().length) row(String(maAlt().length), 'g', 'Mehrarbeit des letzten Schuljahres', 'Anträge gestellt? Dann kann sie gelöscht werden', 'Ansehen', 'goto', 'data-view="mehrarbeit"', 'Einträge');
    if (!rows.length) return '';
    return `<section class="section ck-offen"><div class="section-head"><h2>Zu erledigen</h2><span class="muted small">${rows.length}</span></div><div class="ck-list">${rows.join('')}</div></section>`;
  }
  // Ausfälle, die per terminId an einem Termin hängen: als Stunden des Tages („06c 3.–4. Std.“)
  const terminAusfaelle = e => lessonsOn(e.date).filter(l => !l.away && l.ausfall && l.ausfall.terminId === e.id);
  // Demnächst: Prüfungen, Termine, Ausfälle, Ferien und Schulkalender der nächsten 7 Tage – Datum als linke Spalte, ganze Zeile antippbar
  function cockpitDemnaechst(t) {
    const to = addDaysISO(t, 7), items = [];
    const zeit = (von, bis) => von ? `${von}${bis ? '–' + bis : ''} Uhr` : '';
    const row = (tag, tagCls, title, sub, eid = null) => {
      const inner = `<span class="ck-tg ${tagCls}">${tag}</span><span class="ck-ax"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>`;
      return eid ? `<button type="button" class="ck-it" data-action="editEvent" data-eid="${eid}">${inner}${icon('right')}</button>` : `<div class="ck-it">${inner}</div>`;
    };
    const evs = live(S.data.events), ids = new Set(evs.map(e => e.id));
    for (const e of evs) {
      if (e.date <= t || e.date > to || e.type === 'tausch') continue;
      if (e.type === 'ausfall' && e.terminId && ids.has(e.terminId)) continue; // steht beim Termin
      const c = e.classId ? S.data.classes[e.classId] : null;
      if (e.type === 'pruefung') {
        const inf = examInfo(e), kind = e.kind || 'Prüfung';
        const sub = inf.lessons == null ? '' : inf.lessons === 0 ? 'keine Stunde mehr davor' : `noch ${plural(inf.lessons, 'Unterrichtsstunde', 'Unterrichtsstunden')}`;
        items.push({ date: e.date, ord: 0, sort: e.time || '', html: row(kind === 'Klassenarbeit' ? 'KA' : esc(kind.slice(0, 8)), 'p', `${esc(kind)}${c?.subject ? ' ' + esc(c.subject) : ''}${c ? ' · ' + esc(c.name) : ''}`, sub, e.id) });
      } else if (e.type === 'ausfall') {
        const sub = [e.from != null ? pLabel(e.from, e.to ?? e.from) : 'ganzer Tag', e.note && e.note !== 'Ausfall' ? esc(e.note) : ''].filter(Boolean).join(' · ');
        items.push({ date: e.date, ord: 1, sort: '', html: row('Ausfall', 'r', c ? esc(clsLabel(c)) : 'Ausfall', sub, e.id) });
      } else {
        const why = ausserhalb(e.date, e.time, e.timeEnd);
        const aus = terminAusfaelle(e);
        const byCls = new Map();
        for (const l of aus) { const r = l.from === l.to ? `${l.from}.` : `${l.from}.–${l.to}.`; const a = byCls.get(l.cls.name) || []; if (!a.includes(r)) a.push(r); byCls.set(l.cls.name, a); }
        const ausTxt = aus.length ? `${[...byCls].map(([n, r]) => `${esc(n)} ${r.length > 1 ? r.slice(0, -1).join(', ') + ' und ' + r[r.length - 1] : r[0]} Std.`).join(', ')} ${sum(aus.map(l => l.hours)) === 1 ? 'entfällt' : 'entfallen'}` : '';
        const sub = [zeit(e.time, e.timeEnd), !aus.length && e.from != null ? pLabel(e.from, e.to ?? e.from) : '', !aus.length && c ? esc(clsLabel(c)) : '', ausTxt, why ? esc(why) : '', esc(e.note || '')].filter(Boolean).join(' · ');
        items.push({ date: e.date, ord: 2, sort: e.time || '', html: row('Termin', 't', esc(evTitle(e)), sub, e.id) });
      }
    }
    for (let x = addDaysISO(t, 1); x <= to; x = addDaysISO(x, 1)) {
      for (const k of calItemsOn(x)) { // Schulkalender: nur, was vor oder nach dem eigenen Unterricht liegt
        if (k.art !== 'schule' || k.untis || !k.ganztags && k.start.slice(0, 10) !== x) continue;
        const why = k.ganztags ? ausserhalb(x) : ausserhalb(x, k.start.slice(11, 16), k.ende.slice(0, 10) === x ? k.ende.slice(11, 16) : '23:59');
        if (why) items.push({ date: x, ord: 2, sort: k.ganztags ? '' : k.start.slice(11, 16), html: row('Termin', 't', esc(k.titel || 'Termin'), [k.ganztags ? 'ganztägig' : zeit(k.start.slice(11, 16), k.ende.slice(11, 16)), k.ort ? esc(k.ort) : '', esc(why), 'Schulkalender'].filter(Boolean).join(' · ')) });
      }
      const f = feiertage(parseISO(x).getFullYear()).get(x);
      if (f && wdOf(x) < 5) items.push({ date: x, ord: 3, sort: '', html: row('Feiertag', 'g', esc(f), '') });
    }
    for (const h of live(S.data.holidays)) if (h.from > t && h.from <= to) items.push({ date: h.from, ord: 3, sort: '', html: row('Ferien', 'g', esc(h.name), `bis ${fmtISO(h.to, true)}`) });
    if (!items.length) return '';
    items.sort((x, y) => x.date.localeCompare(y.date) || x.ord - y.ord || x.sort.localeCompare(y.sort));
    const days = [];
    for (const it of items) { const d = days[days.length - 1]; if (d && d.date === it.date) d.rows.push(it.html); else days.push({ date: it.date, rows: [it.html] }); }
    const html = days.map(d => `<div class="ck-dd"><div class="ck-dl">${diffDays(todayISO(), d.date) === 1 ? 'Morgen' : WD[wdOf(d.date)]}<b>${fmtISO(d.date)}</b></div><div class="ck-di">${d.rows.join('')}</div></div>`).join('');
    return `<section class="section ck-demn"><div class="section-head"><h2>Demnächst</h2><span class="muted small">bis ${WD[wdOf(to)]} ${fmtISO(to)}</span></div><div class="ck-list">${html}</div></section>`;
  }
  // Termine des Tages im dunklen Kopf: Liste mit Zeitspalte, ganztägig zuerst, dann nach Uhrzeit.
  // Ausfälle stehen im Stundenstreifen bzw. beim Termin, an dem sie hängen – nicht noch einmal einzeln.
  function cockpitAgenda(t) {
    const items = [], evs = eventsOn(t).filter(e => e.type !== 'tausch'), ids = new Set(evs.map(e => e.id));
    const ls = lessonsOn(t).filter(l => !l.away);
    const inStrip = e => ls.some(l => l.ausfall?.id === e.id || (l.ausfaelle || []).some(a => a.ev?.id === e.id));
    const row = (k, lbl, dot, title, sub, eid) => items.push({ k, html: `<${eid ? `button type="button" data-action="editEvent" data-eid="${eid}"` : 'div'} class="ck-ar"><span class="ck-at ${k ? '' : 'all'}">${esc(lbl)}</span><i class="ck-dot ${dot}"></i><span class="ck-ax"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${eid ? icon('right') + '</button>' : '</div>'}` });
    for (const e of evs) {
      if (e.type === 'ausfall' && (e.terminId && ids.has(e.terminId) || inStrip(e))) continue;
      const c = e.classId ? S.data.classes[e.classId] : null, sub = [];
      let title = esc(evTitle(e));
      if (e.type === 'pruefung') title = `${esc(e.kind || 'Prüfung')}${c ? ` ${esc(c.name)}${c.subject ? ' ' + esc(c.subject) : ''}` : ''}`;
      else if (e.type === 'ausfall') { title = c ? `Ausfall ${esc(clsLabel(c))}` : 'Ausfall'; }
      const aus = e.type === 'termin' ? terminAusfaelle(e) : [];
      if (aus.length) { const h = sum(aus.map(l => l.hours)); sub.push(`${[...new Set(aus.map(l => esc(l.cls.name)))].join(', ')} · ersetzt ${plural(h, 'Stunde', 'Stunden')}`); }
      else if (c && e.type !== 'pruefung' && e.type !== 'ausfall') sub.push(esc(clsLabel(c)));
      if (e.note && !(e.type === 'ausfall' && e.note === 'Ausfall')) sub.push(esc(e.note));
      const per = e.from != null ? [e.from, e.to ?? e.from] : null;
      const k = e.time || (per ? periodTimes(per[0], per[1], t).start || '00:00' : '');
      const lbl = e.time ? e.time + (e.timeEnd ? '–' + e.timeEnd : '') : per ? (per[0] === per[1] ? `${per[0]}. Std.` : `${per[0]}.–${per[1]}. Std.`) : 'ganztägig';
      row(k, lbl, e.type, title, sub.join(' · '), e.id);
    }
    for (const k of calItemsOn(t)) {
      const art = k.untis ? 'untis' : k.art;
      row(k.ganztags ? '' : calTime(k), calTime(k), k.gemeinsam ? 'privat gemeinsam' : art, esc(k.titel || 'Termin'), [calArtLabel(k), k.ort ? esc(k.ort) : ''].filter(Boolean).join(' · '));
    }
    if (!items.length) return '';
    items.sort((a, b) => a.k.localeCompare(b.k));
    return `<div class="ck-agenda"><h3>${items.length === 1 ? 'Termin' : `${items.length} Termine`}</h3>${items.map(x => x.html).join('')}</div>`;
  }
  function cockpitWeek(t) { // nur am Laptop sichtbar: Mo–Fr × Stunden, Zelle öffnet die Stunde
    const ws = weekKey(t), days = [0, 1, 2, 3, 4].map(i => addDaysISO(ws, i));
    const per = days.map(d => freeReason(d) ? null : lessonsOn(d).filter(l => !l.away));
    const frs = days.map(d => untisFremd(d));
    const maxP = Math.max(6, ...per.flatMap(ls => (ls || []).map(l => l.to)), ...frs.flat().map(x => x.to));
    let h = `<div class="ckw-g ckw-h"><span></span>${days.map((d, i) => `<span class="${d === t ? 'today' : ''}">${WD[i]}</span>`).join('')}</div>`;
    for (let p = 1; p <= maxP; p++) {
      h += `<div class="ckw-g"><span class="ckw-n">${p}</span>${days.map((d, i) => {
        const ls = per[i];
        if (!ls) return '<span class="ckw-c off"></span>';
        const l = ls.find(x => x.from <= p && p <= x.to && !x.cancelled) || ls.find(x => x.from <= p && p <= x.to);
        const v = (!l || l.cancelled) && frs[i].find(x => x.from <= p && p <= x.to);
        if (v) return `<button type="button" class="ckw-c fr ${v.regel ? 'regel' : ''}" data-action="maOpen" data-uid="${esc(v.id)}" data-date="${d}" title="${v.regel ? '' : 'Vertretung: '}${esc(v.titel)}">${esc(fremdKurz(v))}</button>`;
        if (!l) return '<span class="ckw-c"></span>';
        return `<button type="button" class="ckw-c ${l.cancelled ? 'x' : ''}" ${ccStyle(l.cls)} data-action="lessonSheet" data-cid="${l.cls.id}" data-date="${d}" data-from="${l.from}" title="${esc(clsLabel(l.cls))}${l.cancelled ? ' – entfällt' : ''}">${esc(l.cls.name)} ${esc((l.cls.subject || '').slice(0, 1))}</button>`;
      }).join('')}</div>`;
    }
    return `<section class="section ck-week"><div class="section-head"><h2>${ws === weekKey(todayISO()) ? 'Diese Woche' : `KW ${isoWeek(parseISO(ws))}`}</h2><button type="button" class="link" data-action="ckWoche" data-ws="${ws}">Plan ${icon('right')}</button></div><div class="ckw">${h}</div></section>`;
  }
  // Cockpit blättern: nächster/voriger Schultag (Sa/So werden übersprungen)
  function ckStep(d, dir) { let x = d; do x = addDaysISO(x, dir); while (wdOf(x) > 4); return x; }
  function viewStart() {
    const heute = todayISO();
    const t = S.ckDate || heute, isToday = t === heute;
    const free = freeReason(t);
    const cs = classesSorted();
    const ls = lessonsOn(t).filter(l => !l.away);
    const hours = sum(ls.filter(l => !l.cancelled).map(l => l.hours)) + sum(untisFremd(t).map(x => x.hours)), ausH = sum(ls.filter(l => l.cancelled).map(l => l.hours));
    const hc = holidayCountdown(t);
    // Kennzahlen als Pillen, die umbrechen dürfen (vorher lief die Zeile mit dem Ferien-Countdown aus dem Bildschirm)
    const pills = [];
    if (free) pills.push(`<span class="ck-pill">${esc(free)}</span>`);
    else if (!ls.length && !hours) pills.push('<span class="ck-pill">kein Unterricht</span>');
    else if (!hours) pills.push(`<span class="ck-pill warn">Unterricht entfällt (${ausH} Std.)</span>`);
    else {
      pills.push(`<span class="ck-pill">${plural(hours, 'Stunde', 'Stunden')}</span>`);
      if (ausH) pills.push(`<span class="ck-pill warn">${ausH} Std. ${ausH === 1 ? 'entfällt' : 'entfallen'}</span>`);
    }
    const holName = n => String(n).replace(/\s+\d{4}(\s*\/\s*\d{2,4})?$/, ''); // „Weihnachtsferien 2026“ → „Weihnachtsferien“
    if (hc) pills.push(hc.now ? `<span class="ck-pill hol">${esc(hc.now.name)} bis ${fmtISO(hc.now.to, true)}</span>`
      : `<span class="ck-pill hol"><b>${hc.n}</b> ${hc.n === 1 ? 'Schultag' : 'Schultage'} bis ${esc(holName(hc.next.name))}</span>`);
    const hh = new Date().getHours(), nm = S.data.prefs?.profil?.name;
    const greet = `${hh < 11 ? 'Guten Morgen' : hh < 17 ? 'Hallo' : 'Guten Abend'}${nm ? ', ' + esc(nm) : ''}`;
    const dn = diffDays(heute, t);
    const rel = isToday ? greet : dn === 1 ? 'Morgen' : dn === -1 ? 'Gestern' : dn > 0 ? `in ${dn} Tagen` : `vor ${-dn} Tagen`;
    const nav = `<div class="ck-nav"><button type="button" class="icon-btn" data-action="ckPrev" aria-label="Vorheriger Tag" title="Vorheriger Tag">${icon('left')}</button>
      <div class="ck-date"><h1>${WD[wdOf(t)]}, ${fmtISO(t)}</h1><p class="ck-greet">${rel} · KW ${isoWeek(parseISO(t))}</p></div>${isToday ? '' : '<button type="button" class="btn small" data-action="ckToday">Heute</button>'}
      <button type="button" class="icon-btn" data-action="ckNext" aria-label="Nächster Tag" title="Nächster Tag">${icon('right')}</button></div>`;
    let html = `<div class="start-head ck-head">${nav}<div class="ck-pills">${pills.join('')}</div>${cs.length && !free ? cockpitStrip(t) : ''}${cockpitAgenda(t)}</div>`;
    if (!cs.length) return html + noCourses();
    const ga = wvCards() + cockpitOffen(heute) + cockpitDemnaechst(t);
    html += `<div class="ck-cols"><div class="ck-ga">${ga || `<p class="empty-line">${icon('check')} Nichts zu erledigen, in den 7 Tagen ${isToday ? '' : `ab ${fmtISO(t)} `}steht nichts an.</p>`}</div><div class="ck-gb">${cockpitWeek(t)}</div></div>`;
    return html;
  }
  // Reiter „Eintragen“: alles, was man neu anlegen kann, an einer Stelle
  function viewNeu() {
    const cs = classesSorted();
    const noten = [], plan = [['newEvent', 'pruefung', 'flag', 'Prüfung ansetzen', 'Klassenarbeit, Klausur, Test'], ['newEvent', 'termin', 'cal', 'Termin', 'auch mit ausfallenden Stunden'],
      ['newEvent', 'ausfall', 'ban', 'Ausfall', 'Stunde oder ganzer Tag']];
    if (cs.some(c => partnersOf(c).length)) plan.push(['newEvent', 'tausch', 'swap', 'Stunden tauschen', 'gleiche Klasse, anderes Fach']);
    if (cs.some(c => studentsOf(c.id).length)) noten.push(['startNoten', '', 'edit', 'Mündliche Noten', 'Wochennote oder Einzelnoten je Kind']);
    if (cs.some(c => c.vocab)) noten.push(['startVocab', '', 'exam', 'Vokabeltest', 'Punkte → Note'], ['startGram', '', 'exam', 'Test – irregular verbs', 'Lücken → Note']);
    if (kmKey()) noten.push(['kmPaste', '', 'copy', 'Klausurnoten einfügen', 'aus der Korrektur-App']);
    const orga = [['newTodo', '', 'todo', 'To-do', 'mit Datum, Uhrzeit, Erinnerung'], ['newWv', '', 'bell', 'Wiedervorlage', 'erinnern lassen, dann weiterschieben'], ['maNew', '', 'clock', 'Vertretung nachtragen', 'für die Mehrarbeit']];
    const tile = ([a, type, ic, title, sub]) => `<button type="button" class="start-tile c-neu" data-action="${a}" ${type ? `data-type="${type}"` : ''}>${icon(ic)}<b>${title}</b><small>${sub}</small></button>`;
    const grp = (h, ic, cls, items) => items.length ? `<section class="neu-sec ${cls}"><h2><span class="neu-ic">${icon(ic)}</span>${h}</h2><div class="start-grid neu-grid">${items.map(tile).join('')}</div></section>` : '';
    return pageHead('Eintragen', 'Was möchtest du neu eintragen?') + grp('Noten', 'edit', 'n-noten', noten) + grp('Termine &amp; Unterricht', 'cal', 'n-plan', plan) + grp('Organisation', 'todo', 'n-orga', orga);
  }
  // Schultage (Mo–Fr ohne Feiertage/Ferien) ab heute bis vor die nächsten Ferien
  function holidayCountdown(t) {
    const cur = holidayOn(t);
    if (cur) return { now: cur };
    const next = live(S.data.holidays).filter(h => h.from > t).sort((a, b) => a.from.localeCompare(b.from))[0];
    if (!next) return null;
    let n = 0;
    for (let d = t; d < next.from; d = addDaysISO(d, 1)) if (!freeReason(d)) n++;
    return { next, n };
  }
  function holidayStrip(t) { // Ferien bzw. Countdown als Streifen über die ganze Breite
    const hc = holidayCountdown(t);
    if (!hc) return '';
    return hc.now ? `<div class="hol-strip">${icon('sun')}<b>${esc(hc.now.name)}</b><span>bis ${fmtISO(hc.now.to, true)}</span></div>`
      : `<div class="hol-strip"><b>${hc.n}</b><span>${hc.n === 1 ? 'Schultag' : 'Schultage'} bis ${esc(hc.next.name)}</span></div>`;
  }
  function todayBanner(t) {
    const items = [];
    for (const e of eventsOn(t)) items.push(`<li>${picto(e.type === 'pruefung' ? 'pruefung' : e.type === 'ausfall' ? 'ausfall' : 'termin', 'sm')}<span><b>${esc(evTitle(e))}</b>${e.classId ? ` · ${esc(clsLabel(S.data.classes[e.classId]))}` : ''}${e.time ? ` · ${esc(e.time)}${e.timeEnd ? '–' + esc(e.timeEnd) : ''} Uhr` : ''}</span></li>`);
    for (const x of todosHeute(t).filter(x => todoDue(x) <= t)) items.push(`<li>${picto('todo', 'sm')}<span><b>${esc(x.text || x.title || 'To-do')}</b> · To-do</span></li>`);
    const cal = calItemsOn(t), schule = cal.filter(x => x.art === 'schule'), privat = cal.filter(x => x.art === 'privat');
    items.push(...schule.map(calLi));
    if (privat.length) items.push(`<li class="tb-sub">Privat</li>`, ...privat.map(calLi));
    const hc = holidayCountdown(t);
    const cd = !hc ? '' : hc.now ? `<div class="tb-count"><b>${esc(hc.now.name)}</b><span>bis ${fmtISO(hc.now.to, true)}</span></div>`
      : `<div class="tb-count"><b>${hc.n}</b><span>${hc.n === 1 ? 'Schultag' : 'Schultage'} bis ${esc(hc.next.name)}</span></div>`;
    return `<section class="today-banner"><div class="tb-main"><h2>Heute</h2>${items.length ? `<ul>${items.join('')}</ul>` : '<p class="muted small">Keine Termine heute.</p>'}</div>${cd}</section>`;
  }
  async function pickCourse(title, list, todayFirst = true) {
    const t = todayISO();
    const today = todayFirst ? [...new Set(lessonsOn(t).filter(l => !l.away && !l.cancelled).map(l => l.cls.id))].filter(id => list.some(c => c.id === id)) : [];
    const rest = list.map(c => c.id).filter(id => !today.includes(id));
    if (today.length + rest.length === 1) return today[0] || rest[0];
    const btn = id => { const c = S.data.classes[id]; return `<button type="button" class="pick-course" ${ccStyle(c)} data-cid="${id}"><b>${esc(c.name)}</b> ${esc(c.subject || '')}</button>`; };
    return openModal({
      title,
      body: `${today.length ? `<h4 class="pick-h">Heute</h4><div class="pick-grid">${today.map(btn).join('')}</div>` : ''}
        ${rest.length ? `<h4 class="pick-h">${today.length ? 'Weitere Kurse' : 'Kurse'}</h4><div class="pick-grid">${rest.map(btn).join('')}</div>` : ''}`,
      actions: [{ label: 'Abbrechen', value: null }],
      mount: (root, close) => root.addEventListener('click', e => { const b = e.target.closest('[data-cid]'); if (b) close(b.dataset.cid); })
    });
  }
  const openCourseTab = (cid, tab) => { S.view = 'kurse'; S.courseId = cid; S.classId = cid; S.courseTab = tab; S.detailStudent = null; S.assessId = null; saveUI(); render(); window.scrollTo(0, 0); };
  async function startNoten() {
    const t = todayISO();
    const ls = lessonsOn(t).filter(l => !l.away && !l.cancelled && studentsOf(l.cls.id).length);
    const cur = ls.find(l => lessonRunning(l)) || ls.find(l => lessonStarted(l) && now() - tsOf(l.date, l.end) < 90 * 60000);
    if (cur) return openNoten(cur.cls.id, t);
    const today = [...new Set(ls.map(l => l.cls.id))];
    const rest = classesSorted().filter(c => !today.includes(c.id) && studentsOf(c.id).length).map(c => c.id);
    const wst = new Map(weekCourseStatus(weekKey(t)).map(x => [x.c.id, x]));
    const badge = id => { const x = wst.get(id); return !x ? '' : x.miss ? `<em class="pc-st open">${x.miss} fehlen</em>` : `<em class="pc-st ok">${icon('check')} fertig</em>`; };
    const btn = id => { const c = S.data.classes[id]; return `<button type="button" class="pick-course" ${ccStyle(c)} data-cid="${id}"><b>${esc(c.name)}</b> ${esc(c.subject || '')}${badge(id)}</button>`; };
    const cid = await openModal({
      title: 'Noten eintragen – welcher Kurs?',
      body: `${today.length ? `<h4 class="pick-h">Heute</h4><div class="pick-grid">${today.map(btn).join('')}</div>` : ''}
        ${rest.length ? `<h4 class="pick-h">${today.length ? 'Weitere Kurse' : 'Kurse'}</h4><div class="pick-grid">${rest.map(btn).join('')}</div>` : ''}
        ${!today.length && !rest.length ? '<p>Noch keine Kurse mit Kindern – trage unter Kurse die Namen ein.</p>' : ''}`,
      actions: [{ label: 'Abbrechen', value: null }],
      mount: (root, close) => root.addEventListener('click', e => { const b = e.target.closest('[data-cid]'); if (b) close(b.dataset.cid); })
    });
    if (cid) openNoten(cid, t);
  }

  /* ---------- Heute ---------- */
  function todosHeute(d) { // fällig heute (inkl. überfällig) bzw. schon morgen fällig
    const t = todayISO(), d1 = addDaysISO(d, 1);
    return openTodos().filter(x => { const due = todoDue(x); return due && (d === t ? due <= d1 : due === d || due === d1); }).sort(todoSort);
  }
  function soonItems(d, days = 3) { // was in den nächsten Tagen ansteht (ohne heute)
    const to = addDaysISO(d, days), out = [];
    for (const e of live(S.data.events)) if (e.date > d && e.date <= to && !(e.type === 'termin' && ausserhalb(e.date, e.time, e.timeEnd))) out.push({ date: e.date, ord: e.type === 'pruefung' ? 0 : e.type === 'ausfall' ? 1 : 2, html: eventRow(e, { showCountdown: true }) });
    const rel = iso => { const n = diffDays(todayISO(), iso); return n === 1 ? 'morgen' : n > 1 ? `in ${n} T.` : ''; };
    for (const h of live(S.data.holidays)) if (h.from > d && h.from <= to) out.push({ date: h.from, ord: 3, html: `<div class="ev-row static">${picto('ferien')}<span class="ev-date"><b>${WD[wdOf(h.from)]}</b>${fmtISO(h.from)}</span><span class="ev-main"><strong>${esc(h.name)}</strong><small>bis ${fmtISO(h.to, true)}</small></span><span class="ev-right"><b>${rel(h.from)}</b></span></div>` });
    for (let i = 1; i <= days; i++) { const iso = addDaysISO(d, i), f = feiertage(parseISO(iso).getFullYear()).get(iso); if (f && wdOf(iso) < 5) out.push({ date: iso, ord: 3, html: `<div class="ev-row static">${picto('feiertag')}<span class="ev-date"><b>${WD[wdOf(iso)]}</b>${fmtISO(iso)}</span><span class="ev-main"><strong>${esc(f)}</strong><small>Feiertag – kein Unterricht</small></span><span class="ev-right"><b>${rel(iso)}</b></span></div>` }); }
    return out.sort((x, y) => x.date.localeCompare(y.date) || x.ord - y.ord);
  }
  function viewHeute() {
    const t = todayISO();
    const d = S.heuteDate || t;
    const isToday = d === t;
    const ls = lessonsOn(d).filter(l => !l.away);
    const free = freeReason(d);
    const title = isToday ? 'Heute' : d === addDaysISO(t, 1) ? 'Morgen' : d === addDaysISO(t, -1) ? 'Gestern' : WD_LONG[wdOf(d)];
    const nav = `<div class="day-nav">
        <button type="button" class="icon-btn" data-action="dayPrev" aria-label="Vorheriger Tag">${icon('left')}</button>
        ${isToday ? '' : '<button type="button" class="btn small" data-action="dayToday">Heute</button>'}
        <button type="button" class="icon-btn" data-action="dayNext" aria-label="Nächster Tag">${icon('right')}</button>
      </div>`;
    let html = pageHead(title, `${fmtLong(d)} · KW ${isoWeek(parseISO(d))}`, nav);
    if (!classesSorted().length) return html + noCourses();
    // Unterricht: heute nur, was noch ansteht (gehaltene Stunden einklappbar)
    const over = l => isToday && lessonStarted(l) && !lessonRunning(l);
    const upcoming = ls.filter(l => !over(l)), past = ls.filter(over);
    const shown = S.showPast ? ls : upcoming;
    const hoursLeft = sum(upcoming.filter(l => !l.cancelled).map(l => l.hours));
    const evs = eventsOn(d).sort((a, b) => a.type.localeCompare(b.type));
    const soon = soonItems(d, 3);
    const tds = todosHeute(d);
    const reminders = isToday ? reminderBanner() + warnCard() : '';
    html += heuteGlance(d) + heuteBody(d);
    return html;
  }

  function heuteCounts(d) {
    const evs = eventsOn(d).filter(e => e.type !== 'tausch'), cal = calItemsOn(d, { alle: d < todayISO() });
    return { dienst: evs.length + cal.filter(x => x.art === 'schule').length, privat: cal.filter(x => x.art === 'privat').length };
  }
  function heuteGlance(d) {
    const t = todayISO(), isToday = d === t, free = freeReason(d);
    const ls = lessonsOn(d).filter(l => !l.away).concat(untisFremd(d));
    const upcoming = ls.filter(l => !(isToday && lessonStarted(l) && !lessonRunning(l)));
    const hoursLeft = sum(upcoming.filter(l => !l.cancelled).map(l => l.hours));
    const n = heuteCounts(d), tds = todosHeute(d);
    return glance([
      { value: free ? '–' : String(hoursLeft), label: free ? esc(free) : upcoming.length ? (isToday ? 'Std. stehen an' : 'Stunden') : ls.length ? 'Unterricht vorbei' : 'kein Unterricht', tone: hoursLeft ? 'less' : 'less zero', action: 'scrollTo', data: 'data-target="h-unterricht"' },
      { value: String(n.dienst), label: 'Dienstlich', tone: n.dienst ? 'term' : 'term zero', action: 'scrollTo', data: 'data-target="h-termine"' },
      { value: String(n.privat), label: 'Privat', tone: n.privat ? 'exam' : 'exam zero', action: 'scrollTo', data: 'data-target="h-termine"' },
      { value: String(tds.length), label: 'To-dos', tone: tds.length ? 'tdo' : 'tdo zero', action: 'scrollTo', data: 'data-target="h-todos"' }
    ], true);
  }
  function heuteTermine(d) {
    const t = todayISO(), isToday = d === t;
    const evs = eventsOn(d).filter(e => e.type !== 'tausch').sort((a, b) => a.type.localeCompare(b.type));
    let html = '';
    // 2. Termine des Tages
    html += `<section class="section" id="h-termine"><div class="section-head"><h2>${picto('termin', 'sm')} Termine ${isToday ? 'heute' : 'an diesem Tag'}</h2><button type="button" class="link" data-action="newEvent" data-date="${d}" data-type="termin">${icon('plus')} Termin</button></div>
      ${(() => { const cal = calItemsOn(d, { alle: d < todayISO() }), sch = cal.filter(x => x.art === 'schule'), pr = cal.filter(x => x.art === 'privat');
        if (!evs.length && !cal.length) return `<p class="empty-line">Keine Termine ${isToday ? 'heute' : 'an diesem Tag'}.</p>`;
        return (evs.length || sch.length ? `<h3 class="sub-label">Dienstlich</h3><div class="ev-list">${evs.map(e => eventRow(e)).join('')}${sch.map(x => calRow(x, d)).join('')}</div>` : '')
          + (pr.length ? `<h3 class="sub-label">Privat</h3><div class="ev-list">${pr.map(x => calRow(x, d)).join('')}</div>` : ''); })()}</section>`;

    return html;
  }
  // Dienstliche Termine außerhalb des eigenen Unterrichts (früher kommen, länger bleiben, Samstag) – Rest der Woche, ab Freitag auch die nächste
  function unterrichtSpanne(d) {
    const ls = lessonsOn(d).filter(l => !l.away && !l.cancelled).concat(untisFremd(d));
    if (!ls.length) return null;
    return { von: ls.map(l => l.start).sort()[0], bis: ls.map(l => l.end).sort().pop() };
  }
  function ausserhalb(d, von, bis) { // Grund, warum der Termin außerhalb des Unterrichts liegt – sonst null
    const fr = freeReason(d);
    if (fr && fr !== 'Wochenende') return null; // Ferien und Feiertage nicht
    const sp = unterrichtSpanne(d);
    if (!sp) return fr ? WD_LONG[wdOf(d)] : 'kein Unterricht';
    if (!von) return null; // ganztägig oder ohne Uhrzeit an einem Unterrichtstag: nur tagesaktuell
    if (bis && bis > sp.bis) return `Unterricht bis ${sp.bis}`;
    if (!bis && von >= sp.bis) return `Unterricht bis ${sp.bis}`;
    if (von < sp.von) return `Unterricht ab ${sp.von}`;
    return null;
  }
  function wocheAusserhalb(d) {
    const end = addDaysISO(weekKey(d), wdOf(d) >= 4 ? 13 : 6), out = [];
    for (let x = addDaysISO(d, 1); x <= end; x = addDaysISO(x, 1)) {
      for (const e of eventsOn(x)) {
        if (e.type !== 'termin') continue;
        const why = ausserhalb(x, e.time, e.timeEnd);
        if (why) out.push({ date: x, sort: e.time || '', html: eventRow(e, { why }) });
      }
      for (const t of calItemsOn(x)) {
        if (t.art !== 'schule' || t.untis || !t.ganztags && t.start.slice(0, 10) !== x) continue;
        const why = t.ganztags ? ausserhalb(x) : ausserhalb(x, t.start.slice(11, 16), t.ende.slice(0, 10) === x ? t.ende.slice(11, 16) : '23:59');
        if (why) out.push({ date: x, sort: t.ganztags ? '' : t.start.slice(11, 16), html: calRow(t, x, why) });
      }
    }
    return { end, items: out.sort((a, b) => a.date.localeCompare(b.date) || a.sort.localeCompare(b.sort)) };
  }
  function heuteWoche(d) {
    const { end, items } = wocheAusserhalb(d), ws = weekKey(d), nws = addDaysISO(ws, 7), zwei = end > addDaysISO(ws, 6);
    const head = `<div class="section-head"><h2>${picto('termin', 'sm')} Außerhalb deines Unterrichts</h2><span class="muted small">${zwei ? 'diese und nächste Woche' : 'diese Woche'}</span></div>`;
    if (!items.length) return `<section class="section" id="h-woche">${head}<p class="empty-line">${zwei ? 'Bis Ende nächster Woche' : 'Diese Woche'} keine Termine vor oder nach deinem Unterricht.</p></section>`;
    const block = (label, ls) => ls.length ? `${zwei ? `<h3 class="sub-label">${label}</h3>` : ''}<div class="ev-list">${ls.map(x => x.html).join('')}</div>` : '';
    return `<section class="section" id="h-woche">${head}${block('Diese Woche', items.filter(x => x.date < nws))}${block(`Nächste Woche · KW ${isoWeek(parseISO(nws))}`, items.filter(x => x.date >= nws))}</section>`;
  }
  function heuteBody(d, opts = {}) {
    const t = todayISO();
    const isToday = d === t;
    const ls = lessonsOn(d).filter(l => !l.away).concat(untisFremd(d)).sort(byTime);
    const free = freeReason(d);
    const over = l => isToday && lessonStarted(l) && !lessonRunning(l);
    const upcoming = ls.filter(l => !over(l)), past = ls.filter(over);
    const shown = S.showPast ? ls : upcoming;
    const evs = eventsOn(d).filter(e => e.type !== 'tausch').sort((a, b) => a.type.localeCompare(b.type));
    const soon = soonItems(d, 3);
    const tds = todosHeute(d);
    const reminders = isToday ? wvCards() + reminderBanner() + warnCard() : '';
    let html = '';
    if (!opts.ohneTermine) html += heuteTermine(d) + heuteWoche(d);
    // 1. Anstehender Unterricht
    html += `<section class="section" id="h-unterricht"><div class="section-head"><h2>${picto('lesson', 'sm')} ${isToday ? 'Anstehender Unterricht' : 'Unterricht'}</h2>${upcoming.length && !free ? `<span class="muted small">Std. bis zur Prüfung</span>` : ''}</div>`;
    if (free) {
      let next = d, nl = [];
      for (let i = 0; i < 60 && !nl.length; i++) { next = addDaysISO(next, 1); nl = lessonsOn(next); }
      const when = !nl.length ? '' : diffDays(d, next) === 1 ? 'morgen' : `am ${fmtLong(next)}`;
      html += `<div class="free-card">${icon('sun')}<div><strong>${esc(free)}</strong><span>Kein Unterricht${when ? ` · weiter geht's ${when}` : ''}.</span></div>
        ${nl.length ? `<button type="button" class="btn small" data-action="dayGo" data-date="${next}">Anzeigen</button>` : ''}</div>`;
    } else if (!ls.length) {
      html += `<p class="empty-line">An diesem Tag hast du laut Stundenplan keinen Unterricht.</p>`;
    } else {
      if (shown.length) {
        html += '<div class="glist">';
        let lastTo = null;
        for (const l of shown) {
          if (lastTo != null && l.from > lastTo + 1) html += `<div class="lgap">${l.from - lastTo - 1 === 1 ? `${lastTo + 1}. Stunde frei` : `${lastTo + 1}.–${l.from - 1}. Stunde frei`}</div>`;
          html += l.fremd ? fremdCard(l) : lessonCard(l);
          lastTo = Math.max(lastTo ?? 0, l.to);
        }
        html += '</div>';
      } else html += `<p class="empty-line">${icon('check')} Unterricht für heute geschafft.</p>`;
      if (past.length) html += `<button type="button" class="link more-link" data-action="togglePast">${S.showPast ? 'Gehaltene Stunden ausblenden' : `${plural(past.length, 'gehaltene Stunde', 'gehaltene Stunden')} anzeigen`}</button>`;
    }
    html += '</section>';

    // 3. Erinnerungen: was in den nächsten 3 Tagen bevorsteht
    html += `<section class="section" id="h-bald"><div class="section-head"><h2>${picto('warn', 'sm')} Bald – die nächsten 3 Tage</h2><button type="button" class="link" data-action="goto" data-view="termine">Alle ${icon('right')}</button></div>
      ${reminders}${soon.length ? `<div class="ev-list">${soon.map(x => x.html).join('')}</div>` : `<p class="empty-line">In den nächsten drei Tagen steht nichts an.</p>`}</section>`;

    // 4. To-dos: heute fällig (inkl. überfällig) und schon für morgen
    const d1 = addDaysISO(d, 1);
    const tNow = tds.filter(x => todoDue(x) <= d), tTom = tds.filter(x => todoDue(x) === d1);
    html += `<section class="section" id="h-todos"><div class="section-head"><h2>${picto('todo', 'sm')} To-dos</h2><span class="head-links"><button type="button" class="link" data-action="newTodo" data-date="${d}">${icon('plus')} To-do</button><button type="button" class="link" data-action="goto" data-view="todos">Alle ${icon('right')}</button></span></div>
      ${!tds.length ? `<p class="empty-line">Für ${isToday ? 'heute und morgen' : 'diesen und den nächsten Tag'} ist nichts zu erledigen.</p>` : ''}
      ${tNow.length ? `<h3 class="sub-label">${isToday ? 'Heute erledigen' : 'An diesem Tag'}</h3>${todoList(tNow)}` : ''}
      ${tTom.length ? `<h3 class="sub-label">Schon für ${isToday ? 'morgen' : fmtLong(d1)} vorbereiten</h3>${todoList(tTom)}` : ''}</section>`;
    return html;
  }

  /* ---------- Fehlende mündliche Noten: je Kurs und Woche ---------- */
  function missingOverview() {
    const tc = termCfg(), t = todayISO(), mo = weekKey(t);
    let from = t <= tc.hj1End ? tc.start : addDaysISO(tc.hj1End, 1);
    const ps = S.data.settings.planStart;
    if (ps && ps > from) from = ps;
    const rows = [];
    for (let ws = weekKey(from); ws <= mo; ws = addDaysISO(ws, 7)) {
      for (const c of classesSorted().filter(x => !x.noOral && !weekSkipped(x, ws) && studentsOf(x.id).length)) {
        const ls = lessonsBetween(c.id, ws, addDaysISO(ws, 4)).filter(l => !l.cancelled && !l.away && l.date <= t);
        if (!ls.length) continue;
        const has = new Set(entriesOf(c.id, ws, addDaysISO(ws, 6)).map(e => e.studentId));
        const sts = studentsOf(c.id), miss = sts.filter(st => !has.has(st.id)).length;
        if (miss) rows.push({ ws, c, miss, total: sts.length });
      }
    }
    return rows.reverse();
  }
  function viewFehlend() {
    const rows = missingOverview();
    let html = pageHead('Fehlende mündliche Noten', 'aktuelles Halbjahr · Kurse mit Unterricht in der Woche');
    if (!rows.length) return html + `<p class="empty-line">${icon('check')} Für alle Wochen mit Unterricht sind mündliche Noten eingetragen.</p>`;
    const byW = groupBy(rows, r => r.ws);
    html += `<p class="muted small">Zeile antippen = Noten eintragen. Haken setzen = für diese Woche keine mündlichen Noten (unten bestätigen).</p>`;
    html += [...byW.entries()].map(([ws, rs]) => `<section class="section"><div class="section-head"><h2>KW ${isoWeek(parseISO(ws))}</h2><span class="muted small">${fmtISO(ws)}–${fmtISO(addDaysISO(ws, 4), true)}</span></div>
      <div class="mini-list">${rs.map(r => `<div class="fehl-row" ${ccStyle(r.c)}><label class="fehl-check" aria-label="Keine Noten für ${esc(clsLabel(r.c))}, KW ${isoWeek(parseISO(ws))}"><input type="checkbox" data-change="fehlPick" data-key="${r.c.id}|${ws}" ${(S.fehlPick || []).includes(r.c.id + '|' + ws) ? 'checked' : ''}></label>
        <button type="button" class="mini-row" data-action="openNotenWeek" data-cid="${r.c.id}" data-ws="${ws}" ${ccStyle(r.c)}><span class="dot"></span><span class="mini-text"><strong>${esc(clsLabel(r.c))}</strong> – ${r.miss} von ${r.total} fehlen</span>${icon('right')}</button></div>`).join('')}</div></section>`).join('');
    const n = (S.fehlPick || []).length;
    html += `<div class="fehl-bar ${n ? 'on' : ''}"><button type="button" class="btn primary" data-action="fehlSkip" ${n ? '' : 'disabled'}>${n ? `${plural(n, 'Kurswoche', 'Kurswochen')}: keine Noten eintragen …` : 'Haken setzen, um Wochen auszunehmen'}</button></div>`;
    return html + '<p class="muted small">Kurse ohne mündliche Noten und Wochen, in denen der Kurs nicht stattgefunden hat, zählen nicht mit.</p>';
  }

  /* ---------- Diese Woche ---------- */
  function planGrid(w0iso) {
    const w0 = parseISO(w0iso);
    const cs = classesSorted();
    const P = periods();
    const maxP = Math.min(P.length, Math.max(6, ...cs.flatMap(c => (c.slots || []).map(s => s.to))));
    const t = todayISO();
    const days = [0, 1, 2, 3, 4].map(i => toISO(addDays(w0, i)));
    let cells = `<div class="pg-corner"></div>`;
    days.forEach((d, i) => {
      // Termine des Tages direkt im Spaltenkopf (eigene Termine und Prüfungen; Ausfälle stehen an der Stunde)
      const tev = eventsOn(d).filter(e => e.type === 'termin' || e.type === 'pruefung');
      const cal = calItemsOn(d);
      cells += `<div class="pg-day ${d === t ? 'today' : ''}" style="grid-column:${i + 2}"><strong>${WD[i]}</strong><span>${parseISO(d).getDate()}.</span>${tev.map(e => `<button type="button" class="pg-ev ${e.type}" data-action="editEvent" data-eid="${e.id}" title="${esc(evTitle(e))}">${esc(evTitle(e))}</button>`).join('')}${cal.length ? `<button type="button" class="pg-ev cal" data-action="dayGo" data-date="${d}" title="${esc(cal.map(x => x.titel).join(', '))}">+${cal.length} Kalender</button>` : ''}</div>`;
    });
    for (let p = 1; p <= maxP; p++) {
      cells += `<div class="pg-period" style="grid-row:${p + 1}"><strong>${p}</strong><span>${esc(P[p - 1]?.start || '')}</span></div>`;
      for (let i = 0; i < 5; i++) cells += `<div class="pg-cell ${days[i] === t ? 'today' : ''}" style="grid-row:${p + 1};grid-column:${i + 2}"></div>`;
    }
    days.forEach((d, i) => {
      const free = freeReason(d);
      if (free) { cells += `<div class="pg-free" style="grid-column:${i + 2};grid-row:2 / ${maxP + 2}"><span>${esc(free)}</span></div>`; return; }
      for (const l of lessonsOn(d).filter(x => !x.away)) {
        const exam = eventsOn(d).some(e => e.type === 'pruefung' && e.classId === l.cls.id);
        cells += `<button type="button" class="pg-lesson ${l.cancelled ? 'cancelled' : ''} ${lessonRunning(l) && !l.cancelled ? 'running' : ''}"
          style="--cc:${esc(clsColor(l.cls))};grid-column:${i + 2};grid-row:${l.from + 1} / ${Math.min(l.to, maxP) + 2}"
          data-action="lessonSheet" data-cid="${l.cls.id}" data-date="${d}" data-from="${l.from}" title="${esc(clsLabel(l.cls))}${l.cancelled ? ' – fällt aus: ' + esc(l.cancelled) : ''}">
          <strong>${esc(l.cls.name)}</strong><span class="pg-subj">${esc(l.cls.subject || '')}</span>${l.room ? `<span class="pg-room${l.roomOld ? ' chg' : ''}"${l.roomOld ? ` title="Raumänderung laut WebUntis, sonst ${esc(l.roomOld)}"` : ''}>${esc(l.room)}</span>` : ''}
          ${l.untis ? `<span class="pg-flag untis" title="zusätzliche Stunde laut WebUntis">neu</span>` : exam ? `<span class="pg-flag">${icon('exam')}</span>` : l.swapIn ? `<span class="pg-flag swap" title="Tausch: statt ${esc(swapName(l.swapFrom, l.cls))}">${icon('swap')}</span>` : ''}${l.cancelled ? `<span class="pg-x">entfällt${l.cancelled !== 'Ausfall' ? ': ' + esc(l.cancelled) : ''}</span>` : ''}
        </button>`;
      }
      for (const x of untisFremd(d)) {
        if (x.from > maxP) continue;
        cells += `<button type="button" class="pg-lesson untis-fremd ${x.regel ? 'regel' : ''} ${lessonRunning(x) ? 'running' : ''}" style="grid-column:${i + 2};grid-row:${x.from + 1} / ${Math.min(x.to, maxP) + 2}" title="Vertretung laut WebUntis: ${esc(x.titel)}" data-action="maOpen" data-uid="${esc(x.id)}" data-date="${d}">
          <strong>${esc(x.regel || !x.klassen.length ? x.fach : klassenTxt(x.klassen))}</strong><span class="pg-subj">${esc(x.regel ? klassenTxt(x.klassen) : x.klassen.length ? x.fach + ' · Vertretung' : 'Vertretung')}</span>${x.ort ? `<span class="pg-room">${esc(x.ort)}</span>` : ''}${x.regel ? '' : `<span class="pg-flag untis">${x.ber ? 'Ber' : 'neu'}</span>`}</button>`;
      }
    });
    return `<div class="plan-wrap"><div class="plan-grid" style="grid-template-rows:auto repeat(${maxP}, minmax(46px, auto))">${cells}</div></div>`;
  }
 const fremdRow = x => `<button type="button" class="ag-row untis-fremd ${x.regel ? 'regel' : ''}" data-action="maOpen" data-uid="${esc(x.id)}" data-date="${x.date}"><span class="ag-time">${esc(x.start)}</span><span class="ag-bar"></span>
    <span class="ag-txt"><b>${esc(x.titel || 'Stunde')}</b> <small>${fremdSub(x)}</small></span>${x.regel ? '' : '<span class="ag-tag u">Vertretung</span>'}</button>`;
  function weekAgenda(w0iso) {
    const t = todayISO();
    return `<div class="agenda">${[0, 1, 2, 3, 4].map(i => {
      const d = addDaysISO(w0iso, i);
      const free = freeReason(d);
      const ls = lessonsOn(d).filter(l => !l.away), fr = untisFremd(d);
      const evs = eventsOn(d).filter(e => (e.type !== 'ausfall' || !e.classId) && e.type !== 'tausch');
      return `<div class="ag-day ${d === t ? 'today' : ''}" ${d === t ? 'id="ag-heute"' : ''}>
        <button type="button" class="ag-head" data-action="dayGo" data-date="${d}"><b>${WD_LONG[i]}</b><span>${fmtISO(d)}</span>${d === t ? '<span class="pill now" style="--cc:var(--accent)">heute</span>' : ''}</button>
        ${free ? `<div class="ag-free">${icon('sun')} ${esc(free)}</div>` : ''}
        ${evs.map(e => `<button type="button" class="ag-row ev" data-action="editEvent" data-eid="${e.id}">${picto(e.type, 'sm')}<span><b>${esc(evTitle(e))}</b> ${e.classId ? esc(clsLabel(S.data.classes[e.classId])) : ''}${e.note ? ` – ${esc(e.note)}` : ''}</span></button>`).join('')}
        ${ls.concat(fr).sort(byTime).map(l => l.fremd ? fremdRow(l) : `<button type="button" class="ag-row ${l.cancelled ? 'cancelled' : ''}" ${ccStyle(l.cls)} data-action="lessonSheet" data-cid="${l.cls.id}" data-date="${d}" data-from="${l.from}">
          <span class="ag-time">${esc(l.start)}</span><span class="ag-bar"></span>
          <span class="ag-txt"><b>${esc(l.cls.name)}</b> ${esc(l.cls.subject || '')} <small>${pLabel(l.from, l.to)}${l.room ? ' · ' + roomHtml(l) : ''}</small></span>
          ${l.untis ? `<span class="ag-tag u">zusätzlich</span>` : ''}${l.cancelled ? `<span class="ag-tag x">${icon('ban')}entfällt</span>` : eventsOn(d).some(e => e.type === 'pruefung' && e.classId === l.cls.id) ? `<span class="ag-tag e">${icon('exam')}Prüfung</span>` : l.swapIn ? `<span class="ag-tag s">${icon('swap')}statt ${esc(swapName(l.swapFrom, l.cls))}</span>` : ''}
        </button>`).join('')}
        ${!free && !ls.length && !fr.length && !evs.length ? '<div class="ag-free muted">kein Unterricht</div>' : ''}
      </div>`;
    }).join('')}</div>`;
  }
  function viewWoche() {
    const ws = S.planWeek;
    const w0 = parseISO(ws);
    const t = todayISO();
    const isThisWeek = ws === toISO(mondayOf(new Date()));
    const nav = `<div class="day-nav">
        <button type="button" class="btn small week-arrow" data-action="planPrev" aria-label="Vorherige Woche">${icon('left')} Woche</button>
        ${isThisWeek ? '' : '<button type="button" class="btn small" data-action="planToday">Heute</button>'}
        <button type="button" class="btn small week-arrow" data-action="planNext" aria-label="Nächste Woche">Nächste ${icon('right')}</button>
      </div>`;
    let html = pageHead(isThisWeek ? 'Diese Woche' : `KW ${isoWeek(w0)}`, `KW ${isoWeek(w0)} · ${fmtDate(w0)}–${fmtDate(addDays(w0, 4), true)}`, nav);
    const cs = classesSorted();
    if (!cs.length) return html + noCourses();
    const we = addDaysISO(ws, 6);
    const lsAll = cs.flatMap(c => lessonsBetween(c.id, ws, addDaysISO(ws, 4))).filter(l => !l.away);
    const wEvents = live(S.data.events).filter(e => e.date >= ws && e.date <= we).sort((a, b) => a.date.localeCompare(b.date));
    const ausH = sum(lsAll.filter(l => l.cancelled).map(l => l.hours)), nEx = wEvents.filter(e => e.type === 'pruefung').length;
    const nTodo = openTodos().filter(x => { const due = todoDue(x); return due && due <= addDaysISO(ws, 6) && (due >= ws || isThisWeek); }).length;
    html += glance([
      { value: String(sum(lsAll.filter(l => !l.cancelled).map(l => l.hours))), label: 'Stunden', tone: 'less', action: 'scrollTo', data: 'data-target="w-plan"' },
      { value: String(nEx), label: nEx === 1 ? 'Prüfung' : 'Prüfungen', tone: nEx ? 'exam' : 'exam zero', action: 'scrollTo', data: 'data-target="w-pruef"' },
      { value: String(nTodo), label: 'To-dos', tone: nTodo ? 'tdo' : 'tdo zero', action: 'scrollTo', data: 'data-target="w-todos"' },
      { value: String(ausH), label: 'fallen aus', tone: ausH ? 'aus' : 'aus zero', action: 'scrollTo', data: 'data-target="w-termine"' }
    ], true);
    html += `<div class="seg week-seg" id="w-plan"><button type="button" data-action="weekMode" data-m="grid" class="${S.weekMode !== 'list' ? 'on' : ''}">${icon('week')}<span>Stundenplan</span></button><button type="button" data-action="weekMode" data-m="list" class="${S.weekMode === 'list' ? 'on' : ''}">${icon('list')}<span>Tagesliste</span></button></div>`;
    html += S.weekMode === 'list' ? weekAgenda(ws) : planGrid(ws);
    { const pl = S.device.planLast; if (pl) html += `<div class="plan-check"><button type="button" class="link ${kmPlanDone(pl) ? '' : 'offen'}" data-action="planZuordnen" title="Neuer Stundenplan ab ${fmtISO(pl.ab)}: Kurse zuordnen">${icon('week')} ${kmPlanDone(pl) ? 'Stundenplan prüfen' : 'Stundenplan zuordnen'}</button></div>`; }
    // Countdown bis zur nächsten Prüfung je Kurs
    const rows = cs.map(c => ({ c, e: nextExamOf(c.id, addDaysISO(t, -1)) })).filter(x => x.e);
    html += `<section class="section" id="w-pruef"><div class="section-head"><h2>${picto('pruefung', 'sm')} Stunden bis zur Prüfung</h2></div>
      ${rows.length ? `<div class="count-list">${rows.map(({ c, e }) => { const inf = examInfo(e); return `<button type="button" class="count-row" ${ccStyle(c)} data-action="editEvent" data-eid="${e.id}">
        <span class="cr-name"><b>${esc(c.name)}</b> ${esc(c.subject || '')}</span>
        <span class="cr-what">${esc(e.kind || 'Prüfung')} · ${fmtShort(e.date)}</span>
        <span class="cr-num"><b>${inf.lessons ?? 0}</b><small>Std.</small></span>
        <span class="cr-days">${relDays(inf.days)}</span></button>`; }).join('')}</div>
        <p class="foot-note">Ab jetzt bis vor den Prüfungstag, ohne Ausfälle, Ferien und Feiertage.</p>` : '<p class="empty-line">Keine Prüfungen eingetragen.</p>'}</section>`;
    const wTodos = openTodos().filter(x => { const due = todoDue(x); return due && due <= addDaysISO(ws, 6) && (due >= ws || isThisWeek); }).sort(todoSort);
    html += `<section class="section" id="w-todos"><div class="section-head"><h2>${picto('todo', 'sm')} To-dos</h2><span class="head-links"><button type="button" class="link" data-action="newTodo" data-date="${ws <= t && t <= we ? t : ws}">${icon('plus')} To-do</button><button type="button" class="link" data-action="goto" data-view="todos">Alle ${icon('right')}</button></span></div>
      ${todoList(wTodos, {}, 'Diese Woche ist nichts zu erledigen.')}</section>`;
    html += `<section class="section" id="w-termine"><div class="section-head"><h2>${picto('termin', 'sm')} Termine &amp; Ausfälle</h2><button type="button" class="link" data-action="newEvent" data-date="${ws <= t && t <= we ? t : ws}">${icon('plus')} Neu</button></div>
      ${wEvents.length ? `<div class="ev-list">${wEvents.map(e => eventRow(e, { showCountdown: true })).join('')}</div>` : '<p class="empty-line">In dieser Woche ist nichts eingetragen.</p>'}</section>`;
    const withKids = cs.filter(c => studentsOf(c.id).length);
    if (withKids.length) {
      html += `<section class="section"><div class="section-head"><h2>${picto('noten', 'sm')} Mündliche Noten</h2></div><div class="glist">
        ${withKids.map(c => {
          const st = studentsOf(c.id);
          const has = new Set(entriesOf(c.id, ws, we).map(e => e.studentId));
          const done = st.filter(s => has.has(s.id)).length;
          return `<button type="button" class="prow ${done === st.length ? 'full' : ''}" ${ccStyle(c)} data-action="openNoten" data-cid="${c.id}" data-date="${ws <= t && t <= we ? t : addDaysISO(ws, 4)}">
            <span class="pr-name"><b>${esc(c.name)}</b> ${esc(c.subject || '')}</span>
            <span class="pr-bar"><i style="width:${Math.round(done / st.length * 100)}%"></i></span>
            <span class="pr-num">${done === st.length ? icon('check') : ''}${done}/${st.length}</span></button>`;
        }).join('')}</div></section>`;
    }
    return html;
  }

  /* ---------- Termine & Ausfälle ---------- */
  const TFILTERS = [['alle', 'Alle', 'termin'], ['pruefung', 'Prüfungen', 'pruefung'], ['ausfall', 'Ausfälle', 'ausfall'], ['tausch', 'Tausch', 'tausch'], ['termin', 'Termine', 'termin'], ['frei', 'Ferien & Feiertage', 'ferien'], ['kal-schule', 'Schulkalender', 'termin'], ['kal-privat', 'Privat', 'termin'], ['kal-gemeinsam', 'Gemeinsam', 'termin'], ['wv', 'Wiedervorlage', 'termin']];
  function viewTermine() {
    const t = todayISO(), tc = termCfg();
    const f = S.tFilter || 'alle';
    let html = pageHead('Termine', 'Prüfungen, Ausfälle, Termine, Ferien', `<button type="button" class="btn primary small" data-action="newEvent">${icon('plus')} Neu</button>`);
    const hasSwap = live(S.data.events).some(e => e.type === 'tausch') || classesSorted().length > 1;
    html += `<div class="chipbar">${TFILTERS.filter(x => (x[0] !== 'tausch' || hasSwap) && (x[0] !== 'kal-gemeinsam' || live(S.data.calendars).some(c => c.art === 'gemeinsam'))).map(([k, l, p]) => `<button type="button" class="fchip ${f === k ? 'on' : ''}" data-action="tFilter" data-f="${k}">${k === 'alle' ? '' : picto(p, 'xs')}${l}</button>`).join('')}
      <label class="fchip toggle"><input type="checkbox" data-change="tPast" ${S.tPast ? 'checked' : ''}> vergangene</label></div>`;
    const from = S.tPast ? tc.start : t;
    let items = [];
    if (f === 'kal-schule' || f === 'kal-privat' || f === 'kal-gemeinsam') {
      const art = f === 'kal-schule' ? 'schule' : 'privat', gem = f === 'kal-gemeinsam';
      for (let d = from; d <= addDaysISO(t, 120); d = addDaysISO(d, 1)) for (const x of calItemsOn(d, { alle: !!S.tPast })) if (x.art === art && (art === 'schule' || !!x.gemeinsam === gem) && x.start.slice(0, 10) === d) items.push({ date: d, html: calRow(x, d) });
      if (!live(S.data.calendars).length) html += '<p class="muted small pad">Noch keine Kalender – sie kommen automatisch vom PC (Klausurmanager).</p>';
    } else if (f === 'wv') {
      items = wvAll().filter(w => S.tPast || !w.erledigt).sort((a, b) => (a.am || '').localeCompare(b.am || '')).map(w => ({ date: w.am, html: wvRow(w) }));
      if (!items.length) html += `<p class="muted small pad">Nichts auf Wiedervorlage. Anlegen über Eintragen → Wiedervorlage, im Termin oder bei einem Kalendertermin.</p>`;
    } else if (f !== 'frei') items = live(S.data.events).filter(e => (f === 'alle' || e.type === f) && e.date >= from).map(e => ({ date: e.date, html: eventRow(e, { showCountdown: true }) }));
    if (f === 'alle' || f === 'frei') {
      for (const h of live(S.data.holidays)) if (h.to >= from) items.push({ date: h.from, html: `<div class="ev-row static">${picto('ferien')}<span class="ev-date"><b>${WD[wdOf(h.from)]}</b>${fmtISO(h.from)}</span><span class="ev-main"><strong>${esc(h.name)}</strong><small>${fmtISO(h.from, true)}${h.to !== h.from ? ' – ' + fmtISO(h.to, true) : ''} · ${plural(diffDays(h.from, h.to) + 1, 'Tag', 'Tage')}</small></span></div>` });
      for (const y of [tc.sy, tc.sy + 1]) for (const [iso, name] of feiertage(y)) if (iso >= from && iso <= tc.end && iso >= tc.start) items.push({ date: iso, html: `<div class="ev-row static">${picto('feiertag')}<span class="ev-date"><b>${WD[wdOf(iso)]}</b>${fmtISO(iso)}</span><span class="ev-main"><strong>${esc(name)}</strong><small>gesetzlicher Feiertag NRW${wdOf(iso) >= 5 ? ' (Wochenende)' : ''}</small></span></div>` });
    }
    items.sort((a, b) => a.date.localeCompare(b.date));
    if (!items.length) html += f === 'wv' ? '' : emptyState('Nichts eingetragen', 'Importiere die Ganzjahresplanung oder trage Termine von Hand ein.', '', 'cal');
    else {
      const byMonth = groupBy(items, x => x.date.slice(0, 7));
      html += [...byMonth.entries()].map(([m, xs]) => { const d = parseISO(m + '-01'); return `<section class="month"><h3 class="month-h">${MONTHS[d.getMonth()]} ${d.getFullYear()}</h3><div class="ev-list">${xs.map(x => x.html).join('')}</div></section>`; }).join('');
    }
    html += `<section class="panel import-panel"><h2>${icon('sheet')} Aus der Ganzjahresplanung aktualisieren</h2>
      <p class="muted small">Excel-Datei erneut wählen: neue oder geänderte Prüfungen, Ausfälle und Ferien werden übernommen, bereits vorhandene aktualisiert statt doppelt angelegt.</p>
      <label class="btn file-btn">${icon('upload')} Excel-Datei wählen<input type="file" accept=".xlsx" data-change="importXlsx"></label></section>`;
    return html;
  }

  /* ---------- Ganzjahresplanung ---------- */
  function rangeStats(cid, from, to) {
    const ls = lessonsBetween(cid, from, to).filter(l => !l.away);
    const soll = sum(ls.map(l => l.hours)), aus = sum(ls.filter(l => l.cancelled).map(l => l.hours));
    const geh = sum(ls.filter(l => !l.cancelled && lessonStarted(l)).map(l => l.hours));
    return { ls, soll, aus, geh, rest: soll - aus - geh, termine: ls.length };
  }
  function jahrRange() {
    const tc = termCfg(), t = todayISO();
    const k = S.jRange || 'block';
    if (k === 'hj') return t <= tc.hj1End ? [tc.start, tc.hj1End, '1. Halbjahr'] : [addDaysISO(tc.hj1End, 1), tc.end, '2. Halbjahr'];
    if (k === 'sj') return [S.data.settings.planStart && S.data.settings.planStart > tc.start ? S.data.settings.planStart : tc.start, tc.end, `Schuljahr ${tc.sy}/${String(tc.sy + 1).slice(2)}`];
    const b = currentBlock();
    return [b.from, b.to, b.next ? `bis ${b.next.name}` : 'aktueller Abschnitt'];
  }
  function yearCalendar() {
    const tc = termCfg(), t = todayISO();
    const evs = groupBy(live(S.data.events), e => e.date);
    const nav = monthNav('jMonth', schoolMonths());
    const months = [nav.m];
    return nav.html + `<div class="ycal one">${months.map(m => {
      const first = new Date(m.getFullYear(), m.getMonth(), 1);
      const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
      const lead = (first.getDay() + 6) % 7;
      let cells = WD.map(w => `<i class="yc-wd">${w[0]}</i>`).join('') + '<i></i>'.repeat(lead);
      for (let i = 1; i <= days; i++) {
        const iso = toISO(new Date(m.getFullYear(), m.getMonth(), i));
        const fei = feiertage(m.getFullYear()).get(iso), hol = holidayOn(iso), we = wdOf(iso) >= 5;
        const es = evs.get(iso) || [];
        const ex = es.filter(e => e.type === 'pruefung'), au = es.some(e => e.type === 'ausfall'), te = es.some(e => e.type === 'termin' || e.type === 'tausch');
        const cls = [we ? 'we' : '', hol ? 'fer' : '', fei ? 'fei' : '', iso === t ? 'today' : '', ex.length ? 'has-ex' : '', iso < t ? 'past' : ''].join(' ');
        const tip = [fei, hol?.name, ...es.map(e => `${evTitle(e)}${e.classId ? ' ' + clsLabel(S.data.classes[e.classId]) : ''}`)].filter(Boolean).join(' · ');
        cells += `<button type="button" class="yc-d ${cls}" data-action="dayInfo" data-date="${iso}" title="${esc(fmtISO(iso, true) + (tip ? ' – ' + tip : ''))}">${i}${ex.length ? `<em style="--cc:${esc(clsColor(S.data.classes[ex[0].classId]))}"></em>` : ''}${au ? '<u></u>' : ''}${te ? '<s></s>' : ''}</button>`;
      }
      return `<div class="yc-month"><h4>${MONTHS[m.getMonth()]} <small>${m.getFullYear()}</small></h4><div class="yc-grid">${cells}</div></div>`;
    }).join('')}</div>
    <div class="yc-legend"><span><i class="lg-fer"></i>Ferien</span><span><i class="lg-fei"></i>Feiertag</span><span><i class="lg-ex"></i>Prüfung</span><span><i class="lg-au"></i>Ausfall</span><span><i class="lg-te"></i>Termin</span><span><i class="lg-today"></i>heute</span></div>`;
  }
  // Klassenarbeiten/Klausuren pro Halbjahr: 5/6 je 3, 7: 3 + 2, 8–10 je 2, Oberstufe je 2 (je Kurs überschreibbar)
  function examsRequired(c, hj) {
    if (c.examsPerHj) return c.examsPerHj;
    if (isSII(c)) return 2;
    const m = String(c.name || '').match(/\d+/);
    const g = m ? +m[0] : 0;
    if (g === 5 || g === 6) return 3;
    if (g === 7) return hj === 'HJ1' ? 3 : 2;
    return 2;
  }
  function examsLeft(c) { // bis zum Halbjahresende: geschrieben / geplant / noch offen
    const tc = termCfg(), t = todayISO();
    const hj = t <= tc.hj1End ? 'HJ1' : 'HJ2';
    const from = hj === 'HJ1' ? tc.start : addDaysISO(tc.hj1End, 1), to = hj === 'HJ1' ? tc.hj1End : tc.end;
    const done = assessmentsOf(c.id, 'schriftlich', from, to);
    const evs = live(S.data.events).filter(e => e.type === 'pruefung' && e.classId === c.id && e.date >= from && e.date <= to && !/vokabel/i.test(e.kind || ''));
    const written = done.length + evs.filter(e => e.date <= t && !done.some(a => Math.abs(diffDays(a.date, e.date)) <= 7)).length;
    const planned = evs.filter(e => e.date > t).length;
    const need = examsRequired(c, hj);
    return { need, written, planned, open: Math.max(0, need - written), unplanned: Math.max(0, need - written - planned), hj };
  }
  function monthNav(key, months) { // ‹ Monat › – blättert durch die Monate des Schuljahres
    const cur = Math.min(months.length - 1, Math.max(0, S[key] ?? months.findIndex(m => toISO(m).slice(0, 7) === todayISO().slice(0, 7))));
    S[key] = cur < 0 ? 0 : cur;
    const m = months[S[key]];
    return { m, html: `<div class="month-nav"><button type="button" class="icon-btn" data-action="monthStep" data-k="${key}" data-d="-1" ${S[key] === 0 ? 'disabled' : ''} aria-label="Vorheriger Monat">${icon('left')}</button>
      <strong>${MONTHS[m.getMonth()]} ${m.getFullYear()}</strong>
      <button type="button" class="icon-btn" data-action="monthStep" data-k="${key}" data-d="1" ${S[key] === months.length - 1 ? 'disabled' : ''} aria-label="Nächster Monat">${icon('right')}</button></div>` };
  }
  function schoolMonths() {
    const tc = termCfg(), out = [];
    for (let d = parseISO(tc.start); toISO(d) <= tc.end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) out.push(new Date(d));
    return out;
  }
  function viewJahr() {
    const tc = termCfg();
    let html = pageHead('Ganzjahresplanung', `Schuljahr ${tc.sy}/${String(tc.sy + 1).slice(2)}`,
      `<label class="btn small file-btn">${icon('upload')} Excel<input type="file" accept=".xlsx" data-change="importXlsx"></label>`);
    const cs = classesSorted();
    if (!cs.length) return html + noCourses();
    const [from, to, label] = jahrRange();
    const k = S.jRange || 'block';
    html += `<div class="chipbar">${[['block', 'Bis zu den nächsten Ferien'], ['hj', 'Halbjahr'], ['sj', 'Schuljahr']].map(([kk, l]) => `<button type="button" class="fchip ${k === kk ? 'on' : ''}" data-action="jRange" data-r="${kk}">${l}</button>`).join('')}</div>`;
    const rows = cs.map(c => ({ c, s: rangeStats(c.id, from, to) }));
    const tot = { soll: sum(rows.map(r => r.s.soll)), aus: sum(rows.map(r => r.s.aus)), geh: sum(rows.map(r => r.s.geh)), rest: sum(rows.map(r => r.s.rest)), termine: sum(rows.map(r => r.s.termine)), wh: sum(cs.map(weeklyHours)) };
    const bar = s => { const p = x => s.soll ? (x / s.soll * 100).toFixed(1) : 0; return `<div class="stack-bar thin"><i class="ok" style="width:${p(s.geh)}%"></i><i class="warn" style="width:${p(s.aus)}%"></i><i class="rest" style="width:${p(s.rest)}%"></i></div>`; };
    html += `<section class="section"><div class="section-head"><h2>${picto('lesson', 'sm')} Stundenbilanz · ${esc(label)}</h2><span class="muted small">${fmtISO(from)}–${fmtISO(to, true)}</span></div>
      <div class="table-wrap"><table class="ov jt"><thead><tr><th>Kurs</th><th class="num">verbleibend</th><th class="num" title="Klassenarbeiten/Klausuren bis zum Halbjahresende">Arbeiten offen</th><th class="num">gehalten</th><th class="num">ausgefallen</th><th class="num">laut Plan</th><th class="num">Std./Wo.</th></tr></thead>
      <tbody>${rows.map(({ c, s }) => { const ex = examsLeft(c); return `<tr data-action="jCourse" data-cid="${c.id}" tabindex="0" ${ccStyle(c)}><td><span class="cls-chip" ${ccStyle(c)}><i></i>${esc(c.name)} ${esc(c.subject || '')}</span>${bar(s)}</td><td class="num"><b>${s.rest}</b></td><td class="num" title="${ex.written} von ${ex.need} geschrieben, ${ex.planned} geplant">${ex.open ? `<b>${ex.open}</b>${ex.unplanned ? ` <small class="warn-t">(${ex.unplanned} ohne Termin)</small>` : ''}` : '<span class="ok-t">✓</span>'}</td><td class="num ok-t">${s.geh}</td><td class="num warn-t">${s.aus || ''}</td><td class="num">${s.soll}</td><td class="num">${weeklyHours(c)}</td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td>Gesamt</td><td class="num">${tot.rest}</td><td class="num">${sum(cs.map(c => examsLeft(c).open))}</td><td class="num">${tot.geh}</td><td class="num">${tot.aus}</td><td class="num">${tot.soll}</td><td class="num">${tot.wh}</td></tr></tfoot></table></div>
      <p class="muted small">„Arbeiten offen“: noch zu schreiben bis Ende des ${termCfg().hj1End >= todayISO() ? '1.' : '2.'} Halbjahres (5/6: 3, Kl. 7: 3 bzw. 2, 8–10 und Oberstufe: 2 pro Halbjahr; je Kurs änderbar).</p>
      <div class="yc-legend"><span><i class="lg-ok"></i>gehalten</span><span><i class="lg-au2"></i>ausgefallen</span><span><i class="lg-rest"></i>verbleibend</span></div></section>`;
    html += `<section class="section"><div class="section-head"><h2>${picto('termin', 'sm')} Kalender</h2><span class="muted small">Tag antippen für Details</span></div>${yearCalendar()}</section>`;
    return html;
  }
  async function dayInfo(iso) {
    const ls = lessonsOn(iso), evs = eventsOn(iso), free = freeReason(iso);
    const r = await openModal({
      title: fmtLong(iso) + ' ' + parseISO(iso).getFullYear(),
      body: `${free ? `<div class="ag-free">${icon('sun')} ${esc(free)}</div>` : ''}
        ${evs.length ? `<div class="ev-list">${evs.map(e => `<div class="ev-row static">${picto(e.type)}<span class="ev-main"><strong>${esc(evTitle(e))}</strong>${clsChip(e.classId ? S.data.classes[e.classId] : null)}${e.note ? `<small>${esc(e.note)}</small>` : ''}</span></div>`).join('')}</div>` : ''}
        ${ls.length ? `<div class="agenda"><div class="ag-day">${ls.filter(l => !l.away).map(l => `<div class="ag-row ${l.cancelled ? 'cancelled' : ''}" ${ccStyle(l.cls)}><span class="ag-time">${esc(l.start)}</span><span class="ag-bar"></span><span class="ag-txt"><b>${esc(l.cls.name)}</b> ${esc(l.cls.subject || '')} <small>${pLabel(l.from, l.to)}</small></span>${l.cancelled ? `<span class="ag-tag x">${icon('ban')}entfällt</span>` : ''}</div>`).join('')}</div></div>` : (!free ? '<p class="muted">Kein Unterricht.</p>' : '')}`,
      actions: [{ label: 'Termin eintragen', value: 'new' }, { label: 'Tag öffnen', cls: 'primary', value: 'go' }]
    });
    if (r === 'new') editEvent(null, { date: iso, type: 'termin' });
    if (r === 'go') { S.view = 'heute'; S.heuteDate = iso; render(); window.scrollTo(0, 0); }
  }

  /* ---------- Noten ---------- */
  function viewNoten() {
    const tabs = [['erfassen', 'Mündlich'], ['leistungen', 'Arbeiten/Klausuren'], ['uebersicht', 'Übersicht'], ['zeugnis', 'Zeugnis']];
    const seg = `<div class="seg full noten-seg">${tabs.map(([k, l]) => `<button type="button" data-action="notenTab" data-tab="${k}" class="${S.notenTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const body = S.notenTab === 'uebersicht' ? viewUebersicht() : S.notenTab === 'leistungen' ? viewLeistungen() : S.notenTab === 'zeugnis' ? viewZeugnis() : viewErfassen();
    return pageHead('Noten') + seg + body;
  }
  function weekRange() { return [S.weekStart, addDaysISO(S.weekStart, 6)]; }
  // Mündliche Noten: Standard eine Note pro Kind und Woche; je Kurs auf Einzelstunden umschaltbar
  const weeklyDefault = c => !!c && c.gradeMode !== 'stunde';
  // je Kurs und Woche umschaltbar (c.modeWeeks[Montag] = 'woche' | 'stunde'), sonst die Kurs-Einstellung
  const weeklyMode = (c, ws = S.weekStart) => { const o = c?.modeWeeks?.[ws]; return o ? o === 'woche' : weeklyDefault(c); };
  function weekGradeDay(cid) { // Datum der Wochennote: letzter Unterrichtstag der Woche, sonst Freitag
    const ds = lessonsBetween(cid, S.weekStart, addDaysISO(S.weekStart, 4)).filter(l => !l.cancelled && !l.away).map(l => l.date).sort();
    return ds.length ? ds[ds.length - 1] : addDaysISO(S.weekStart, 4);
  }
  function currentDay(sid, cid) {
    const c = S.data.classes[cid || (sid && S.data.students[sid]?.classId) || S.classId];
    if (weeklyMode(c)) {
      if (sid) { const ex = entriesOf(c.id, ...weekRange()).filter(e => e.studentId === sid).sort(byDate).pop(); if (ex) return ex.date; }
      return weekGradeDay(c.id);
    }
    const days = [0, 1, 2, 3, 4].map(i => addDaysISO(S.weekStart, i));
    if (S.day && days.includes(S.day)) return S.day;
    const today = todayISO();
    if (days.includes(today)) return today;
    if (today < days[0]) return days[0];
    return days[4];
  }
  function viewErfassen() {
    const cls = ensureClass();
    if (!cls) return emptyState('Noch kein Kurs angelegt', 'Lege zuerst einen Kurs mit den Namen der Kinder an.', `<button type="button" class="btn primary" data-action="newClass">${icon('plus')} Kurs anlegen</button>`);
    const students = entryStudents(cls.id);
    const [from, to] = weekRange();
    const ws = parseISO(S.weekStart);
    const wEnts = entriesOf(cls.id, from, to).sort(byDate);
    const byS = groupBy(wEnts, 'studentId');
    const done = students.filter(s => byS.has(s.id)).length;
    const day = currentDay();
    const isThisWeek = S.weekStart === toISO(mondayOf(new Date()));
    const lessonDays = new Set(lessonsBetween(cls.id, from, to).filter(l => !l.cancelled).map(l => l.date));
    const head = `<div class="toolbar">
        ${classSelect()}
        <div class="seg">
          <button type="button" data-action="setMode" data-mode="liste" class="${S.mode !== 'karte' ? 'on' : ''}">${icon('list')}<span>Liste</span></button>
          <button type="button" data-action="setMode" data-mode="karte" class="${S.mode === 'karte' ? 'on' : ''}">${icon('cards')}<span>Karten</span></button>
          <button type="button" data-action="setMode" data-mode="raster" class="${S.mode === 'raster' ? 'on' : ''}">${icon('grid')}<span>Raster</span></button>
        </div>
      </div>
      <div class="weeknav">
        <button type="button" class="icon-btn" data-action="weekPrev" aria-label="Vorherige Woche">${icon('left')}</button>
        <div class="weeklabel"><strong>KW ${isoWeek(ws)}</strong><span>${fmtDate(ws)}–${fmtDate(addDays(ws, 6), true)}${isThisWeek ? ' · diese Woche' : ''}</span></div>
        ${isThisWeek ? '' : '<button type="button" class="btn small" data-action="weekToday">Heute</button>'}
        <button type="button" class="icon-btn" data-action="weekNext" aria-label="Nächste Woche">${icon('right')}</button>
      </div>
      <div class="mode-row"><div class="seg" role="group" aria-label="Mündliche Noten in KW ${isoWeek(ws)}">${[['woche', 'Wochennote'], ['stunde', 'Einzelstunden']].map(([k, l]) => `<button type="button" data-action="gradeModeWeek" data-m="${k}" class="${(k === 'woche') === weeklyMode(cls) ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${cls.modeWeeks?.[S.weekStart] && weeklyMode(cls) !== weeklyDefault(cls) ? `<small class="muted">nur KW ${isoWeek(ws)} · <button type="button" class="link" data-action="gradeModeDefault">als Standard für ${esc(cls.name)}</button></small>` : ''}</div>
      ${weeklyMode(cls) ? `<p class="muted small week-mode-info">Eine Note pro Kind für KW ${isoWeek(ws)} – erneutes Antippen ersetzt sie.</p>` : `<div class="days" role="group" aria-label="Datum für neue Einträge">
        ${[0, 1, 2, 3, 4].map(i => { const d = addDays(ws, i); const iso = toISO(d); return `<button type="button" data-action="setDay" data-day="${iso}" class="${iso === day ? 'on' : ''} ${lessonDays.has(iso) ? 'has-lesson' : ''}" ${ccStyle(cls)} title="${lessonDays.has(iso) ? 'Unterricht an diesem Tag' : ''}">${WD[i]} <small>${d.getDate()}.</small></button>`; }).join('')}
      </div>`}
      <div class="progress-line">
        <div class="bar" ${ccStyle(cls)}><div style="width:${students.length ? Math.round(done / students.length * 100) : 0}%"></div></div>
        <span>${done}/${students.length} mit Eintrag</span>
        <button type="button" class="chip-toggle ${S.onlyMissing ? 'on' : ''}" data-action="toggleMissing">nur ohne Eintrag</button>
        <button type="button" class="chip-toggle" data-action="notHeld">${weeklyMode(cls) ? 'Woche' : 'Tag'} hat nicht stattgefunden</button>
      </div>
      ${kidBar(students, S.mode === 'karte', S.mode === 'karte' ? `<button type="button" class="chip-toggle ${S.autoNext !== false ? 'on' : ''}" data-action="toggleAutoNext" title="Nach dem Eintragen automatisch zum nächsten Kind">automatisch weiter</button>` : '')}`;
    if (students.length && !weekHasLessons(cls.id, from)) {
      const prev = lessonWeek(cls.id, from, -1);
      return head.replace(/<div class="progress-line">[\s\S]*?<\/div>\s*$/, '') + `<div class="free-card">${icon('sun')}<div><strong>${esc(freeReason(addDaysISO(from, 2)) || 'Kein Unterricht in dieser Woche')}</strong><span>In dieser Woche sind keine mündlichen Noten nötig.</span></div>
        <button type="button" class="btn small" data-action="weekGo" data-ws="${prev}">Zur KW ${isoWeek(parseISO(prev))}</button></div>`;
    }
    if (!students.length) return head + emptyState('Keine Kinder in diesem Kurs', '', `<button type="button" class="btn primary" data-action="openCourse" data-cid="${cls.id}" data-tab="schueler">Kinder hinzufügen</button>`, 'users');
    return head + (S.mode === 'karte' ? cardView(students, byS) : S.mode === 'raster' ? rasterView(students, byS, cls) : listView(students, byS));
  }
  function courseStrip(cls) { // alle Kurse dieser Woche: was ist noch offen, was ist fertig
    const st = weekCourseStatus(S.weekStart);
    if (st.length < 2 && (!st.length || st[0].c.id === cls.id)) return '';
    const open = sum(st.map(x => x.miss));
    return `<div class="cstrip" role="group" aria-label="Kurse in KW ${isoWeek(parseISO(S.weekStart))}">
      <span class="cstrip-sum ${open ? 'open' : 'ok'}">${open ? `${icon('bell')} ${plural(open, 'Note fehlt', 'Noten fehlen')}` : `${icon('check')} alle fertig`}</span>
      ${st.map(x => `<button type="button" class="cpill ${x.miss ? 'open' : 'ok'} ${x.c.id === cls.id ? 'cur' : ''}" ${ccStyle(x.c)} data-action="openNotenWeek" data-cid="${x.c.id}" data-ws="${S.weekStart}" title="${esc(clsLabel(x.c))}: ${x.miss ? `${x.miss} von ${x.total} fehlen` : 'alle eingetragen'}"><i></i>${esc(x.c.name)}<b>${x.miss ? x.miss : icon('check')}</b></button>`).join('')}
    </div>`;
  }
  function chip(e) {
    const d = parseISO(e.date);
    const wd = WD[(d.getDay() + 6) % 7];
    const label = e.kind === 'note' ? e.grade : e.kind === 'fehlte' ? 'f' : '–';
    const cls = e.kind === 'note' ? 'g' + e.grade : e.kind;
    const title = `${labelEntry(e)} · ${wd} ${fmtDate(d)}${e.note ? ' · ' + e.note : ''}`;
    return `<button type="button" class="chip ${cls}${e.note ? ' has-note' : ''}" data-action="editEntry" data-eid="${e.id}" title="${esc(title)}" aria-label="${esc(title)} – bearbeiten">${label}<small>${wd}</small></button>`;
  }
  function kidHits(students) { // Treffer der Kindersuche in der Kartenansicht
    const q = (S.kidQ || '').trim();
    if (!q) return '';
    const hits = students.filter(s => kidMatch(s, q)).slice(0, 8);
    return hits.length ? hits.map(s => `<button type="button" class="ksq-hit" data-action="kidPick" data-sid="${s.id}">${esc(s.name)}</button>`).join('')
      : '<span class="ksq-none">kein Kind gefunden</span>';
  }
  function listView(students, byS) {
    let list = S.onlyMissing ? students.filter(s => !byS.has(s.id)) : students;
    if ((S.kidQ || '').trim()) { list = students.filter(s => kidMatch(s, S.kidQ)); if (!list.length) return '<div class="done-msg">Kein Kind gefunden.</div>'; }
    if (!list.length) return `<div class="done-msg">${icon('check')} Alle Kinder haben diese Woche einen Eintrag.</div>`;
    return `<div class="list">${list.map(s => {
      const es = byS.get(s.id) || [];
      const g = es.filter(e => e.kind === 'note');
      const avg = g.length > 1 ? mean(g.map(e => e.grade)) : null;
      const cur = es.find(e => e.date === currentDay(s.id));
      return `<div class="row ${cur ? 'has-today' : ''} ${es.length ? 'is-done' : 'is-open'}" id="st-${s.id}" data-kid="${s.id}">
        <div class="row-head">
          <span class="rstat" aria-hidden="true">${es.length ? icon('check') : ''}</span>
          <span class="name">${esc(s.name)}${es.length ? '' : ' <em class="open-tag">fehlt</em>'}</span>
          <span class="chips">${es.map(chip).join('')}</span>
          ${avg != null ? `<span class="wavg">Ø ${avgText(avg, 1)}</span>` : ''}
        </div>
        <div class="gbtns">${GRADES.map(n => `<button type="button" class="gbtn g${n} ${cur && cur.kind === 'note' && cur.grade === n ? 'cur' : ''}" data-action="addGrade" data-sid="${s.id}" data-g="${n}" aria-label="Note ${n} für ${esc(s.name)}">${n}</button>`).join('')}<button type="button" class="gbtn absent ${cur && cur.kind === 'fehlte' ? 'cur' : ''}" data-action="addAbsent" data-sid="${s.id}" title="fehlte (nicht anwesend)" aria-label="${esc(s.name)} fehlte">F</button><button type="button" class="gbtn more" data-action="more" data-sid="${s.id}" aria-label="Weitere Optionen für ${esc(s.name)}">…</button></div>
      </div>`;
    }).join('')}</div>`;
  }
  // Design B: Raster Kinder × Unterrichtstage der Woche, unten ein fester Ziffernblock (1–6 als Block, F und N abgesetzt)
  function rasterCols(cls) {
    if (weeklyMode(cls)) return [null];
    const [from, to] = weekRange();
    const cols = [...new Set(lessonsBetween(cls.id, from, to).filter(l => !l.cancelled && !l.away).map(l => l.date))].sort();
    return cols.length ? cols : [currentDay(null, cls.id)];
  }
  function rasterSel(cls, list) {
    const cols = rasterCols(cls), weekly = cols[0] === null;
    const ok = x => x && list.some(s => s.id === x.sid) && (weekly ? x.date === null : cols.includes(x.date));
    if (ok(S.rSel)) return S.rSel;
    const cd = currentDay(null, cls.id), d0 = weekly ? null : cols.includes(cd) ? cd : cols[0];
    const s0 = list.find(s => !entryOn(cls.id, s.id, d0 || currentDay(s.id, cls.id))) || list[0];
    S.rSel = s0 ? { sid: s0.id, date: d0 } : null;
    return S.rSel;
  }
  function rasterView(students, byS, cls) {
    const cols = rasterCols(cls), weekly = cols[0] === null;
    const list = S.onlyMissing ? students.filter(s => !byS.has(s.id) || (S.rSel && S.rSel.sid === s.id)) : students;
    if (!list.length) return `<div class="done-msg">${icon('check')} Alle Kinder haben diese Woche einen Eintrag.</div>`;
    const sel = rasterSel(cls, list);
    const cd = currentDay(null, cls.id);
    const dateOf = (sid, d) => d || currentDay(sid, cls.id);
    const [hf, ht] = rangeFor('hj');
    const hj = groupBy(liveEntries().filter(e => e.classId === cls.id && e.kind === 'note' && e.date >= hf && e.date <= ht), 'studentId');
    const cell = (s, d) => {
      const e = entryOn(cls.id, s.id, dateOf(s.id, d)), on = sel && sel.sid === s.id && sel.date === d;
      const lab = !e ? '' : e.kind === 'note' ? String(e.grade) : e.kind === 'fehlte' ? 'F' : 'N';
      const cl = e ? (e.kind === 'note' ? 'g' + e.grade : 'o') : byS.has(s.id) ? '' : 'miss';
      return `<button type="button" class="rc ${cl} ${on ? 'on' : ''}" data-action="rasterSel" data-sid="${s.id}" data-date="${d || ''}" aria-label="${esc(s.name)}, ${d ? `${WD[wdOf(d)]} ${fmtISO(d)}` : 'diese Woche'}: ${e ? esc(labelEntry(e)) : 'kein Eintrag'}">${lab}</button>`;
    };
    const st = `style="--cols:${cols.length}"`;
    const head = `<div class="rg rg-h" ${st}><span>Kind</span>${cols.map(d => `<span class="${d && d === cd ? 'cur' : ''}">${d ? `${WD[wdOf(d)]} ${parseISO(d).getDate()}.` : `KW ${isoWeek(parseISO(S.weekStart))}`}</span>`).join('')}<span>Ø HJ</span></div>`;
    const rows = list.map(s => { const g = hj.get(s.id) || [];
      return `<div class="rg ${byS.has(s.id) ? '' : 'open'} ${sel && sel.sid === s.id ? 'sel' : ''}" ${st} data-kid="${s.id}" id="st-${s.id}"><span class="rn">${esc(s.name)}</span>${cols.map(d => cell(s, d)).join('')}<span class="ra">${g.length ? avgText(mean(g.map(e => e.grade)), 1, cls) : '–'}</span></div>`; }).join('');
    const ss = sel && S.data.students[sel.sid];
    let pad = '';
    if (ss) {
      const i = list.findIndex(x => x.id === ss.id), nx = list[i + 1], date = dateOf(ss.id, sel.date), auto = S.autoNext !== false;
      pad = `<div class="rpad" ${ccStyle(cls)}>
        <div class="rpad-top"><span><b>${esc(ss.name)}</b> · ${WD[wdOf(date)]} ${fmtISO(date)}</span>
          <button type="button" class="rpad-auto ${auto ? 'on' : ''}" data-action="toggleAutoNext" aria-pressed="${auto}">automatisch weiter${auto && nx ? ` (${esc(nx.name.split(' ')[0])})` : ''}<i aria-hidden="true"></i></button></div>
        <div class="rpad-keys">
          <div class="rpad-g" role="group" aria-label="Noten">${GRADES.map(n => `<button type="button" class="gbtn g${n}" data-action="rasterKey" data-k="${n}" aria-label="Note ${n} für ${esc(ss.name)}">${n}</button>`).join('')}</div>
          <div class="rpad-o" role="group" aria-label="Ohne Note"><button type="button" data-action="rasterKey" data-k="F"><b>F</b><small>fehlte</small></button><button type="button" data-action="rasterKey" data-k="N"><b>N</b><small>ohne Note</small></button></div>
        </div>
        <div class="rpad-x"><button type="button" class="btn" data-action="rasterUndo" ${S.rLast ? '' : 'disabled'}>Rückgängig</button><button type="button" class="btn" data-action="rasterNote">Notiz …</button><button type="button" class="btn" data-action="notHeld">${weekly ? 'Woche' : 'Tag'} fiel aus</button></div>
      </div>`;
    }
    return `<div class="raster" role="grid" aria-label="Mündliche Noten KW ${isoWeek(parseISO(S.weekStart))}">${head}${rows}</div>${pad}`;
  }
  function rasterAdd(k) {
    const cls = ensureClass(), sel = S.rSel;
    if (!cls || !sel) return;
    const st = S.data.students[sel.sid];
    if (!st) return;
    const kind = /^[1-6]$/.test(String(k)) ? 'note' : k === 'F' ? 'fehlte' : 'nb';
    const date = sel.date || currentDay(st.id, cls.id);
    if (S.autoNext !== false) { // erst weiterschalten, dann speichern (speichern zeichnet neu)
      const list = entryStudents(cls.id), nx = list[list.findIndex(x => x.id === st.id) + 1];
      if (nx) S.rSel = { sid: nx.id, date: sel.date };
    }
    const e = addEntry({ sid: st.id, cid: cls.id, kind, grade: kind === 'note' ? +k : null, date });
    S.rLast = e;
    render();
    toast(entryToast(e, st.name), { undo: () => { undoEntry(e); S.rLast = null; S.rSel = sel; render(); } });
  }
  function cardList() {
    const cls = ensureClass(); if (!cls) return [];
    const students = entryStudents(cls.id);
    if (!S.onlyMissing) return students;
    const [a, b] = weekRange();
    const has = new Set(entriesOf(cls.id, a, b).map(e => e.studentId));
    return students.filter(s => !has.has(s.id) || s.id === S.cardStay);
  }
  function cardView(students, byS) {
    const list = S.onlyMissing ? students.filter(s => !byS.has(s.id) || s.id === S.cardStay) : students;
    S.cardIdx = Math.max(0, Math.min(S.cardIdx, list.length));
    const cls = S.data.classes[S.classId];
    if (S.cardIdx >= list.length) {
      const missing = students.filter(s => !byS.has(s.id));
      return `<div class="card done" ${ccStyle(cls)}>${icon('check')}<h2>Geschafft!</h2>
        <p>${missing.length ? `Noch ohne Eintrag: ${missing.map(s => esc(s.name)).join(', ')}` : 'Alle Kinder haben diese Woche einen Eintrag.'}</p>
        <div class="btnrow center">
          ${S.onlyMissing && !missing.length ? '' : '<button type="button" class="btn primary" data-action="cardRestart">Von vorne</button>'}
          <button type="button" class="btn" data-action="notenTab" data-tab="uebersicht">Zur Übersicht</button>
        </div></div>`;
    }
    const s = list[S.cardIdx];
    const es = byS.get(s.id) || [];
    const [hf, ht] = rangeFor('hj');
    const st = stats(liveEntries().filter(e => e.studentId === s.id && e.date >= hf && e.date <= ht));
    return `<div class="card" id="card" ${ccStyle(cls)}>
      <div class="card-top">
        <button type="button" class="icon-btn" data-action="cardPrev" ${S.cardIdx === 0 ? 'disabled' : ''} aria-label="Vorheriges Kind">${icon('left')}</button>
        <span class="card-pos">${S.cardIdx + 1} von ${list.length}</span>
        <button type="button" class="icon-btn" data-action="cardNext" aria-label="Nächstes Kind">${icon('right')}</button>
      </div>
      ${list.length <= 40 ? `<div class="card-dots">${list.map((x, i) => `<i class="${i === S.cardIdx ? 'on' : byS.has(x.id) ? 'done' : ''}"></i>`).join('')}</div>` : ''}
      <div class="card-name">${esc(s.name)}</div>
      <div class="card-info"><span class="muted">Diese Woche:</span> ${es.length ? es.map(chip).join('') : '<span class="muted">noch nichts</span>'}</div>
      <div class="card-info muted">Ø Halbjahr <strong class="avg-inline">${avgText(st.avg, 2, cls)}</strong> · ${plural(st.count, 'Note', 'Noten')}</div>
      ${(() => { const cur = es.find(e => e.date === currentDay(s.id)); return cur ? `<div class="card-info cur-info">${weeklyMode(cls) ? 'Diese Woche' : 'Am'} ${WD[wdOf(cur.date)]} ${fmtISO(cur.date)} schon: <strong>${esc(labelEntry(cur))}</strong> – antippen ersetzt den Eintrag</div>` : ''; })()}
      <div class="big-grades">${GRADES.map(n => `<button type="button" class="gbtn big g${n} ${es.some(e => e.date === currentDay(s.id) && e.kind === 'note' && e.grade === n) ? 'cur' : ''}" data-action="cardGrade" data-g="${n}" aria-label="Note ${n}">${n}</button>`).join('')}</div>
      <div class="card-extra">
        <button type="button" class="btn" data-action="cardAbsent">fehlte</button>
        <button type="button" class="btn" data-action="cardNb">ohne Note</button>
        <button type="button" class="btn" data-action="cardNote">Notiz …</button>
      </div>
      <p class="hint desk-only">Tastatur: 1–6 Note · F fehlte · N ohne Note · ← → blättern</p>
    </div>`;
  }

  const RANGES = [['hj', 'Aktuelles Halbjahr'], ['hjprev', 'Vorheriges Halbjahr'], ['sj', 'Aktuelles Schuljahr'], ['4w', 'Letzte 4 Wochen'], ['all', 'Gesamter Zeitraum'], ['custom', 'Eigener Zeitraum …']];
  function rangeFor(key) {
    if (String(key).startsWith('term:')) { const c = ensureClass(); const tt = c && termsFor(levelOf(c)).find(x => x.key === key.slice(5)); if (tt) return [tt.from, tt.to]; key = 'hj'; }
    const t = new Date();
    const y = t.getFullYear(), m = t.getMonth() + 1;
    const sy = m >= 8 ? y : y - 1;
    const hj1 = [`${sy}-08-01`, `${sy + 1}-01-31`];
    const hj2 = [`${sy + 1}-02-01`, `${sy + 1}-07-31`];
    const inHj1 = m >= 8 || m === 1;
    switch (key) {
      case 'hj': return inHj1 ? hj1 : hj2;
      case 'hjprev': return inHj1 ? [`${sy}-02-01`, `${sy}-07-31`] : hj1;
      case 'sj': return [hj1[0], hj2[1]];
      case '4w': { const mo = mondayOf(t); return [toISO(addDays(mo, -21)), toISO(addDays(mo, 6))]; }
      case 'custom': return [S.ovFrom || null, S.ovTo || null];
      case 'qcur': { const c = ensureClass(), d = todayISO(); const q = c && termsFor(levelOf(c)).find(x => x.quarter && d >= x.from && d <= x.to); return q ? [q.from, q.to] : rangeFor('hj'); }
      default: return [null, null];
    }
  }
  function rangeOptions(c) { // Oberstufe zusätzlich mit Quartalen, wie beim Zeugnis
    const out = RANGES.slice(0, 1);
    if (c && isSII(c)) out.push(['qcur', 'Aktuelles Quartal']);
    out.push(...RANGES.slice(1, -1));
    if (c) for (const tt of termsFor(levelOf(c))) out.push(['term:' + tt.key, tt.label]);
    out.push(RANGES[RANGES.length - 1]);
    return out;
  }
  function rangeLabel() {
    const [a, b] = rangeFor(S.ovRange);
    if (!a && !b) return 'alle Einträge';
    return `${a ? fmtISO(a, true) : '…'} – ${b ? fmtISO(b, true) : '…'}`;
  }
  const trendHtml = t => t === 'up' ? '<span class="trend up" title="letzte 4 Wochen besser">↑</span>'
    : t === 'down' ? '<span class="trend down" title="letzte 4 Wochen schlechter">↓</span>'
      : t === 'flat' ? '<span class="trend flat" title="letzte 4 Wochen etwa gleich">→</span>' : '<span class="muted">–</span>';
  function overviewRows(cls, from, to) {
    const byS = groupBy(entriesOf(cls.id, from, to), 'studentId');
    const rows = studentsOf(cls.id).map(s => ({ s, st: stats(byS.get(s.id) || []) }));
    const k = S.ovSort;
    const nullLast = (a, b) => (a == null) - (b == null) || (a ?? 0) - (b ?? 0);
    rows.sort((a, b) => {
      if (k === 'avg') return nullLast(a.st.avg, b.st.avg) || byListPos(a.s, b.s);
      if (k === 'count') return a.st.count - b.st.count || byListPos(a.s, b.s);
      if (k === 'absent') return b.st.absent - a.st.absent || byListPos(a.s, b.s);
      return byListPos(a.s, b.s);
    });
    return rows;
  }
  function viewUebersicht() {
    const cls = ensureClass();
    if (!cls) return emptyState('Noch kein Kurs angelegt', '', `<button type="button" class="btn primary" data-action="newClass">${icon('plus')} Kurs anlegen</button>`);
    if (S.detailStudent) {
      const s = S.data.students[S.detailStudent];
      if (s && !s.deleted) return viewDetail(s.id);
      S.detailStudent = null;
    }
    const [from, to] = rangeFor(S.ovRange);
    const rows = overviewRows(cls, from, to);
    const ents = entriesOf(cls.id, from, to);
    const head = `<div class="toolbar">${classSelect()}
        <label class="sel"><span class="sr">Zeitraum</span><select data-change="setRange">${rangeOptions(cls).map(([k, l]) => `<option value="${k}" ${k === S.ovRange ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <div class="seg"><button type="button" data-action="ovTab" data-tab="tabelle" class="${S.ovTab !== 'matrix' ? 'on' : ''}">Tabelle</button><button type="button" data-action="ovTab" data-tab="matrix" class="${S.ovTab === 'matrix' ? 'on' : ''}">Wochen</button></div>
      </div>
      ${S.ovRange === 'custom' ? `<div class="toolbar">
        <label class="field inline"><span>von</span><input type="date" data-change="setFrom" value="${S.ovFrom || ''}"></label>
        <label class="field inline"><span>bis</span><input type="date" data-change="setTo" value="${S.ovTo || ''}"></label></div>` : ''}
      <p class="muted small range-info">${rangeLabel()} · ${S.data.settings.weighting === 'woche' ? 'jede Woche zählt gleich' : 'jede Note zählt gleich'}</p>`;
    if (!rows.length) return head + emptyState('Keine Kinder in diesem Kurs', '', `<button type="button" class="btn primary" data-action="openCourse" data-cid="${cls.id}" data-tab="schueler">Kinder hinzufügen</button>`, 'users');
    for (const r of rows) r.cr = calcRaw(r.s, cls, from || '0000-01-01', to || '9999-12-31');
    const body = S.ovTab === 'matrix' ? matrixTable(rows, ents) : overviewTable(rows, cls, from, to);
    return head + body + `<div class="export">
        <button type="button" class="btn" data-action="exportOverview">${icon('download')} Übersicht als CSV</button>
        <button type="button" class="btn" data-action="exportEntries">${icon('download')} Einzeleinträge als CSV</button>
      </div>`;
  }
  // Tabelle der Noten: SoMi und schriftliche Leistungen lassen sich aufklappen – dann je mündlicher Woche/Test/Präsentation/Arbeit eine eigene Spalte
  function overviewTable(rows, cls = curCls(), from = null, to = null) {
    const th = (k, l, c = '') => `<th class="${c}"><button type="button" data-action="ovSort" data-k="${k}" class="${S.ovSort === k ? 'on' : ''}">${l}${S.ovSort === k ? ' ▾' : ''}</button></th>`;
    const avgs = rows.map(r => r.st.avg).filter(x => x != null);
    const all = cls ? assessmentsOf(cls.id, null, from, to) : [];
    const tests = all.filter(a => a.type === 'vokabel'), praes = all.filter(isPraes), arbeiten = all.filter(a => a.type === 'schriftlich');
    const openS = !!S.ovOpenSomi, openW = !!S.ovOpenSchr;
    const tog = (k, on, l, n) => `<button type="button" class="ov-tog ${on ? 'on' : ''}" data-action="ovOpen" data-k="${k}" aria-expanded="${on}">${on ? '▾' : '▸'} ${l}${n ? ` <small>${n}</small>` : ''}</button>`;
    const short = a => esc(String(a.title || '').replace(/^Vokabeltest\s*/i, 'VT ').replace(/^Klassenarbeit\s*/i, 'KA ').replace(/^Klausur\s*/i, 'Kl. ').replace(/^Test – irregular verbs\s*/i, 'Irr. ').replace(/^(Präsentation|Referat)\s*:?\s+(?=\S)/i, 'Präs. '));
    const aTh = a => `<th class="num ov-sub" title="${esc(a.title)} · ${fmtISO(a.date, true)}"><span>${short(a)}</span><small>${fmtISO(a.date)}</small></th>`;
    const aTd = (a, s) => { const r = resultOf(a.id, s.id); return `<td class="num ov-sub">${!r ? (hasKid(a, s.id) ? '<span class="muted">–</span>' : '') : r.value == null ? '<span class="muted" title="fehlte">f</span>' : `<span class="avg ${valCls(r.value)}">${esc(r.label || avgText(r.value, 1))}</span>`}</td>`; };
    const aAvg = a => { const v = rows.map(({ s }) => resultOf(a.id, s.id)?.value).filter(x => x != null); return `<td class="num ov-sub">${v.length ? avgText(mean(v), 1) : ''}</td>`; };
    const colAvg = k => { const v = rows.map(r => r.cr?.[k]).filter(x => x != null); return avgText(v.length ? mean(v) : null); };
    // mündliche Einzelnoten: eine Spalte je Woche, darin jede Note einzeln
    const { weeks, cells } = openS && cls ? matrixCells(entriesOf(cls.id, from, to)) : { weeks: [], cells: new Map() };
    const mTd = (w, s) => `<td class="num ov-sub ov-m ov-w" data-g="${(cells.get(s.id + '|' + w) || []).filter(e => e.kind === 'note' && e.grade).map(e => e.grade).join()}">${(cells.get(s.id + '|' + w) || []).slice().sort(byDate).map(e => `<span class="mcell ${e.kind === 'note' ? 'g' + e.grade : 'f'}" title="${esc(`${labelEntry(e)} · ${WD[wdOf(e.date)]} ${fmtISO(e.date)}${e.note ? ' · ' + e.note : ''}`)}">${e.kind === 'note' ? e.grade : e.kind === 'fehlte' ? 'f' : '–'}</span>`).join('')}</td>`;
    const mAvg = w => { const v = rows.flatMap(({ s }) => (cells.get(s.id + '|' + w) || []).filter(e => e.kind === 'note' && e.grade).map(e => e.grade)); return `<td class="num ov-sub ov-w">${v.length ? avgText(mean(v), 1) : ''}</td>`; };
    const sCols = openS ? [...tests, ...praes] : [], wCols = openW ? arbeiten : [];
    const anz = [tests.length ? plural(tests.length, 'Test', 'Tests') : '', praes.length ? plural(praes.length, 'Präsentation', 'Präsentationen') : ''].filter(Boolean).join(' · ');
    const weg = cr => cr ? somiWeg(cr, cls) : '';
    return `<div class="ov-togs">${tog('somi', openS, openS ? 'SoMi-Noten zuklappen' : 'SoMi-Noten aufklappen', anz)}${tog('schr', openW, openW ? 'Schriftliche Leistungen zuklappen' : 'Schriftliche Leistungen aufklappen', arbeiten.length ? plural(arbeiten.length, 'Arbeit', 'Arbeiten') : '')}</div>
      ${cls && (tests.length || praes.length) ? `<p class="muted small">SoMi = ${gewText(cls, praes.length > 0)}. Was ein Kind nicht hat, zählt bei ihm nicht – der Anteil geht an mündlich. <button type="button" class="link in-text" data-action="courseTab" data-tab="gewichtung">Gewichtung ändern</button></p>` : ''}
      ${openS && !weeks.length && !sCols.length ? '<p class="muted small">Im gewählten Zeitraum gibt es noch keine SoMi-Noten.</p>' : ''}
      ${openW && !arbeiten.length ? '<p class="muted small">Im gewählten Zeitraum gibt es keine Klassenarbeiten/Klausuren.</p>' : ''}
      ${weeks.length && S.ovAllWk ? '<p class="muted small ov-allwk">Alle Wochen einzeln. <button type="button" class="link in-text" data-action="ovAllWk">Ältere Wochen zusammenfassen</button></p>' : ''}
      <div class="table-wrap tw-fix"><table class="ov ov-noten ${weeks.length || sCols.length || wCols.length ? 'ov-wide' : ''}">
      <thead><tr>${th('name', 'Name')}${weeks.length ? `<th class="num ov-sub ov-old" hidden><button type="button" data-action="ovAllWk" title="ältere Wochen einzeln zeigen"></button></th>` : ''}${weeks.map(w => `<th class="num ov-sub ov-w" data-kw="${isoWeek(parseISO(w))}" title="mündliche Noten der Woche ab ${fmtISO(w, true)}"><span>KW ${isoWeek(parseISO(w))}</span><small>${fmtISO(w)}</small></th>`).join('')}${th('avg', 'mündl. Ø', `num ${weeks.length ? 'ov-grp' : ''}`)}${sCols.map(aTh).join('')}<th class="num ${openS ? 'ov-grp' : ''}" title="SoMi = mündlich + Tests + Präsentationen, gewichtet">SoMi</th>${wCols.map(aTh).join('')}<th class="num ${openW ? 'ov-grp' : ''}" title="Klassenarbeiten/Klausuren inkl. mündlicher Prüfung, gewichtet">schriftl.</th><th class="num" title="letzte 4 Wochen gegenüber davor">Tendenz</th></tr></thead>
      <tbody>${rows.map(({ s, st, cr }) => `<tr data-action="studentDetail" data-sid="${s.id}" tabindex="0">
        <td>${esc(s.name)}</td>
        ${weeks.length ? '<td class="num ov-old" hidden></td>' : ''}${weeks.map(w => mTd(w, s)).join('')}
        <td class="num ${weeks.length ? 'ov-grp' : ''}"><span class="avg ${avgCls(st.avg)}">${avgText(st.avg)}</span></td>
        ${sCols.map(a => aTd(a, s)).join('')}
        <td class="num ${openS ? 'ov-grp' : ''}" title="${weg(cr)}">${cr?.somi != null ? avgText(cr.somi) : '–'}${openS && weg(cr) ? `<small class="ov-weg">${weg(cr).replace(/ \+ /g, '<br>+ ')}</small>` : ''}</td>
        ${wCols.map(a => aTd(a, s)).join('')}
        <td class="num ${openW ? 'ov-grp' : ''}">${cr?.schr != null ? avgText(cr.schr) : '–'}</td>
        <td class="num">${trendHtml(st.trend)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Kursschnitt</td>${weeks.length ? '<td class="num ov-old" hidden></td>' : ''}${weeks.map(mAvg).join('')}<td class="num ${weeks.length ? 'ov-grp' : ''}">${avgText(avgs.length ? mean(avgs) : null)}</td>${sCols.map(aAvg).join('')}<td class="num ${openS ? 'ov-grp' : ''}">${colAvg('somi')}</td>${wCols.map(aAvg).join('')}<td class="num ${openW ? 'ov-grp' : ''}">${colAvg('schr')}</td><td></td></tr></tfoot>
    </table></div><div class="tw-bar" hidden><div></div></div>`;
  }
  function matrixCells(ents) {
    const weeks = [...new Set(ents.map(e => weekKey(e.date)))].sort();
    return { weeks, cells: groupBy(ents, e => e.studentId + '|' + weekKey(e.date)) };
  }
  function weekCell(es) {
    if (!es || !es.length) return { txt: '', avg: null };
    const g = es.filter(e => e.kind === 'note').map(e => e.grade);
    const f = es.filter(e => e.kind === 'fehlte').length;
    if (g.length) { const a = mean(g); return { txt: g.length === 1 && !isSII(curCls()) ? String(g[0]) : avgNum(a, 1), avg: a, f }; }
    return { txt: f ? 'f' : '–', avg: null, f };
  }
  function matrixTable(rows, ents) {
    const { weeks, cells } = matrixCells(ents);
    if (!weeks.length) return '<p class="empty-note">Im gewählten Zeitraum gibt es noch keine Einträge.</p>';
    return `<div class="table-wrap tw-fix"><table class="matrix">
      <thead><tr><th>Name</th>${weeks.map(w => `<th>KW ${isoWeek(parseISO(w))}<small>${fmtISO(w)}</small></th>`).join('')}<th>Ø</th></tr></thead>
      <tbody>${rows.map(({ s, st }) => `<tr data-action="studentDetail" data-sid="${s.id}" tabindex="0"><td title="${esc(s.name)}">${esc(s.name)}</td>${weeks.map(w => {
        const c = weekCell(cells.get(s.id + '|' + w));
        return `<td>${c.txt ? `<span class="mcell ${c.avg != null ? avgCls(c.avg) : 'f'}">${c.txt}</span>` : ''}</td>`;
      }).join('')}<td><span class="mcell ${avgCls(st.avg)}">${avgText(st.avg, 1)}</span></td></tr>`).join('')}</tbody>
    </table></div><div class="tw-bar" hidden><div></div></div>`;
  }
  function dirHtml(dir) {
    return dir === 'up' ? '<span class="dir up">▲ nach oben</span>' : dir === 'down' ? '<span class="dir down">▼ nach unten</span>' : '';
  }
  function viewDetail(sid) {
    const s = S.data.students[sid];
    const c = S.data.classes[s.classId];
    const lv = levelOf(c);
    const terms = termsFor(lv);
    const cur = currentTerm(lv);
    const tc = termCfg();
    const ents = liveEntries().filter(e => e.studentId === sid && e.date >= tc.start && e.date <= tc.end).sort(byDate);
    const weeks = [...groupBy(ents, e => weekKey(e.date)).entries()].sort((a, b) => b[0].localeCompare(a[0]));
    const obs = live(S.data.obs).filter(o => o.studentId === sid).sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt - a.updatedAt));
    const results = assessmentsOf(c.id).map(a => ({ a, r: resultOf(a.id, sid) })).filter(x => x.r);
    return `<div class="subhead"><button type="button" class="btn ghost" data-action="closeDetail">${icon('left')} ${S.detailFrom === 'zeugnis' ? 'Zeugnis' : S.detailFrom === 'gewichtung' ? 'Gewichtung' : S.detailFrom === 'leistungen' ? 'Arbeiten/Klausuren' : S.detailFrom === 'erfassen' ? 'Mündlich' : 'Übersicht'}</button></div>
      <section class="panel detail-head" ${ccStyle(c)}>
        <div class="dh-top"><div><h2 class="detail-name">${esc(s.name)}</h2><p class="muted small">${esc(clsLabel(c))} · ${levelLabel(c)} · Schuljahr ${tc.sy}/${String(tc.sy + 1).slice(2)}</p></div>
          <button type="button" class="btn small" data-action="printSheet" data-sid="${sid}">${icon('print')} Elternsprechtag</button></div>
        <div class="term-cards">${terms.map(t => {
          const r = calc(s, t, c);
          return `<div class="term-card ${t.key === cur.key ? 'cur' : ''} ${t.zeugnis ? 'z' : ''}"><span>${t.short}</span>
            <strong class="${r.final == null ? 'muted' : ''}">${gradeText(c, r.final)}</strong>${r.override ? dirHtml(r.dir) || '<span class="dir">manuell</span>' : ''}
            <small>${r.somi != null ? 'SoMi ' + avgText(r.somi, 1, c) : ''}${r.schr != null ? ' · schr. ' + avgText(r.schr, 1, c) : ''}</small></div>`;
        }).join('')}</div>
      </section>
      <section class="panel"><div class="section-head tight"><h3>Entwicklung</h3>${chartRangeSeg()}</div>
        <div class="chart" data-chart="student" data-sid="${sid}"></div></section>
      ${results.length ? `<section class="panel"><h3>Arbeiten, Tests &amp; Präsentationen</h3><ul class="plain-list">${results.map(({ a, r }) => `<li><div><strong>${esc(a.title)}</strong><span>${fmtShort(a.date)} · ${artLabel(a)}${a.type === 'schriftlich' && weightOf(a) !== 1 ? ` · ×${fmtNum(weightOf(a), 1).replace(',0', '')}` : ''}${r.ns ? ' · Nachschrift' : ''}</span></div>
        <span class="res-chip ${r.value == null ? 'none' : valCls(r.value)}">${r.value == null ? 'fehlte' : a.type === 'vokabel' ? `${testPts(a, r)} · ${esc(r.label)}` : esc(r.label)}</span></li>`).join('')}</ul></section>` : ''}
      <section class="panel"><h3>Beobachtungen</h3>
        <form data-submit="addObs" class="obs-form"><input type="hidden" name="sid" value="${sid}"><textarea name="text" rows="2" maxlength="600" placeholder="z. B. beteiligt sich seit dem Referat deutlich mehr"></textarea>
          <div class="obs-row"><input type="date" name="date" value="${todayISO()}" aria-label="Datum"><button class="btn primary" type="submit">${icon('plus')} Notieren</button></div></form>
        ${obs.length ? `<ul class="obs-list">${obs.map(o => `<li><span class="obs-date">${fmtISO(o.date, true)}</span><p>${esc(o.text)}</p><button type="button" class="icon-btn plain" data-action="deleteObs" data-oid="${o.id}" aria-label="Beobachtung löschen">${icon('trash')}</button></li>`).join('')}</ul>` : '<p class="muted small">Noch keine Beobachtungen.</p>'}
      </section>
      <section class="panel"><div class="section-head tight"><h3>Mündlich – nach Wochen</h3><button type="button" class="link" data-action="addEntryFor" data-sid="${sid}">${icon('plus')} Eintrag</button></div>
        ${weeks.length ? weeks.map(([w, es]) => {
          const ws = parseISO(w);
          const cc = weekCell(es);
          const notes = es.filter(e => e.note);
          return `<div class="wk-row">
            <div class="wk-l">KW ${isoWeek(ws)}<small>${fmtDate(ws)}–${fmtDate(addDays(ws, 6))}</small></div>
            <div class="chips">${es.map(chip).join('')}</div>
            <div class="wk-avg">${cc.avg != null ? 'Ø ' + avgText(cc.avg, 1) : ''}</div>
            ${notes.length ? `<div class="wk-notes">${notes.map(e => `${WD[wdOf(e.date)]}: ${esc(e.note)}`).join(' · ')}</div>` : ''}
          </div>`;
        }).join('') : '<p class="muted">In diesem Schuljahr noch keine mündlichen Noten.</p>'}
      </section>`;
  }

  /* ---------- Entwicklungskurve ---------- */
  const CHART_RANGES = [['sj', 'Schuljahr'], ['hj', 'Halbjahr'], ['q', 'Quartal'], ['8w', '8 Wochen']];
  const chartRangeSeg = () => `<div class="seg mini-seg">${CHART_RANGES.map(([k, l]) => `<button type="button" data-action="chartRange" data-r="${k}" class="${(S.chartRange || 'sj') === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  function chartWindow(c, range = S.chartRange || 'sj') {
    const t = termCfg(), lv = levelOf(c), today = todayISO();
    const ts = termsFor(lv);
    if (range === 'hj') { const zs = ts.filter(x => x.zeugnis); const h = zs.find(x => today >= x.from && today <= x.to) || zs[0]; return [h.hjFrom || h.from, h.to]; }
    if (range === 'q') {
      if (lv === 'SI') {
        const h = ts.find(x => today >= x.from && today <= x.to) || ts[0];
        const mid = addDaysISO(h.from, Math.round(diffDays(h.from, h.to) / 2));
        return today <= mid ? [h.from, mid] : [addDaysISO(mid, 1), h.to];
      }
      const q = ts.find(x => x.quarter && today >= x.from && today <= x.to) || ts[0];
      return [q.from, q.to];
    }
    if (range === '8w') { const mo = toISO(mondayOf(new Date())); return [addDaysISO(mo, -49), addDaysISO(mo, 6)]; }
    let from = t.start;
    const ps = S.data.settings.planStart;
    if (ps && ps > from && ps < t.end) from = ps;
    return [from, lv === 'Q2' ? t.q2End : t.end];
  }
  function studentChartSVG(s, c, W, range) {
    const [from, to] = chartWindow(c, range);
    const w0 = weekKey(from), w1 = weekKey(to);
    const nW = Math.max(1, diffDays(w0, w1) / 7 + 1);
    const H = 210, padL = 28, padR = 14, padT = 14, padB = 28;
    const iw = W - padL - padR, ih = H - padT - padB;
    const x = wk => padL + (nW <= 1 ? iw / 2 : diffDays(w0, wk) / 7 / (nW - 1) * iw);
    const y = v => padT + (Math.min(6, Math.max(0.7, v)) - 0.7) / 5.3 * ih;
    const inR = d => d >= from && d <= to;
    const ment = liveEntries().filter(e => e.studentId === s.id && e.kind === 'note' && e.grade && inR(e.date));
    const weekly = [...groupBy(ment, e => weekKey(e.date)).entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([wk, es]) => ({ wk, v: mean(es.map(e => e.grade)), n: es.length }));
    const pts = [];
    for (const a of assessmentsOf(c.id, null, from, to)) { const r = resultOf(a.id, s.id); if (r && r.value != null) pts.push({ wk: weekKey(a.date), v: r.value, a, r }); }
    let g = '';
    for (let v = 1; v <= 6; v++) g += `<line x1="${padL}" x2="${W - padR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="cg"/><text x="${padL - 9}" y="${(y(v) + 4).toFixed(1)}" class="ct" text-anchor="end">${v}</text>`;
    for (const t of termsFor(levelOf(c))) {
      const tf = t.hjFrom || t.from;
      if (tf > from && tf <= to && !(t.key === 'HJ2' && termsFor(levelOf(c)).some(q => q.key === 'Q3'))) {
        const xx = x(weekKey(tf)).toFixed(1);
        g += `<line x1="${xx}" x2="${xx}" y1="${padT}" y2="${H - padB}" class="cb ${t.zeugnis ? 'z' : ''}"/><text x="${+xx + 4}" y="${padT + 10}" class="ct small">${t.short}</text>`;
      }
    }
    if (nW > 14) {
      for (let d = parseISO(from); toISO(d) <= to; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
        const iso = toISO(d);
        const xx = x(weekKey(iso < from ? from : iso));
        g += `<text x="${xx.toFixed(1)}" y="${H - 8}" class="ct" text-anchor="start">${MONTHS[d.getMonth()].slice(0, 3)}</text>`;
      }
    } else {
      const step = Math.max(1, Math.ceil(nW / 6));
      for (let i = 0; i < nW; i += step) { const wk = addDaysISO(w0, i * 7); g += `<text x="${x(wk).toFixed(1)}" y="${H - 8}" class="ct" text-anchor="middle">KW ${isoWeek(parseISO(wk))}</text>`; }
    }
    const today = todayISO();
    if (today >= from && today <= to) { const xx = x(weekKey(today)).toFixed(1); g += `<line x1="${xx}" x2="${xx}" y1="${padT}" y2="${H - padB}" class="cnow"/>`; }
    const line = weekly.length > 1 ? `<path d="${weekly.map((p, i) => `${i ? 'L' : 'M'}${x(p.wk).toFixed(1)},${y(p.v).toFixed(1)}`).join('')}" class="cl-m"/>` : '';
    const tipM = p => `KW ${isoWeek(parseISO(p.wk))}: mündlich Ø ${avgText(p.v, 1)} (${plural(p.n, 'Note', 'Noten')})`;
    const dots = weekly.map(p => `<circle cx="${x(p.wk).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="4.5" class="cm"/><circle cx="${x(p.wk).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="13" class="hit" data-tip="${esc(tipM(p))}"/>`).join('');
    const marks = pts.map(p => {
      const xx = x(p.wk), yy = y(p.v);
      const tip = p.a.type === 'vokabel' ? `${p.a.title} (${fmtShort(p.a.date)}): ${testPts(p.a, p.r)} = ${p.r.label}` : `${p.a.title} (${fmtShort(p.a.date)}): ${p.r.label}`;
      const shape = p.a.type === 'vokabel'
        ? `<rect x="${(xx - 4.5).toFixed(1)}" y="${(yy - 4.5).toFixed(1)}" width="9" height="9" rx="1.5" class="cv"/>`
        : isPraes(p.a) ? `<path d="M${xx.toFixed(1)},${(yy - 6.5).toFixed(1)}l6.5,11.5h-13z" class="cp"/>`
        : `<path d="M${xx.toFixed(1)},${(yy - 6.5).toFixed(1)}l6.5,6.5l-6.5,6.5l-6.5,-6.5z" class="cs"/>`;
      return shape + `<circle cx="${xx.toFixed(1)}" cy="${yy.toFixed(1)}" r="13" class="hit" data-tip="${esc(tip)}"/>`;
    }).join('');
    const hasV = pts.some(p => p.a.type === 'vokabel'), hasP = pts.some(p => isPraes(p.a)), hasS = pts.some(p => p.a.type === 'schriftlich');
    const sp = pts.filter(p => p.a.type === 'schriftlich').sort((a, b) => a.a.date.localeCompare(b.a.date));
    const sline = sp.length > 1 ? `<path d="${sp.map((p, i) => `${i ? 'L' : 'M'}${x(p.wk).toFixed(1)},${y(p.v).toFixed(1)}`).join('')}" class="cl-s"/>` : '';
    const empty = !weekly.length && !pts.length;
    return `<div class="chart-legend"><span><i class="lg lg-m"></i>Mündlich (Wochenschnitt)</span>${hasS ? '<span><i class="lg lg-s"></i>Schriftlich inkl. mündl. Prüfung</span>' : ''}${hasV ? '<span><i class="lg lg-v"></i>Vokabeltest</span>' : ''}${hasP ? '<span><i class="lg lg-p"></i>Präsentation</span>' : ''}</div>
      <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Notenentwicklung von ${esc(s.name)}, ${fmtISO(from, true)} bis ${fmtISO(to, true)}">${g}${sline}${line}${dots}${marks}
      ${empty ? `<text x="${W / 2}" y="${H / 2}" class="ct" text-anchor="middle">Noch keine Noten in diesem Zeitraum</text>` : ''}</svg><div class="chart-tip" hidden></div>`;
  }
  function drawCharts() {
    document.querySelectorAll('#app [data-chart=student]').forEach(el => {
      const s = S.data.students[el.dataset.sid];
      if (!s) return;
      el.innerHTML = studentChartSVG(s, S.data.classes[s.classId], Math.max(280, Math.floor(el.clientWidth || 340)));
      const tip = el.querySelector('.chart-tip');
      el.querySelectorAll('[data-tip]').forEach(t => {
        const show = () => {
          const r = el.getBoundingClientRect(), b = t.getBoundingClientRect();
          tip.textContent = t.dataset.tip; tip.hidden = false;
          tip.style.left = Math.min(r.width - 70, Math.max(70, b.left - r.left + b.width / 2)) + 'px';
          tip.style.top = (b.top - r.top + 2) + 'px';
        };
        t.addEventListener('pointerenter', show);
        t.addEventListener('click', show);
        t.addEventListener('pointerleave', () => { tip.hidden = true; });
      });
    });
  }

  /* ---------- Tests & Arbeiten ---------- */
  function viewLeistungen() {
    const c = ensureClass();
    if (!c) return emptyState('Noch kein Kurs angelegt', '', `<button type="button" class="btn primary" data-action="newClass">${icon('plus')} Kurs anlegen</button>`);
    if (S.assessId) { const a = S.data.assessments[S.assessId]; if (a && !a.deleted && a.classId === c.id) return viewAssessment(a); S.assessId = null; }
    const students = entryStudents(c.id);
    const linked = new Set(live(S.data.assessments).map(a => a.eventId).filter(Boolean));
    const exams = live(S.data.events).filter(e => e.type === 'pruefung' && e.classId === c.id && !linked.has(e.id) && e.date <= todayISO())
      .sort((a, b) => a.date.localeCompare(b.date));
    const schr = assessmentsOf(c.id, 'schriftlich'), vok = assessmentsOf(c.id, 'vokabel'), praes = assessmentsOf(c.id, 'praesentation');
    const row = a => {
      const kids = assessStudents(a);
      const rs = kids.map(s => resultOf(a.id, s.id)).filter(Boolean);
      const vals = rs.map(r => r.value).filter(v => v != null);
      const avg = mean(vals);
      return `<div class="as-wrap"><button type="button" class="as-row" data-action="openAssess" data-aid="${a.id}" ${ccStyle(c)}>
        <div class="as-main"><strong>${esc(a.title)}</strong><span>${fmtShort(a.date)}${a.prior ? ' · vom Vorgänger' : ''}${a.art === 'muendlich' ? ' · Mündliche Prüfung' : ''}${weightOf(a) !== 1 ? ` · Gewicht ×${fmtNum(weightOf(a), 1).replace(',0', '')}` : ''} · ${rs.length}/${kids.length} eingetragen${isPraes(a) ? ` · ${kids.length <= 4 ? kids.map(s => esc(s.name)).join(', ') : plural(kids.length, 'Kind', 'Kinder')}` : ''}</span></div>
        <span class="res-chip ${valCls(avg)}">Ø ${avg != null ? fmtNum(avg, 2) : '–'}</span>${icon('right')}</button>
        <button type="button" class="icon-btn plain as-del" data-action="deleteAssess" data-aid="${a.id}" aria-label="${esc(a.title)} löschen" title="Löschen">${icon('trash')}</button></div>`;
    };
    return `<div class="toolbar">${classSelect()}</div>${students.length ? kidBar(students, false) : ''}${abglPanel(kmAbgl().filter(x => x.c.id === c.id))}${kmPendingPanel(c)}
      <section class="section"><div class="section-head"><h2>Schriftliche Leistungen</h2><span class="head-links"><button type="button" class="link" data-action="newAssess" data-type="schriftlich">${icon('plus')} Arbeit</button><button type="button" class="link" data-action="newAssess" data-type="schriftlich" data-art="muendlich">${icon('plus')} Mündliche Prüfung</button>${takeoverOf(c) ? `<button type="button" class="link" data-action="newAssess" data-type="schriftlich" data-prior="1">${icon('plus')} Vorgänger-Arbeit</button>` : ''}</span></div>
        <p class="muted small pad">Klassenarbeiten bzw. Klausuren und mündliche Prüfungen – zählen 50 % der Zeugnisnote. Gewichtung je Arbeit im Reiter „Gewichtung“ oder über den Stift in der Arbeit.${takeoverOf(c) ? ` Kurs übernommen am ${fmtISO(takeoverOf(c), true)}: Arbeiten des Vorgängers mit „Vorgänger-Arbeit“ anlegen – sie zählen wie eigene.` : ''}</p>
        ${exams.length ? `<div class="mini-list">${exams.map(e => `<button type="button" class="mini-row" data-action="assessFromEvent" data-eid="${e.id}" ${ccStyle(c)}><span class="dot"></span><span class="mini-date">${fmtShort(e.date)}</span><span class="mini-text"><strong>${esc(e.kind || 'Prüfung')}</strong> aus der Planung – Noten eintragen</span>${icon('right')}</button>`).join('')}</div>` : ''}
        ${schr.length ? `<div class="as-list">${schr.map(row).join('')}</div>` : ''}
        ${kmKey() ? `<button type="button" class="btn import-btn" data-action="kmPaste">${icon('copy')} Ergebnis aus der Korrektur-App einfügen</button>` : ''}
        <label class="btn file-btn import-btn">${icon('upload')} Noten aus dem Korrektur-Tool importieren<input type="file" accept=".xlsx" data-change="importKA"></label>
      </section>
      <section class="section"><div class="section-head"><h2>Tests</h2>${c.vocab ? `<span class="head-links"><button type="button" class="link" data-action="newAssess" data-type="vokabel">${icon('plus')} Vokabeltest</button><button type="button" class="link" data-action="newAssess" data-type="vokabel" data-scale="gram30">${icon('plus')} Test – irregular verbs</button></span>` : ''}</div>
        ${c.vocab ? (vok.length ? `<div class="as-list">${vok.map(row).join('')}</div>${vocabMatrix(c, vok, students)}`
          : '<p class="muted small pad">Noch keine Tests. Vokabeltest: max. 10 Punkte, halbe Punkte möglich. Test – irregular verbs: Zahl der richtigen Lücken (von 30) antippen. Die Note wird jeweils automatisch berechnet.</p>')
          : `<div class="panel slim"><p class="muted small">Vokabeltests und Tests – irregular verbs sind für diesen Kurs ausgeschaltet. Eingeschaltet zählen sie ${gewOf(c).vok} % der SoMi-Note.</p><button type="button" class="btn small" data-action="enableVocab">Tests einschalten</button></div>`}
      </section>
      <section class="section"><div class="section-head"><h2>Präsentationen (SoMi)</h2><span class="head-links"><button type="button" class="link" data-action="newAssess" data-type="praesentation">${icon('plus')} Präsentation</button></span></div>
        <p class="muted small pad">Präsentationen und Referate einzelner Kinder – zählen ${gewOf(c).praes} % der SoMi-Note, aber nur bei den Kindern, die du auswählst. Bei allen anderen ändert sich nichts.</p>
        ${praes.length ? `<div class="as-list">${praes.map(row).join('')}</div>` : ''}
      </section>`;
  }
  function vocabMatrix(c, vok, students) {
    if (!students.length) return '';
    return `<h3 class="sub-h">Übersicht Vokabeltests</h3><div class="table-wrap"><table class="matrix vm">
      <thead><tr><th>Name</th>${vok.map(a => `<th title="${esc(a.title)}">${esc(a.title.length > 10 ? a.title.slice(0, 9) + '…' : a.title)}<small>${fmtISO(a.date)}</small></th>`).join('')}<th>Ø</th></tr></thead>
      <tbody>${students.map(s => {
        const rs = vok.map(a => resultOf(a.id, s.id)), ra = vok.map(a => [a, resultOf(a.id, s.id)]);
        const vals = rs.filter(r => r && r.value != null).map(r => r.value);
        const avg = mean(vals);
        return `<tr data-action="studentDetail" data-sid="${s.id}" data-kid="${s.id}" tabindex="0"><td>${esc(s.name)}</td>${ra.map(([a, r]) => `<td>${!r ? '' : r.value == null ? '<span class="mcell f">f</span>' : `<span class="mcell ${valCls(r.value)}" title="${esc(testPts(a, r))}">${esc(r.label)}</span>`}</td>`).join('')}
          <td>${avg != null ? `<span class="mcell ${valCls(avg)}">${avgText(avg, 1)}</span>` : ''}</td></tr>`;
      }).join('')}</tbody></table></div>`;
  }
  function viewAssessment(a) {
    const c = S.data.classes[a.classId];
    const students = assessStudents(a);
    const done = students.filter(s => resultOf(a.id, s.id)).length;
    const vals = students.map(s => resultOf(a.id, s.id)).filter(r => r && r.value != null).map(r => r.value);
    const spiegel = [1, 2, 3, 4, 5, 6].map(n => vals.filter(v => Math.round(v + 1e-9) === n || (n === 1 && v < 1)).length);
    let html = `<div class="subhead"><button type="button" class="btn ghost" data-action="closeAssess">${icon('left')} Arbeiten/Klausuren</button></div>
      <section class="panel as-head" ${ccStyle(c)}><div><h2>${esc(a.title)}</h2><p class="muted small">${esc(clsLabel(c))} · ${fmtLong(a.date)} · ${a.type === 'vokabel' ? (isGram(a) ? 'Test – irregular verbs, 30 Lücken – zählt wie ein Vokabeltest' : 'Vokabeltest, max. 10 Punkte') : isPraes(a) ? `Präsentation – zählt ${gewOf(c).praes} % der SoMi-Note, nur bei den ausgewählten Kindern` : a.art === 'muendlich' ? 'mündliche Prüfung (zählt zum schriftlichen Teil)' : 'schriftliche Leistung'}${a.type === 'schriftlich' ? ` · Gewicht ×${fmtNum(weightOf(a), 1).replace(',0', '')}` : ''}</p>
        <div class="spiegel">${spiegel.map((n, i) => `<span class="g${i + 1}"><b>${i + 1}</b>${n}</span>`).join('')}<span class="sp-avg">Ø ${vals.length ? fmtNum(mean(vals), 2) : '–'}</span></div></div>
        <button type="button" class="icon-btn plain" data-action="editAssess" data-aid="${a.id}" aria-label="Bearbeiten">${icon('pencil')}</button></section>
      ${a.km ? `<p class="muted small">Noten aus dem Klausurmanager übernommen.${a.kmMissing && a.kmMissing.length ? ` Ohne Kind im Kurs: ${esc(a.kmMissing.join(', '))} – Kurs → Zahnrad → „Aus Kürzel-Tabelle übernehmen“.` : ''}</p>` : ''}
      ${a.type === 'schriftlich' ? abglPanel(kmAbglAlle().filter(x => x.a && x.a.id === a.id), { offen: true }) : ''}
      <div class="progress-line"><div class="bar" ${ccStyle(c)}><div style="width:${students.length ? Math.round(done / students.length * 100) : 0}%"></div></div><span>${done}/${students.length} eingetragen</span></div>`;
    if (!students.length) return html + (isPraes(a) ? emptyState('Kein Kind ausgewählt', 'Über den Stift oben Kinder auswählen.', '', 'users') : emptyState('Keine Kinder in diesem Kurs', '', `<button type="button" class="btn primary" data-action="openCourse" data-cid="${c.id}" data-tab="schueler">Kinder hinzufügen</button>`, 'users'));
    // Karten oder Liste – für Tests und Arbeiten gleich (Arbeiten starten in der Liste)
    const voc = a.type === 'vokabel', karte = voc ? S.vMode !== 'liste' : S.kaMode === 'karte', act = voc ? 'vMode' : 'kaMode';
    html += `<div class="seg" style="margin-bottom:12px"><button type="button" data-action="${act}" data-m="liste" class="${karte ? '' : 'on'}">${icon('list')}<span>Liste</span></button><button type="button" data-action="${act}" data-m="karte" class="${karte ? 'on' : ''}">${icon('cards')}<span>Karten</span></button></div>`;
    html += kidBar(students, karte);
    if (karte) return html + (a.type === 'vokabel' ? vocabCard(a, c, students) : gradeCard(a, c, students));
    return html + `<div class="list">${students.map((s, i) => {
      const r = resultOf(a.id, s.id);
      const txt = !r ? (a.type === 'vokabel' ? (isGram(a) ? '+ Lücken' : '+ Punkte') : '+ Note') : r.value == null ? 'fehlte' : a.type === 'vokabel' ? `${testPts(a, r)} · ${esc(r.label)}` : esc(r.label);
      return `<div class="row slim-row" id="st-${s.id}" data-kid="${s.id}"><span class="name">${esc(s.name)}${r && r.ns ? ' <span class="ns-tag">Nachschrift</span>' : ''}${r && r.fokus ? `<small class="muted fokus">Fokus: ${esc(r.fokus)}</small>` : ''}</span>
        <button type="button" class="res-chip big ${!r ? 'empty' : r.value == null ? 'none' : valCls(r.value)}" data-action="${a.type === 'vokabel' ? 'vocabGo' : 'pickGrade'}" data-aid="${a.id}" data-sid="${s.id}" data-i="${i}">${txt}</button>
        <button type="button" class="nt-btn ${r && r.value == null ? 'on' : ''}" data-action="resAbsent" data-aid="${a.id}" data-sid="${s.id}" title="${absentTitle(a)}" aria-label="${esc(s.name)}: ${absentTitle(a)}">fehlte</button></div>`;
    }).join('')}</div>`;
  }
  const absentWord = a => isPraes(a) ? 'nicht gehalten' : 'nicht mitgeschrieben';
  const absentTitle = a => a.type === 'vokabel' ? 'fehlte beim Test' : `${absentWord(a)} (fehlte)`;
  function setAbsent(a, sid) { // „fehlte“ bzw. „nicht mitgeschrieben“ – keine Note, Arbeiten bekommen das Nachschrift-To-do
    setResult(a, sid, a.type === 'vokabel' ? { points: null, label: 'fehlte', value: null } : { value: null, label: 'nt' });
  }
  function gradeCard(a, c, students) { // Arbeit als Karte: ein Kind, Noten 1+ … 6 als Tasten, „nicht mitgeschrieben“ als eigene Taste
    const i = Math.max(0, Math.min(S.vIdx || 0, students.length));
    if (i >= students.length) {
      return `<div class="card done" ${ccStyle(c)}>${icon('check')}<h2>Alle durch</h2><p>${students.filter(s => resultOf(a.id, s.id)).length} von ${students.length} eingetragen.</p>
        <div class="btnrow center"><button type="button" class="btn primary" data-action="kaMode" data-m="liste">Zur Liste</button><button type="button" class="btn" data-action="kaGo" data-i="0">Von vorne</button></div></div>`;
    }
    const s = students[i], r = resultOf(a.id, s.id), auto = S.autoNext !== false;
    return `<div class="card" ${ccStyle(c)}>
      <div class="card-top">
        <button type="button" class="icon-btn" data-action="kaGo" data-i="${i - 1}" ${i === 0 ? 'disabled' : ''} aria-label="Vorheriges Kind">${icon('left')}</button>
        <span class="card-pos">${i + 1} von ${students.length}</span>
        <button type="button" class="icon-btn" data-action="kaGo" data-i="${i + 1}" aria-label="Nächstes Kind">${icon('right')}</button>
      </div>
      <div class="card-name">${esc(s.name)}</div>
      <div class="card-info">${r ? (r.value == null ? `<span class="res-chip none">${absentWord(a)}</span>` : `<span class="res-chip ${valCls(r.value)}">Note ${esc(r.label)}</span>${r.ns ? ' <span class="ns-tag">Nachschrift</span>' : ''}`) : '<span class="muted">noch nicht eingetragen</span>'}</div>
      ${gradeGroups(GRID.map(([l, v]) => ({ g: gOf(v), html: `<button type="button" class="pbtn ${r && r.label === l ? 'on' : ''}" data-action="cardRes" data-l="${l}" aria-label="Note ${l} für ${esc(s.name)}">${l}</button>` })), { cols: 3, label: 'Note' })}
      <div class="card-extra two"><button type="button" class="btn nt-card ${r && r.value == null ? 'on' : ''}" data-action="cardResAbsent">${absentWord(a)}</button><button type="button" class="btn" data-action="vocabClear" ${r ? '' : 'disabled'}>Eintrag löschen</button></div>
      <p class="hint"><button type="button" class="chip-toggle ${auto ? 'on' : ''}" data-action="toggleAutoNext">automatisch weiter</button>${canHover() ? ' · Tastatur: ← → blättern, F = ' + absentWord(a) : ''}</p>
    </div>`;
  }
  function vocabCard(a, c, students) {
    const i = Math.max(0, Math.min(S.vIdx || 0, students.length));
    if (i >= students.length) {
      return `<div class="card done" ${ccStyle(c)}>${icon('check')}<h2>Alle eingetragen</h2><p>Die Noten wurden automatisch berechnet.</p>
        <div class="btnrow center"><button type="button" class="btn primary" data-action="vMode" data-m="liste">Zur Liste</button><button type="button" class="btn" data-action="vocabGo" data-i="0">Von vorne</button></div></div>`;
    }
    const s = students[i];
    const r = resultOf(a.id, s.id);
    return `<div class="card" ${ccStyle(c)}>
      <div class="card-top">
        <button type="button" class="icon-btn" data-action="vocabGo" data-i="${i - 1}" ${i === 0 ? 'disabled' : ''} aria-label="Vorheriges Kind">${icon('left')}</button>
        <span class="card-pos">${i + 1} von ${students.length}</span>
        <button type="button" class="icon-btn" data-action="vocabGo" data-i="${i + 1}" aria-label="Nächstes Kind">${icon('right')}</button>
      </div>
      <div class="card-name">${esc(s.name)}</div>
      <div class="card-info">${r ? (r.value == null ? '<span class="res-chip none">fehlte</span>' : `<span class="res-chip ${valCls(r.value)}">${testPts(a, r)} → Note ${esc(r.label)}</span>`) : '<span class="muted">noch nicht eingetragen</span>'}</div>
      ${isGram(a) ? gramPad(r) : `${vocabPad(r)}
      <div class="card-extra two"><button type="button" class="btn" data-action="vocabAbsent">fehlte</button><button type="button" class="btn" data-action="vocabClear" ${r ? '' : 'disabled'}>Eintrag löschen</button></div>
      <p class="hint">Je Note ein Kasten mit allen Punktzahlen, die zu ihr führen. „−“ = Note mit Minus.</p>`}
    </div>`;
  }
  function vocabPad(r) { // 0–10 Punkte in halben Schritten, nach Note gruppiert
    const cur = r && r.value != null ? r.points : null;
    const pts = p => fmtNum(p, 1).replace(',0', '');
    return gradeGroups(Array.from({ length: 21 }, (_, i) => (20 - i) / 2).map(p => { const l = vocabLabel(p); return { g: parseInt(l, 10),
      html: `<button type="button" class="pbtn vp ${cur === p ? 'cur' : ''}" data-action="vocabPts" data-p="${p}" aria-label="${pts(p)} Punkte, Note ${l}">${pts(p)}${l.endsWith('-') ? '<small>−</small>' : ''}</button>` }; }),
      { cols: 4, label: 'Punkte, nach Note gruppiert' });
  }
  function gramPad(r) { // Zahl der richtigen Lücken antippen – darunter steht die Note
    const cur = r && r.value != null ? r.points : null;
    return `<p class="gram-q">Wie viele Lücken richtig?</p>
      ${gradeGroups(Array.from({ length: GRAM_MAX + 1 }, (_, i) => GRAM_MAX - i).map(n => ({ g: +gramLabel(n), html: `<button type="button" class="pbtn gp ${cur === n ? 'cur' : ''}" data-action="gramPts" data-p="${n}" aria-label="${n} richtig, Note ${gramLabel(n)}">${n}</button>` })), { cols: 6, label: 'Richtige Lücken, nach Note gruppiert' })}
      <div class="card-extra two"><button type="button" class="btn" data-action="vocabAbsent">fehlte</button><button type="button" class="btn" data-action="vocabClear" ${r ? '' : 'disabled'}>Eintrag löschen</button></div>
      <p class="hint">${GRAM_STEPS.map(([m], i) => `${i ? GRAM_STEPS[i - 1][0] - 1 : GRAM_MAX}–${m} = ${GRAM_STEPS[i][1]}`).join(' · ')} (richtige Lücken = Note). Rechtschreibfehler zählen als Fehler.</p>`;
  }
  function setResult(a, sid, patch) {
    const id = a.id + '|' + sid;
    const ns = a.type === 'schriftlich' && a.art !== 'muendlich' && patch.value != null ? nsMarke(S.data.results[id]) : {};
    commit(d => { d.results[id] = Object.assign({ id, assessmentId: a.id, studentId: sid }, patch, ns, { updatedAt: now() }); nsTodoSync(d, d.assessments[a.id]); });
  }
  // Nachschrift-To-do: wer „nicht mitgeschrieben“ hat, steht auf einem To-do „Nachschrift planen“ (zur nächsten Stunde
  // des Kurses). Haben alle eine Note, ist es erledigt. Ein gelöschtes To-do kommt nicht wieder. Namen nur lokal (nsFor = IDs).
  function nsTodoSync(d, a) {
    if (!a || a.deleted || a.type !== 'schriftlich' || a.prior) return;
    const missing = Object.values(d.results).filter(r => !r.deleted && r.assessmentId === a.id && r.value == null).map(r => r.studentId).sort();
    const id = 'ns-' + a.id, td = d.todos[id];
    if (td && td.deleted) return;
    const same = td && JSON.stringify(td.nsFor || []) === JSON.stringify(missing);
    if (!missing.length) { if (td && !td.done) d.todos[id] = Object.assign({}, td, { done: true, doneAt: now(), nsFor: [], updatedAt: now() }); return; }
    if (same) return;
    d.todos[id] = Object.assign({ id, cat: 'korrektur', classId: a.classId, date: null, createdAt: now() }, td || {},
      { text: `Nachschrift planen: ${a.title}`.slice(0, 160), nsFor: missing, done: false, doneAt: null, updatedAt: now() });
  }
  async function pickGrade(a, s) {
    const r = resultOf(a.id, s.id);
    const res = await openModal({
      title: s.name,
      body: `<p class="muted small">${esc(a.title)} · ${fmtShort(a.date)}</p>
        ${gradeGroups(GRID.map(([l, v]) => ({ g: gOf(v), html: `<button type="button" class="pbtn ${r && r.label === l ? 'on' : ''}" data-l="${l}">${l}</button>` })), { cols: 3 })}`,
      mount: (root, close) => root.querySelectorAll('[data-l]').forEach(b => b.addEventListener('click', () => close(b.dataset.l))),
      actions: [...(r ? [{ label: 'Entfernen', cls: 'danger', value: '__del' }] : []), { label: absentWord(a), value: '__nt' }, { label: 'Abbrechen', value: null }]
    });
    if (!res) return;
    if (res === '__del') commit(d => { d.results[a.id + '|' + s.id] = { id: a.id + '|' + s.id, deleted: true, updatedAt: now() }; nsTodoSync(d, d.assessments[a.id]); });
    else if (res === '__nt') setResult(a, s.id, { value: null, label: 'nt' });
    else { setResult(a, s.id, { value: gridValue(res), label: res }); toast(`${s.name}: ${res}`); }
    afterListEntry(s.id);
  }
  function cardResSave(l) { // Karte einer Arbeit: Note (l) oder nicht mitgeschrieben (null), dann ggf. zum nächsten Kind
    const a = S.data.assessments[S.assessId]; if (!a) return;
    const students = assessStudents(a), i = S.vIdx || 0, s = students[i];
    if (!s) return;
    if (S.autoNext !== false) S.vIdx = i + 1; // erst weiterschalten, dann speichern (speichern zeichnet neu)
    if (l == null) setAbsent(a, s.id); else setResult(a, s.id, { value: gridValue(l), label: l });
    toast(`${s.name}: ${l == null ? absentWord(a) : l}`, { undo: () => { commit(dd => { dd.results[a.id + '|' + s.id] = { id: a.id + '|' + s.id, deleted: true, updatedAt: now() }; nsTodoSync(dd, dd.assessments[a.id]); }); S.vIdx = i; render(); } });
    S.kidQ = '';
  }
  function vocabSave(points) {
    const a = S.data.assessments[S.assessId];
    const students = assessStudents(a);
    const s = students[S.vIdx || 0];
    if (!s) return;
    const label = isGram(a) ? gramLabel(points) : vocabLabel(points);
    setResult(a, s.id, { points, label, value: gridValue(label) });
    S.vHalf = false;
    afterKidEntry(true); // Kind bleibt mit Ergebnis stehen, das Suchfeld ist bereit für den nächsten Namen
    toast(`${s.name}: ${isGram(a) ? `${points}/${GRAM_MAX} richtig` : `${fmtNum(points, 1).replace(',0', '')} P.`} → Note ${label}`);
  }
  async function deleteAssessment(a) { // zweimal bestätigen
    const n = live(S.data.results).filter(r => r.assessmentId === a.id && r.value != null).length;
    if (!await confirmDialog(`„${esc(a.title)}“ löschen?`, `Die Arbeit bzw. der Test wird mit ${plural(n, 'eingetragenen Note', 'eingetragenen Noten')} gelöscht.`, 'Weiter', true)) return false;
    if (!await confirmDialog('Wirklich endgültig löschen?', `<strong>${esc(a.title)}</strong> (${fmtISO(a.date, true)}) und alle Noten dazu sind danach weg. Das lässt sich nicht rückgängig machen.`, 'Endgültig löschen', true)) return false;
    S.assessId = null;
    commit(d => {
      for (const r of Object.values(d.results)) if (!r.deleted && r.assessmentId === a.id) d.results[r.id] = { id: r.id, deleted: true, updatedAt: now() };
      if (a.km) for (const o of Object.values(d.obs)) if (!o.deleted && o.km === a.km) d.obs[o.id] = { id: o.id, deleted: true, updatedAt: now() };
      d.assessments[a.id] = { id: a.id, deleted: true, updatedAt: now() };
    });
    toast('Gelöscht');
    return true;
  }
  const GEW_STUFEN = [0.5, 1, 1.5, 2, 2.5, 3]; // Gewicht einer Arbeit
  async function editAssessment(a, preset = {}) {
    const isNew = !a;
    const type = a?.type || preset.type || 'schriftlich', pr = type === 'praesentation';
    const gram = a ? isGram(a) : preset.scale === 'gram30';
    const art = a?.art || preset.art || (/mündlich/i.test(preset.title || '') ? 'muendlich' : 'schriftlich');
    const wNow = weightOf(a);
    const c = S.data.classes[a?.classId || preset.cid || S.classId];
    const nVok = assessmentsOf(c.id, 'vokabel').filter(x => isGram(x) === gram).length;
    const prior = a ? !!a.prior : !!preset.prior, tk = takeoverOf(c);
    const nPrior = assessmentsOf(c.id, 'schriftlich').filter(x => x.prior).length;
    const res = await openModal({
      title: isNew ? (pr ? 'Neue Präsentation' : type === 'vokabel' ? (gram ? 'Neuer Test – irregular verbs' : 'Neuer Vokabeltest') : prior ? 'Arbeit des Vorgängers' : 'Neue schriftliche Leistung') : 'Bearbeiten',
      autofocus: canHover(),
      body: `${isNew && prior ? `<p class="muted small">Arbeit, die vor der Übernahme${tk ? ` am ${fmtISO(tk, true)}` : ''} geschrieben wurde. Sie zählt wie jede andere Arbeit zur schriftlichen Note.</p>` : ''}<label class="field"><span>Bezeichnung</span><input id="m-t" maxlength="60" value="${esc(a?.title || preset.title || (pr ? '' : type === 'vokabel' ? (gram ? `Test – irregular verbs ${nVok + 1}` : `Vokabeltest ${nVok + 1}`) : prior ? `${isSII(c) ? 'Klausur' : 'Klassenarbeit'} ${nPrior + 1} (Vorgänger)` : ''))}" placeholder="${pr ? 'z. B. Referat London' : type === 'vokabel' ? (gram ? 'z. B. Irregular verbs 1' : 'z. B. Vokabeltest Unit 1') : art === 'muendlich' ? 'z. B. Mündliche Prüfung' : 'z. B. Klassenarbeit 1'}"></label>
        <label class="field"><span>Datum</span><input type="date" id="m-d" value="${a?.date || preset.date || (prior && tk ? addDaysISO(tk, -1) : todayISO())}"></label>
        ${pr ? `<div class="field"><span>Wer hat präsentiert?</span><div class="kid-pick">${entryStudents(c.id).map(s => `<label class="check"><input type="checkbox" data-kidsel="${s.id}" ${a && hasKid(a, s.id) ? 'checked' : ''}><span>${esc(s.name)}</span></label>`).join('')}</div><small class="muted">Nur bei diesen Kindern zählt die Präsentation zur SoMi-Note.</small></div>` : ''}
        ${type === 'schriftlich' ? `<div class="two-col"><label class="field"><span>Art</span><select id="m-art"><option value="schriftlich" ${art !== 'muendlich' ? 'selected' : ''}>Klassenarbeit / Klausur</option><option value="muendlich" ${art === 'muendlich' ? 'selected' : ''}>Mündliche Prüfung</option></select></label>
          <label class="field"><span>Gewichtung</span><select id="m-w">${GEW_STUFEN.map(w => `<option value="${w}" ${Math.abs(w - wNow) < 1e-9 ? 'selected' : ''}>×${String(w).replace('.', ',')}${w === 1 ? ' (normal)' : ''}</option>`).join('')}</select></label></div>
          ${prior || tk ? `<label class="check"><input type="checkbox" id="m-prior" ${prior ? 'checked' : ''}><span>Arbeit des Vorgängers (vor der Übernahme geschrieben)</span></label>` : ''}` : ''}`,
      actions: [...(isNew ? [] : [{ label: 'Löschen', cls: 'danger', value: 'delete' }]), { label: 'Abbrechen', value: null },
        { label: isNew ? 'Anlegen' : 'Speichern', cls: 'primary', run: root => { const t = root.querySelector('#m-t').value.trim(), d = root.querySelector('#m-d').value; if (!t) { shake(root.querySelector('#m-t')); return false; } if (!d) { shake(root.querySelector('#m-d')); return false; } const out = { title: t, date: d }; if (pr) { out.kids = [...root.querySelectorAll('[data-kidsel]:checked')].map(x => x.dataset.kidsel); if (!out.kids.length) { shake(root.querySelector('.kid-pick')); toast('Bitte mindestens ein Kind auswählen'); return false; } } if (root.querySelector('#m-art')) { out.art = root.querySelector('#m-art').value; out.weight = +root.querySelector('#m-w').value; } if (root.querySelector('#m-prior')) out.prior = root.querySelector('#m-prior').checked; return out; } }]
    });
    if (!res) return null;
    if (res === 'delete') { await deleteAssessment(a); return null; }
    const id = a?.id || uid();
    commit(d => { d.assessments[id] = Object.assign({}, a || Object.assign({ id, classId: c.id, type, eventId: preset.eventId || null }, gram ? { scale: 'gram30' } : {}), res, { updatedAt: now() }); });
    return id;
  }

  /* ---------- Korrektur-Tool-Import: nur Vorname, Nachname, Note ---------- */
  const normName = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  const WORD_GRADES = { 'sehr gut': '1', 'gut': '2', 'befriedigend': '3', 'ausreichend': '4', 'mangelhaft': '5', 'ungenugend': '6' };
  function matchStudent(first, last, students) {
    const f = normName(first), l = normName(last), f1 = f.split(' ')[0], li = l ? l[0] : '';
    const variants = new Set([`${f} ${l}`, `${f1} ${l}`, `${f} ${li}`, `${f1} ${li}`, `${l} ${f}`, `${l} ${f1}`, f, f1].map(v => v.trim()).filter(Boolean));
    const cands = students.filter(s => variants.has(normName(s.name)));
    return cands.length === 1 ? cands[0] : null;
  }
  async function importKA(file) {
    const c = ensureClass();
    if (!file || !c) return;
    let sheets;
    try { sheets = await readXlsx(file); } catch (e) { return toast(e.message, { error: true }); }
    let rows = [];
    for (const name of Object.keys(sheets)) {
      const t = sheetTable({ [name]: sheets[name] }, name, ['Vorname', 'Nachname']);
      if (t.length && t.some(r => r['note in zahlen'] != null || r['note'] != null)) { rows = t; break; }
    }
    if (!rows.length) return toast('Keine Tabelle mit „Vorname“, „Nachname“ und „Note“ gefunden.', { error: true });
    const students = studentsOf(c.id);
    // Es werden ausschließlich Vorname, Nachname und Note verwendet – alle anderen Spalten (z. B. E-Mail) werden ignoriert.
    const items = rows.map(r => {
      const first = String(r['vorname'] ?? '').trim(), last = String(r['nachname'] ?? '').trim();
      let label = r['note in zahlen'] ?? null;
      if (label == null && r['note'] != null) label = WORD_GRADES[normName(r['note'])] || r['note'];
      if (typeof label === 'number') label = String(label);
      label = label == null ? '' : String(label).trim().replace(/[−–]/g, '-');
      const value = gridValue(label);
      return { first, last, label: value != null ? label : '', value, match: matchStudent(first, last, students) };
    }).filter(x => x.first || x.last);
    const base = file.name.replace(/\.xlsx$/i, '').replace(/[-_ ]*ausgef.*$/i, '').replace(/[-_]+/g, ' ').trim();
    const existing = assessmentsOf(c.id, 'schriftlich');
    const evs = live(S.data.events).filter(e => e.type === 'pruefung' && e.classId === c.id).sort((a, b) => a.date.localeCompare(b.date));
    const pastEv = evs.filter(e => e.date <= todayISO()).pop();
    const res = await openModal({
      title: 'Noten aus dem Korrektur-Tool',
      body: `<p class="muted small">Übernommen werden nur Name und Note. Alle anderen Spalten der Datei (z. B. E-Mail-Adressen, Einzelpunkte) werden ignoriert und nicht gespeichert.</p>
        <label class="field"><span>Eintragen in</span><select id="m-a"><option value="__new">Neue Arbeit anlegen …</option>${existing.map(a => `<option value="${a.id}">${esc(a.title)} (${fmtISO(a.date)})</option>`).join('')}</select></label>
        <div id="m-newf" class="two-col"><label class="field"><span>Bezeichnung</span><input id="m-t" value="${esc(base)}" maxlength="60"></label>
          <label class="field"><span>Datum</span><input type="date" id="m-d" value="${pastEv ? pastEv.date : todayISO()}"></label></div>
        <div class="imp-list">${items.map((it, i) => `<div class="imp-row ${it.match ? '' : 'nomatch'}"><span class="imp-name">${esc(it.first)} ${esc(it.last.slice(0, 1))}.</span>
          <span class="res-chip ${it.value != null ? valCls(it.value) : 'none'}">${it.value != null ? esc(it.label) : 'keine Note'}</span>
          <select data-i="${i}" aria-label="Zuordnung"><option value="">– nicht übernehmen –</option>${students.map(s => `<option value="${s.id}" ${it.match && it.match.id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>`).join('')}</div>
        <p class="muted small">${items.filter(i => i.match).length} von ${items.length} automatisch zugeordnet. Bitte fehlende Zuordnungen prüfen.</p>`,
      mount: root => { const sel = root.querySelector('#m-a'); const upd = () => root.querySelector('#m-newf').classList.toggle('hidden', sel.value !== '__new'); sel.addEventListener('change', upd); upd(); },
      actions: [{ label: 'Abbrechen', value: null }, {
        label: 'Übernehmen', cls: 'primary', run: root => {
          const map = [...root.querySelectorAll('select[data-i]')].map(s => ({ it: items[+s.dataset.i], sid: s.value })).filter(x => x.sid);
          const sids = map.map(x => x.sid);
          if (new Set(sids).size !== sids.length) { toast('Ein Kind ist doppelt zugeordnet.', { error: true }); return false; }
          return { aid: root.querySelector('#m-a').value, title: root.querySelector('#m-t').value.trim() || base, date: root.querySelector('#m-d').value || todayISO(), map };
        }
      }]
    });
    if (!res) return;
    let aid = res.aid;
    commit(d => {
      if (aid === '__new') { aid = uid(); d.assessments[aid] = { id: aid, classId: c.id, type: 'schriftlich', title: res.title, date: res.date, eventId: null, updatedAt: now() }; }
      for (const { it, sid } of res.map) d.results[aid + '|' + sid] = { id: aid + '|' + sid, assessmentId: aid, studentId: sid, value: it.value, label: it.value != null ? it.label : 'nt', updatedAt: now() };
      nsTodoSync(d, d.assessments[aid]);
    });
    S.assessId = aid; render();
    toast(`${plural(res.map.length, 'Note', 'Noten')} übernommen`);
  }

  /* =====================================================================
     Push-Nachricht am Freitag, wenn mündliche Noten fehlen
     Eine GitHub-Aufgabe im privaten Daten-Repo schickt die Nachricht. Dafür
     legt das Notenheft dort nur ab: das Geräte-Abo (push/abos/<id>.json) und
     den Stand push/status.json – ausschließlich Anzahlen, keine Namen/Kurse.
     ===================================================================== */
  const pushOn = () => { const p = S.data?.prefs?.push; return !!(p && !p.deleted && p.on); };
  function pushStatus() {
    const mo = toISO(mondayOf(new Date()));
    const withKids = classesSorted().filter(c => studentsOf(c.id).length);
    const wochen = [];
    for (let i = 0; i < 12; i++) {
      const ws = addDaysISO(mo, 7 * i);
      if (withKids.some(c => lessonsBetween(c.id, ws, addDaysISO(ws, 4)).some(l => !l.cancelled && !l.away))) wochen.push(ws);
    }
    const miss = missingGrades(mo);
    return { v: 1, woche: mo, fehlen: sum(miss.map(m => m.miss)), kurse: miss.length, unterrichtswochen: wochen };
  }
  function todoReminders() { // Fälligkeit mit Uhrzeit und „am Morgen um 7:15“ – Text des To-dos (keine Namen hineinschreiben)
    const t = todayISO(), out = [];
    for (const x of openTodos()) {
      const due = todoDue(x);
      if (!due || due < addDaysISO(t, -1) || due > addDaysISO(t, 30)) continue;
      const c = x.classId ? S.data.classes[x.classId] : null;
      const label = (x.text || todoCat(x.cat)[2] || 'To-do') + (c ? ` (${clsLabel(c)})` : '');
      if (x.time) out.push({ id: x.id + '|f', zeit: `${due}T${x.time}`, text: `Fällig: ${label}` });
      if (x.morning) out.push({ id: x.id + '|m', zeit: `${due}T07:15`, text: `Heute fällig: ${label}${x.time ? ` (bis ${x.time} Uhr)` : ''}` });
    }
    return out.sort((a, b) => a.zeit.localeCompare(b.zeit));
  }
  async function pushStatusWrite(force = false) {
    if (!S.data || !pushOn() || !ghReady()) return;
    const st = pushStatus(), key = JSON.stringify(st);
    if (force || S.device.pushLast !== key) {
      await GH.putText(S.device.gh, 'push/status.json', JSON.stringify(Object.assign(st, { stand: new Date().toISOString() })), 'Notenheft: Notenstand');
      S.device.pushLast = key;
    }
    const er = JSON.stringify(todoReminders().concat(terminReminders(), calReminders(), wvReminders()).sort((a, b) => a.zeit.localeCompare(b.zeit)));
    if (force || S.device.pushTodo !== er) {
      await GH.putText(S.device.gh, 'push/erinnerungen.json', er, 'Notenheft: Erinnerungen');
      S.device.pushTodo = er;
    }
    persistLocal();
  }
  function pushSupport() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
      return isIOS() ? 'Auf dem iPhone geht das nur, wenn Notenheft vom Home-Bildschirm geöffnet ist (iOS 16.4 oder neuer).' : 'Dieser Browser unterstützt keine Push-Nachrichten.';
    return null;
  }
  async function pushEnable() {
    const why = pushSupport();
    if (why) return toast(why, { error: true, ms: 7000 });
    if (!ghReady()) return toast('Bitte zuerst die Synchronisierung über GitHub einrichten.', { error: true });
    const perm = await Notification.requestPermission(); // muss direkt auf den Tipp folgen (iOS)
    if (perm !== 'granted') return toast('Mitteilungen wurden nicht erlaubt. Einstellungen → Mitteilungen → Notenheft.', { error: true, ms: 7000 });
    try {
      const g = S.device.gh;
      const keyFile = await GH.getText(g, 'push/vapid-public.txt');
      if (!keyFile) throw new Error('Im Daten-Repo fehlt die Push-Einrichtung (push/vapid-public.txt).');
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(keyFile.text.trim()) });
      const j = sub.toJSON();
      if (!S.device.pushId) S.device.pushId = uid();
      await GH.putText(g, `push/abos/${S.device.pushId}.json`, JSON.stringify({ endpoint: j.endpoint, keys: j.keys, geraet: isIOS() ? 'iPhone' : 'Computer', angemeldet: new Date().toISOString() }), 'Notenheft: Gerät für Push angemeldet');
      S.device.pushSub = true;
      commit(d => { d.prefs.push = { id: 'push', on: true, updatedAt: now() }; });
      await pushStatusWrite(true);
      toast('Push-Erinnerungen auf diesem Gerät eingeschaltet.', { ms: 5000 });
    } catch (e) { toast('Push einrichten hat nicht geklappt: ' + e.message, { error: true, ms: 7000 }); }
  }
  async function pushDisable() {
    try {
      const reg = await navigator.serviceWorker?.ready;
      const sub = reg && await reg.pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
      if (S.device.pushId && ghReady()) await GH.del(S.device.gh, `push/abos/${S.device.pushId}.json`, 'Notenheft: Gerät für Push abgemeldet');
    } catch (e) { console.warn(e); }
    S.device.pushSub = false; persistLocal(); render();
    toast('Auf diesem Gerät ausgeschaltet');
  }
  async function pushTest() {
    try { await GH.putText(S.device.gh, 'push/test.json', JSON.stringify({ stand: new Date().toISOString() }), 'Notenheft: Testnachricht'); toast('Testnachricht angefordert – kommt in etwa einer Minute.', { ms: 5000 }); }
    catch (e) { toast(e.message, { error: true }); }
  }

  /* =====================================================================
     Klausurmanager-Anbindung
     Der Klausurmanager (PC) verschlüsselt die Noten einer ausgewerteten
     Klausur mit dem ÖFFENTLICHEN Schlüssel dieses Notenhefts (ECDH P-256 +
     HKDF-SHA256 + AES-256-GCM) und legt sie als eingang/<id>.json im privaten
     Daten-Repo ab. Lesen kann sie nur das Notenheft: Der private Schlüssel
     liegt in den Notenheft-Daten, die selbst mit dem Passwort verschlüsselt
     sind. Übertragen werden nur Kürzel (aus der Kürzel-Tabelle) und Noten.
     ===================================================================== */
  const KM_DIR = 'eingang';
  const KM_INFO = 'notenheft-klausurmanager-v1';
  const KM_CHECK_MS = 3 * 60000;
  const KM_ALG = { name: 'ECDH', namedCurve: 'P-256' };
  let kmLastCheck = 0, kmRunning = false;
  const kmKey = () => { const k = S.data?.kmkeys?.main; return k && !k.deleted && k.priv ? k : null; };
  const kmPendingList = () => Object.values(S.device?.kmPending || {});
  async function kmEnsureKey() {
    const have = kmKey();
    if (have) return have;
    const kp = await crypto.subtle.generateKey(KM_ALG, true, ['deriveBits']);
    const pub = await crypto.subtle.exportKey('jwk', kp.publicKey), priv = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const rec = { id: 'main', pub: { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y }, priv: { kty: 'EC', crv: 'P-256', x: priv.x, y: priv.y, d: priv.d }, createdAt: now(), updatedAt: now() };
    commit(d => { d.kmkeys.main = rec; });
    return rec;
  }
  async function kmDecrypt(blob) {
    const k = kmKey();
    if (!k) throw new Error('Der Klausurmanager ist noch nicht verbunden (Mehr → Klausurmanager).');
    if (!blob || blob.format !== 'notenheft-km' || !blob.epk || !blob.ct) throw new Error('Das ist keine Klausurmanager-Datei.');
    let key;
    try {
      const priv = await crypto.subtle.importKey('jwk', k.priv, KM_ALG, false, ['deriveBits']);
      const epk = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: blob.epk.x, y: blob.epk.y }, KM_ALG, false, []);
      const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: epk }, priv, 256);
      const hk = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
      key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: b64ToBytes(blob.salt), info: utf8(KM_INFO) }, hk, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    } catch { throw new Error('Die Klausurmanager-Datei ist beschädigt.'); }
    let bytes;
    try { bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(blob.iv) }, key, b64ToBytes(blob.ct))); }
    catch { const e = new Error('Die Datei ist für einen anderen Verbindungscode verschlüsselt.'); e.code = 'KM_KEY'; throw e; }
    return JSON.parse(unutf8(bytes));
  }
  function kmCheck(p) {
    const ok = p && p.format === 'km-ergebnis' && typeof p.id === 'string' && /^[\w.-]{1,120}$/.test(p.id)
      && /^\d{4}-\d{2}-\d{2}$/.test(p.datum || '') && Array.isArray(p.ergebnisse);
    if (!ok) throw new Error('Die Klausurmanager-Datei ist unvollständig.');
    return {
      id: p.id, quelle: String(p.quelle || p.id).slice(0, 120), titel: String(p.titel || 'Klausur').slice(0, 60),
      kurs: String(p.kurs || '').slice(0, 40), fach: String(p.fach || '').slice(0, 40), datum: p.datum,
      stand: Number(p.stand) || now(), nachschrift: !!p.nachschrift,
      ergebnisse: p.ergebnisse.filter(e => e && typeof e.k === 'string' && e.k.trim())
        .map(e => Object.assign({ k: e.k.trim().slice(0, 20), note: e.note == null ? null : String(e.note).trim().slice(0, 4) },
          typeof e.fokus === 'string' && e.fokus.trim() ? { fokus: e.fokus.trim().slice(0, 300) } : {},
          p.nachschrift ? { ns: true } : typeof e.ns === 'boolean' ? { ns: e.ns } : {})),
      teil: !!p.teil
    };
  }
  // „06c“ = „6c“, „Q1-E-LK“ = „Q1 E LK“
  // Mit Ziffern vergleichen (normName entfernt Ziffern – dann wären „06c“ und „07c“ beide „c“)
  const normKurs = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '').replace(/(^|\D)0+(?=\d)/g, '$1');
  const fachMatch = (c, fach) => { const a = normKurs(c.subject), b = normKurs(fach); return !!(a && b) && (a === b || a.startsWith(b) || b.startsWith(a)); };
  function kmFindClass(p) {
    const cs = classesSorted();
    let cands = cs.filter(c => c.kmKurs && normKurs(c.kmKurs) === normKurs(p.kurs));
    if (!cands.length) { // Kurs, in dem die meisten Kürzel vorkommen – nie ein Kurs mit anderem Fach
      const ks = new Set(p.ergebnisse.map(e => e.k));
      const fits = c => !normKurs(c.subject) || !normKurs(p.fach) || fachMatch(c, p.fach);
      const sc = cs.filter(fits).map(c => [c, studentsOf(c.id).filter(s => s.km && ks.has(s.km)).length]);
      const best = Math.max(0, ...sc.map(x => x[1]));
      cands = best ? sc.filter(x => x[1] === best).map(x => x[0]) : [];
    }
    if (cands.length > 1) { const f = cands.filter(c => fachMatch(c, p.fach)); if (f.length) cands = f; }
    if (cands.length > 1) { const f = cands.filter(c => normKurs(c.name) && normKurs(p.kurs).includes(normKurs(c.name))); if (f.length) cands = f; }
    return cands.length === 1 ? cands[0] : null;
  }
  // Nachschrift am Ergebnis: ns = Note stammt aus der Nachschrift (nsQ = eigene Nachschrift-Arbeit). Hatte das Kind vorher
  // „nicht mitgeschrieben“ und der Klausurmanager sagt nichts dazu, fragt das Notenheft nach (nsq).
  function nsMarke(prev, ns, quelle) {
    const alt = prev && !prev.deleted ? prev : null;
    if (ns === true) return Object.assign({ ns: true }, quelle ? { nsQ: String(quelle).replace(/-app-\d+$/, '') } : {});
    if (ns === false) return { nsn: true };
    if (!alt) return {};
    if (alt.nsn) return { nsn: true };
    if (alt.value == null || alt.nsq) return { nsq: true };
    return alt.ns ? Object.assign({ ns: true }, alt.nsQ ? { nsQ: alt.nsQ } : {}) : {};
  }
  // Eine Note pro Kind und Arbeit. Zeitstempel = Stand der Auswertung: spätere
  // Änderungen im Notenheft bleiben stehen, eine neuere Auswertung gewinnt.
  function kmApply(p, c) {
    const aid = 'km-' + p.id, stand = p.stand;
    const ex = S.data.assessments[aid];
    if (ex && ex.deleted && (ex.updatedAt || 0) >= stand) return { skipped: true, c, n: 0, missing: [] };
    const byKm = kmKinder(c.id);
    const missing = p.ergebnisse.filter(e => !byKm.has(e.k)).map(e => e.k);
    let n = 0;
    commit(d => {
      const old = d.assessments[aid];
      if (!old || old.deleted || (!p.nachschrift && !p.teil && (old.updatedAt || 0) < stand)) {
        const linked = new Set(live(d.assessments).map(a => a.eventId).filter(Boolean));
        const ev = live(d.events).find(e => e.type === 'pruefung' && e.classId === c.id && e.date === p.datum && !linked.has(e.id));
        const base = old && !old.deleted ? old : { id: aid, type: 'schriftlich', eventId: ev ? ev.id : null };
        d.assessments[aid] = Object.assign({}, base, { classId: c.id, title: p.titel, date: p.datum, km: p.id, kmMissing: p.nachschrift ? (base.kmMissing || []) : missing, updatedAt: stand });
      }
      for (const e of p.ergebnisse) {
        const s = byKm.get(e.k);
        if (!s) continue;
        const id = aid + '|' + s.id, prev = d.results[id];
        // Fokusschwerpunkt als Beobachtung beim Kind (erscheint auch auf dem Elternsprechtag-Blatt)
        const oPrev = d.obs[id];
        if (e.fokus && !(oPrev && (oPrev.updatedAt || 0) >= stand)) d.obs[id] = { id, classId: c.id, studentId: s.id, date: p.datum, text: `Fokus (${p.titel}): ${e.fokus}`, km: p.id, updatedAt: stand };
        if (prev && (prev.updatedAt || 0) >= stand) continue;
        const value = e.note == null ? null : gridValue(e.note);
        if (e.note != null && value == null) continue;
        d.results[id] = Object.assign({ id, assessmentId: aid, studentId: s.id, value, label: value != null ? gridLabel(value) : 'nt', updatedAt: stand }, e.fokus ? { fokus: e.fokus } : {}, value != null ? nsMarke(prev, e.ns, p.quelle) : {});
        n++;
      }
      if (c.kmKurs !== p.kurs && p.kurs) d.classes[c.id] = Object.assign({}, d.classes[c.id], { kmKurs: p.kurs, updatedAt: now() });
      nsTodoSync(d, d.assessments[aid]);
    });
    return { c, n, missing };
  }
  function kmProcess(p) {
    const ex = S.data.assessments['km-' + p.id];
    const exCls = ex && !ex.deleted && S.data.classes[ex.classId];
    const c = exCls && !exCls.deleted ? exCls : kmFindClass(p);
    const pend = S.device.kmPending || (S.device.kmPending = {});
    if (!c) { pend[p.quelle] = p; return { pending: true }; }
    delete pend[p.quelle];
    return kmApply(p, c);
  }
  function kmReport(r, p) {
    if (r.pending) return toast(`Neue Noten „${p.titel}“ (${p.kurs}) – bitte unter Kurs → Arbeiten/Klausuren einem Kurs zuordnen.`, { ms: 7000 });
    if (r.skipped) return;
    toast(`Klausurmanager: „${p.titel}“ – ${plural(r.n, 'Note', 'Noten')} in ${clsLabel(r.c)}${r.missing.length ? ` · ${plural(r.missing.length, 'Kürzel', 'Kürzel')} ohne Kind (Kurs → Zahnrad → „Aus Kürzel-Tabelle übernehmen“)` : ''}`, { ms: 6000 });
  }
  const kmIsTest = id => /^ewh-notentest-/.test(id || ''); // Notenabgleich des Klausurmanagers – nie ins Notenheft
  function kmRetryPending() { // z. B. nachdem die Kürzel-Tabelle eingelesen oder der Kurs auf dem anderen Gerät zugeordnet wurde
    let ch = false;
    const pend = S.device.kmPending || {};
    for (const k of Object.keys(pend)) if (kmIsTest(k) || kmIsTest(pend[k].id)) { delete pend[k]; ch = true; }
    if (live(S.data.assessments).some(a => kmIsTest(a.km))) commit(d => {
      for (const a of live(d.assessments).filter(x => kmIsTest(x.km))) {
        for (const r of Object.values(d.results)) if (!r.deleted && r.assessmentId === a.id) d.results[r.id] = { id: r.id, deleted: true, updatedAt: now() };
        d.assessments[a.id] = { id: a.id, deleted: true, updatedAt: now() };
      }
    });
    for (const p of kmPendingList()) { if (!kmFindClass(p)) continue; kmReport(kmProcess(p), p); ch = true; }
    if (ch) { persistLocal(); softRender(); }
    return ch;
  }
  async function kmInbox({ force = false } = {}) {
    if (!S.data || !kmKey() || !ghReady() || kmRunning) return;
    if (!force && now() - kmLastCheck < KM_CHECK_MS) return;
    kmRunning = true; kmLastCheck = now();
    try {
      const g = S.device.gh;
      const files = await GH.list(g, KM_DIR);
      const seen = S.device.kmSeen || (S.device.kmSeen = {});
      let ch = false, neuStand = false;
      const vorher = kmAbglZahl();
      for (const f of files) {
        // Stundenplan-Dateien nach jedem App-Update erneut lesen (Anwenden ist wiederholbar) – eine ältere Version könnte sie unvollständig übernommen haben
        const seenKey = /^stundenplan-/i.test(f.name) ? f.sha + '|' + APP_VERSION : f.sha;
        if (!/\.json$/i.test(f.name) || seen[f.name] === seenKey) continue;
        let p;
        try {
          const got = await GH.get(Object.assign({}, g, { path: f.path }));
          if (!got) continue;
          const obj = await kmDecrypt(got.blob);
          p = obj && obj.format === 'km-stand' ? kmStandCheck(obj) : obj && obj.format === 'km-kalender' ? kmCalCheck(obj) : obj && obj.format === 'km-reihenfolge' ? kmOrderCheck(obj) : obj && obj.format === 'km-kuerzel' ? kmKzCheck(obj) : obj && obj.format === 'km-stundenplan' ? kmPlanCheck(obj) : kmCheck(obj);
        } catch (e) {
          console.warn('Klausurmanager-Eingang', f.name, e.message);
          if (e.code === 'KM_KEY') { seen[f.name] = seenKey; ch = true; }
          continue;
        }
        if (!S.data) return;
        seen[f.name] = seenKey; ch = true;
        if (p.arbeiten) { neuStand = true; kmStandMerge(p); continue; }
        if (p.kuerzelWechsel) { kmKzReport(kmKzApply(p)); continue; }
        if (p.reihenfolge) { kmOrderReport(kmOrderApply(p)); continue; }
        if (p.stundenplan) { kmPlanReceived(p); continue; }
        if (!p.kalender && kmIsTest(p.id)) continue;
        if (p.kalender) kmCalReport(kmCalApply(p), p); else kmReport(kmProcess(p), p);
      }
      if (kmRetryPending() || ch) { kmNsVerknuepfen(); persistLocal(); softRender(); }
      const offen = kmAbglZahl();
      if (neuStand && offen > vorher) toast(`Abgleich mit dem Klausurmanager: ${plural(offen, 'Note', 'Noten')} zu prüfen – siehe Start oder Arbeiten/Klausuren.`, { ms: 7000 });
      if (S.data) untisNeuAuswerten();
      await kmQuittung().catch(e => console.warn('Abgleich-Quittung:', e));
    } finally { kmRunning = false; }
  }
  /* ---------- Abgleich: Was ist im Klausurmanager korrigiert, fehlt aber hier? ----------
     Korrektur-App und PC legen eingang/abgleich-app.json bzw. abgleich-pc.json ab: je Arbeit der Stand jedes Kürzels
     (Note, „fehlt“, noch offen, Nachschrift). Nichts davon wird ungefragt übernommen – das Notenheft zeigt nur die Lücken
     und fragt, ob die Note aus der Nachschrift stammt. Zurück geht eine Quittung (ausgang/abgleich.json), verschlüsselt mit
     dem Schlüssel aus abgleich-app.json, damit auch der Klausurmanager auf fehlende Noten hinweisen kann. */
  function kmStandCheck(p) {
    if (!Array.isArray(p.arbeiten)) throw new Error('Die Abgleich-Datei ist unvollständig.');
    const ok = w => w && /^[\w.-]{1,120}$/.test(w.id || '') && /^\d{4}-\d{2}-\d{2}$/.test(w.datum || '') && Array.isArray(w.kinder) && !kmIsTest(w.id);
    return {
      rk: typeof p.rk === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(p.rk) ? p.rk : null,
      arbeiten: p.arbeiten.filter(ok).slice(0, 200).map(w => ({
        id: w.id, quelle: String(w.quelle || w.id).slice(0, 120), titel: String(w.titel || 'Klausur').slice(0, 60), kurs: String(w.kurs || '').slice(0, 40),
        fach: String(w.fach || '').slice(0, 40), datum: w.datum, fertig: !!w.fertig, stand: Number(w.stand) || 0,
        kinder: w.kinder.filter(e => e && typeof e.k === 'string' && e.k.trim()).slice(0, 80).map(e => {
          const note = e.s === 'note' && gridValue(String(e.note || '').trim()) != null ? gridLabel(gridValue(String(e.note).trim())) : null;
          return Object.assign({ k: e.k.trim().slice(0, 20), s: note ? 'note' : e.s === 'fehlt' ? 'fehlt' : 'offen' }, note ? { note } : {},
            note && typeof e.fokus === 'string' && e.fokus.trim() ? { fokus: e.fokus.trim().slice(0, 300) } : {}, e.ns ? { ns: true } : {}, e.war ? { war: true } : {});
        })
      }))
    };
  }
  function kmStandMerge(p) { // je Arbeit gilt der neueste Stand, egal ob er aus der App oder vom PC kommt
    const m = S.device.kmStand || (S.device.kmStand = {});
    for (const w of p.arbeiten) if (!m[w.quelle] || (m[w.quelle].stand || 0) <= w.stand) m[w.quelle] = w;
    if (p.rk) S.device.kmRk = p.rk;
  }
  const abglKey = (id, sid, note) => `${id}|${sid}|${note}`;
  function kmAbglAlle() { // alle Arbeiten mit Abgleich; rows = zu klären, offen = im Klausurmanager noch ohne Note
    const ign = new Set(S.data?.prefs?.kmabgl?.ids || []), grp = {}, out = [];
    for (const w of Object.values(S.device?.kmStand || {})) (grp[w.id] || (grp[w.id] = [])).push(w);
    for (const [id, list] of Object.entries(grp)) {
      const main = list.find(w => w.quelle === id) || list[0], a0 = S.data.assessments['km-' + id];
      if (a0 && a0.deleted) continue; // hier bewusst gelöscht
      if (!a0 && (!main.fertig || kmPendingList().some(p => p.id === id))) continue;
      const c0 = a0 && S.data.classes[a0.classId], c = c0 && !c0.deleted ? c0 : kmFindClass({ kurs: main.kurs, fach: main.fach, ergebnisse: main.kinder });
      if (!c) continue;
      const rang = { note: 2, offen: 1, fehlt: 0 }, best = new Map();
      for (const w of list) for (const e of w.kinder) {
        const x = Object.assign({}, e, { quelle: w.quelle, stand: w.stand }, w.quelle !== id ? { ns: true } : {}), b = best.get(e.k);
        if (!b || rang[x.s] > rang[b.s]) best.set(e.k, x);
      }
      const rows = [], offen = [], da = new Set(), kinder = kmKinder(c.id);
      for (const s of studentsOf(c.id)) {
        const e = s.km && [s.km, ...(s.kmAlt || []).filter(k => kinder.get(k) === s)].map(k => best.get(k)).find(Boolean);
        if (!e) continue;
        da.add(e.k);
        const r = a0 ? resultOf(a0.id, s.id) : null;
        if (e.s !== 'note') { if (!r || r.value == null) offen.push({ s, e }); continue; }
        const art = !r ? 'fehlt' : r.value == null ? 'nt' : r.label !== e.note ? ((r.updatedAt || 0) < e.stand ? 'anders' : null) : r.nsq ? 'frage' : null;
        if (!art || (art !== 'frage' && ign.has(abglKey(id, s.id, e.note)))) continue;
        rows.push({ s, e, r, art });
      }
      out.push({ id, main, a: a0 || null, c, rows, offen, ohne: [...best.values()].filter(e => e.s === 'note' && !da.has(e.k)).map(e => e.k) });
    }
    // Von Hand eingetragene Note nach „nicht mitgeschrieben“: dieselbe Rückfrage, auch ohne Stand aus dem Klausurmanager
    for (const r of Object.values(S.data?.results || {})) {
      if (r.deleted || !r.nsq) continue;
      const a = S.data.assessments[r.assessmentId], s = S.data.students[r.studentId], c = a && S.data.classes[a.classId];
      if (!a || a.deleted || !s || s.deleted || !c || c.deleted) continue;
      const id = a.km || a.id;
      let x = out.find(o => o.a && o.a.id === a.id);
      if (!x) out.push(x = { id, main: { titel: a.title, kurs: '', fach: '', datum: a.date }, a, c, rows: [], offen: [], ohne: [] });
      if (!x.rows.some(y => y.s.id === s.id)) x.rows.push({ s, e: { k: s.km || '', s: 'note', note: r.label }, r, art: 'frage' });
    }
    return out;
  }
  const kmAbgl = () => kmAbglAlle().filter(x => x.rows.length).sort((x, y) => y.main.datum.localeCompare(x.main.datum));
  const kmAbglZahl = () => S.data ? sum(kmAbgl().map(x => x.rows.length)) : 0;
  function abglText(x) { // „3 Noten fehlen · 1 weicht ab“
    const n = k => x.rows.filter(r => k.includes(r.art)).length, f = n(['fehlt', 'nt']), w = n(['anders']), q = n(['frage']);
    return [f ? `${plural(f, 'Note', 'Noten')} ${f === 1 ? 'fehlt' : 'fehlen'}` : '', w ? `${w} ${w === 1 ? 'weicht' : 'weichen'} ab` : '', q ? `${q}× Nachschrift klären` : ''].filter(Boolean).join(' · ');
  }
  function kmNsVerknuepfen() { // Note stimmt schon und der Klausurmanager kennt sie als Nachschrift: nur noch verknüpfen
    const neu = [];
    for (const x of kmAbglAlle()) {
      if (!x.a) continue;
      for (const w of Object.values(S.device.kmStand || {}).filter(w => w.id === x.id)) for (const e of w.kinder) {
        if (e.s !== 'note' || !(e.ns || w.quelle !== w.id)) continue;
        const s = studentsOf(x.c.id).find(k => k.km === e.k), r = s && resultOf(x.a.id, s.id);
        // nsn = hier ausdrücklich mit „Nein“ beantwortet
        if (r && r.value != null && r.label === e.note && !r.ns && !r.nsn) neu.push([r.id, w.quelle]);
      }
    }
    if (neu.length) commit(d => { for (const [id, q] of neu) { const r = Object.assign({}, d.results[id], { ns: true, nsQ: q, updatedAt: now() }); delete r.nsq; d.results[id] = r; } });
  }
  function abglPanel(list, { offen = false } = {}) { // Hinweis unter Arbeiten/Klausuren und in der Arbeit
    return list.filter(x => x.rows.length || (offen && x.offen.length)).map(x => {
      const off = offen && x.offen.length ? `<p class="muted small">Im Klausurmanager noch ohne Note: ${x.offen.map(({ s, e }) => `${esc(s.name)} (${e.s === 'fehlt' ? 'hat gefehlt' : e.ns || e.war ? 'Nachschrift noch nicht bewertet' : 'noch nicht bewertet'})`).join(', ')}</p>` : '';
      if (!x.rows.length) return off;
      return `<section class="panel km-pend"><h2>${icon('bell')} ${abglText(x)}</h2>
        <p class="small"><strong>${esc(x.main.titel)}</strong> · ${fmtISO(x.main.datum, true)}<br>Im Klausurmanager korrigiert, hier noch nicht eingetragen: ${x.rows.slice(0, 6).map(r => esc(r.s.name)).join(', ')}${x.rows.length > 6 ? ` und ${x.rows.length - 6} weitere` : ''}</p>${off}
        <button type="button" class="btn primary" data-action="kmAbgl" data-id="${esc(x.id)}">Prüfen und übernehmen</button></section>`;
    }).join('');
  }
  async function kmAbglDialog(id) {
    const x = kmAbgl().find(y => y.id === id);
    if (!x) return toast('Hier fehlt nichts mehr.');
    const art = { fehlt: 'fehlt hier', nt: 'hier: nicht mitgeschrieben', frage: 'schon eingetragen' };
    // Nachschrift fragen, sobald es einen Anlass gibt – nicht, wenn noch die ganze Arbeit fehlt
    const fragt = r => !!x.a || r.e.ns || r.e.war;
    const vor = r => r.e.ns || r.e.war || r.art === 'nt' || r.art === 'frage' || !!(r.r && r.r.ns);
    const frage = x.rows.some(fragt);
    const res = await openModal({
      title: abglText(x),
      body: `<p><strong>${esc(x.main.titel)}</strong> · ${esc(clsLabel(x.c))} · ${fmtISO(x.main.datum, true)}</p>
        <p class="muted small">${frage ? 'Stammt die Note aus der Nachschrift? Bitte je Kind prüfen. ' : ''}Ohne Haken bleibt ein Kind, wie es ist.</p>
        <div class="abgl">${x.rows.map((r, i) => `<div class="abgl-row" data-i="${i}"><label class="abgl-kid"><input type="checkbox" checked><span><b>${esc(r.s.name)}</b><small>${r.art === 'anders' ? `hier: ${esc(r.r.label)}` : art[r.art]}</small></span></label>
          <span class="res-chip ${valCls(gridValue(r.e.note))}">${esc(r.e.note)}</span>
          ${fragt(r) ? `<div class="seg" role="group" aria-label="Nachschrift ${esc(r.s.name)}"><button type="button" data-ns="1" class="${vor(r) ? 'on' : ''}">Nachschrift</button><button type="button" data-ns="0" class="${vor(r) ? '' : 'on'}">regulär</button></div>` : ''}</div>`).join('')}</div>
        ${x.ohne.length ? `<p class="muted small">Ohne Kind im Kurs: ${esc(x.ohne.join(', '))} – Kurs → Zahnrad → „Aus Kürzel-Tabelle übernehmen“.</p>` : ''}`,
      mount: root => root.querySelectorAll('[data-ns]').forEach(b => b.addEventListener('click', () => b.parentNode.querySelectorAll('[data-ns]').forEach(y => y.classList.toggle('on', y === b)))),
      actions: [{ label: 'Später', value: null }, { label: 'Ignorieren', value: 'ign' }, {
        label: 'Übernehmen', cls: 'primary', run: root => {
          const w = [...root.querySelectorAll('.abgl-row')].filter(y => y.querySelector('input').checked)
            .map(y => ({ i: +y.dataset.i, ns: y.querySelector('[data-ns]') ? y.querySelector('[data-ns].on').dataset.ns === '1' : undefined }));
          return w.length ? w : false;
        }
      }]
    });
    if (!res) return;
    if (res === 'ign') {
      const ids = x.rows.filter(r => r.art !== 'frage').map(r => abglKey(x.id, r.s.id, r.e.note)), q = x.rows.filter(r => r.r && r.r.nsq).map(r => r.r.id);
      commit(d => {
        if (!d.prefs) d.prefs = {};
        d.prefs.kmabgl = { id: 'kmabgl', ids: [...new Set([...(d.prefs.kmabgl?.ids || []), ...ids])].slice(-400), updatedAt: now() };
        for (const k of q) { const r = Object.assign({}, d.results[k], { updatedAt: now() }); delete r.nsq; d.results[k] = r; }
      });
      return toast('Wird für diese Noten nicht mehr gemeldet');
    }
    kmAbglApply(x, res);
  }
  function kmAbglApply(x, wahl) {
    const t = now(), rows = wahl.map(w => Object.assign({ ns: w.ns }, { r: x.rows[w.i] }));
    const neu = rows.filter(w => w.r.art !== 'frage');
    if (neu.length) kmApply({
      id: x.id, quelle: x.id, titel: x.main.titel, kurs: x.main.kurs, fach: x.main.fach, datum: x.main.datum, stand: t, nachschrift: false, teil: true,
      ergebnisse: neu.map(w => Object.assign({ k: w.r.e.k, note: w.r.e.note, ns: !!(w.ns === undefined ? w.r.e.ns : w.ns) }, w.r.e.fokus ? { fokus: w.r.e.fokus } : {}))
    }, x.c);
    commit(d => {
      for (const w of rows) {
        const rid = (x.a ? x.a.id : 'km-' + x.id) + '|' + w.r.s.id, r = d.results[rid] && Object.assign({}, d.results[rid], { updatedAt: t });
        if (!r) continue;
        delete r.nsq; delete r.ns; delete r.nsQ; delete r.nsn;
        const ns = w.ns === undefined ? !!w.r.e.ns : w.ns;
        if (ns) Object.assign(r, { ns: true }, w.r.e.quelle ? { nsQ: w.r.e.quelle } : {}); else r.nsn = true;
        d.results[rid] = r;
      }
    });
    toast(neu.length ? `${plural(neu.length, 'Note', 'Noten')} übernommen` : 'Gespeichert');
    render();
    kmQuittung().catch(e => console.warn('Abgleich-Quittung:', e));
  }
  async function kmQuittung() { // Was steht hier? Nur Kürzel und Note, lesbar nur für den Klausurmanager mit seinem Sync-Schlüssel
    const rk = S.device?.kmRk;
    if (!rk || !S.data || !ghReady()) return;
    const ign = S.data.prefs?.kmabgl?.ids || [], arbeiten = {};
    for (const a of live(S.data.assessments).filter(a => a.km && !kmIsTest(a.km))) {
      const kinder = {};
      for (const s of studentsOf(a.classId)) {
        if (!s.km) continue;
        const r = resultOf(a.id, s.id), p = `${a.km}|${s.id}|`, i = ign.filter(k => k.startsWith(p)).pop();
        if (i) kinder[s.km] = i.slice(p.length); else if (r) kinder[s.km] = r.value == null ? 'nt' : r.label; else kinder[s.km] = '';
      }
      arbeiten[a.km] = kinder;
    }
    const weg = Object.values(S.data.assessments).filter(a => a.deleted && /^km-/.test(a.id)).map(a => a.id.slice(3)).sort();
    const key = JSON.stringify([rk, arbeiten, weg]);
    if (S.device.abglLast === key) return;
    const k = await crypto.subtle.importKey('raw', b64ToBytes(rk), 'AES-GCM', false, ['encrypt']), iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, utf8(JSON.stringify({ format: 'nh-abgleich', v: 1, stand: now(), arbeiten, weg }))));
    await GH.putText(S.device.gh, 'ausgang/abgleich.json', JSON.stringify({ iv: bytesToB64(iv), ct: bytesToB64(ct) }), 'Notenheft: Abgleich mit dem Klausurmanager');
    S.device.abglLast = key; persistLocal();
  }
  async function kmShowCode() {
    if (!ghReady()) return toast('Bitte zuerst die Synchronisierung über GitHub einrichten (Mehr → Synchronisierung).', { error: true, ms: 6000 });
    const k = await kmEnsureKey();
    const g = S.device.gh;
    const code = 'KM1.' + b64url(utf8(JSON.stringify({ v: 1, owner: g.owner, repo: g.repo, pub: k.pub })));
    await openModal({
      title: 'Verbindungscode für den Klausurmanager',
      body: `<p>Diesen Code einmal am PC an den Klausurmanager geben. Danach kommen die Noten jeder ausgewerteten Klausur automatisch unter <strong>Kurs → Arbeiten/Klausuren</strong> an.</p>
        <p class="muted small">Der Code ist kein Geheimnis: Er enthält nur deinen GitHub-Namen, den Namen des privaten Daten-Repos und ein „offenes Schloss“ (öffentlicher Schlüssel). Damit kann der Klausurmanager Noten nur verschlüsseln, nicht lesen. Dein Passwort und dein Token sind nicht enthalten.</p>
        <textarea class="code" readonly rows="5">${code}</textarea>`,
      actions: [{ label: 'Schließen', value: null }, {
        label: 'Kopieren', cls: 'primary', run: async root => {
          try { await navigator.clipboard.writeText(code); toast('Code kopiert'); }
          catch { root.querySelector('textarea').select(); toast('Bitte markierten Code kopieren', { error: true }); }
          return false;
        }
      }]
    });
  }
  async function kmImportText(text) {
    try {
      const raw = String(text || '').trim();
      const obj = await kmDecrypt(JSON.parse(raw.slice(raw.indexOf('{'))));
      if (obj && obj.format === 'km-kalender') { const c = kmCalCheck(obj); kmCalReport(kmCalApply(c), c, true); persistLocal(); render(); return true; }
      if (obj && obj.format === 'km-stundenplan') { const c = kmPlanCheck(obj); S.device.planLast = c; persistLocal(); await kmPlanAsk(c); return true; }
      if (obj && obj.format === 'km-reihenfolge') { kmOrderReport(kmOrderApply(kmOrderCheck(obj)), true); persistLocal(); render(); return true; }
      const p = kmCheck(obj);
      const r = kmProcess(p);
      persistLocal();
      kmReport(r, p);
      render();
      return true;
    } catch (e) { toast(e instanceof SyntaxError ? 'Das ist kein Ergebnis aus dem Klausurmanager.' : e.message, { error: true, ms: 6000 }); return false; }
  }
  async function kmImportFile(file) { if (file) await kmImportText(await file.text()); }
  // „An Notenheft senden“ in der Korrektur-App kopiert das verschlüsselte Ergebnis – hier einfügen
  async function kmPasteDialog() {
    if (!kmKey()) return toast('Erst unter Mehr → Klausurmanager den Verbindungscode erstellen.', { error: true });
    const text = await openModal({
      title: 'Ergebnis aus der Korrektur-App einfügen', autofocus: true,
      body: `<p class="muted small">In der Korrektur-App „An Notenheft senden“ tippen, dann hier einfügen. Der Text ist verschlüsselt und enthält nur Kürzel, Noten und Fokusschwerpunkte.</p>
        <button type="button" class="btn small" id="m-clip">${icon('copy')} Aus der Zwischenablage holen</button>
        <textarea id="m-km" class="code" rows="5" placeholder="{&quot;format&quot;:&quot;notenheft-km&quot; …" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea>`,
      mount: root => root.querySelector('#m-clip').addEventListener('click', async () => {
        try { root.querySelector('#m-km').value = await navigator.clipboard.readText(); } catch { toast('Bitte lange in das Feld tippen und „Einsetzen“ wählen.', { ms: 5000 }); }
      }),
      actions: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', cls: 'primary', run: root => root.querySelector('#m-km').value.trim() || false }]
    });
    if (text) await kmImportText(text);
  }
  /* ---------- Kalender aus dem Klausurmanager: Outlook-Schulkonto, Google (privat), WebUntis ---------- */
  const CAL_DT = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;
  /* ---------- Geänderte Kürzel (vom PC: Kürzel-Tabelle stündlich verglichen) ----------
     Das Kind bleibt dasselbe, nur sein Kürzel wechselt. Das alte bleibt als kmAlt gemerkt, damit auch Noten ankommen,
     die noch unter dem alten Kürzel unterwegs sind. Mehrfach anwenden (zweites Gerät) ändert nichts. */
  function kmKinder(cid) { // Kürzel → Kind; alte Kürzel nur, wenn sie inzwischen niemand anderes hat
    const sts = studentsOf(cid).filter(s => s.km), m = new Map(sts.map(s => [s.km, s]));
    for (const s of sts) for (const k of s.kmAlt || []) if (!m.has(k)) m.set(k, s);
    return m;
  }
  const kmKzNeu = (s, km) => { // neues Kürzel samt Merkern für Nachricht und Zuordnung
    const alt = [...new Set([...(s.kmAlt || []), s.km])].filter(k => k && k !== km).slice(-5);
    return Object.assign({}, s, { km, kmAlt: alt, kmNeu: { alt: s.km, am: now() }, updatedAt: now() });
  };
  function kmKzCheck(p) {
    if (!Array.isArray(p.wechsel) || !p.blaetter) throw new Error('Die Kürzel-Datei ist unvollständig.');
    const kz = x => typeof x === 'string' && x.trim() && x.length <= 20;
    return {
      kuerzelWechsel: true, blaetter: p.blaetter,
      wechsel: p.wechsel.filter(w => w && kz(w.alt) && kz(w.neu) && typeof w.blatt === 'string').slice(-200)
        .map(w => ({ blatt: w.blatt, alt: w.alt.trim(), neu: w.neu.trim(), am: Number(w.am) || 0, pruefen: !!w.pruefen })).sort((a, b) => a.am - b.am)
    };
  }
  function kmKzApply(p) {
    const neu = [], tausch = [];
    commit(d => {
      for (const c of classesSorted()) {
        const bn = kursBlatt(c, Object.keys(p.blaetter)), ws = p.wechsel.filter(w => w.blatt === bn);
        if (!ws.length) continue;
        const mit = studentsOf(c.id).filter(s => s.km), bekannt = new Set([...(p.blaetter[bn] || []), ...ws.map(w => w.alt)]);
        if (!mit.length || mit.filter(s => bekannt.has(s.km)).length * 2 < mit.length) continue; // anderer Kurs mit ähnlichem Namen
        for (const w of ws) {
          const sts = studentsOf(c.id), s = sts.find(x => x.km === w.alt);
          if (w.pruefen) { if (s && now() - w.am < 14 * 864e5) tausch.push({ c, w }); continue; }
          if (!s || sts.some(x => x.km === w.neu)) continue;
          d.students[s.id] = kmKzNeu(s, w.neu);
          neu.push({ c, s: d.students[s.id], w });
        }
      }
    });
    return { neu, tausch };
  }
  function kmKzReport(r) {
    if (r.neu.length === 1) { const x = r.neu[0]; toast(`Kürzel geändert: ${x.w.alt} → ${x.w.neu}${hasLocalName(x.s) ? ` (${x.s.name})` : ''}, ${clsLabel(x.c)}`, { ms: 8000 }); }
    else if (r.neu.length) toast(`${r.neu.length} Kürzel geändert und angepasst – Einzelheiten im Cockpit.`, { ms: 8000 });
    if (r.tausch.length) toast(`Kürzel nicht angepasst: ${r.tausch.map(x => `${x.w.alt} → ${x.w.neu}`).join(', ')} (${clsLabel(r.tausch[0].c)}). Das Kürzel gehörte vorher einem anderen Kind – bitte über Kurs → Zahnrad → „Aus Kürzel-Tabelle übernehmen“ prüfen.`, { ms: 12000 });
  }
  const kmKzOffen = () => live(S.data.students).filter(s => s.kmNeu && S.data.classes[s.classId] && !S.data.classes[s.classId].deleted);
  /* ---------- Reihenfolge der Kinder aus der Kürzel-Tabelle (vom PC, nur Kürzel) ---------- */
  function kmOrderCheck(p) {
    if (!p || p.format !== 'km-reihenfolge' || !Array.isArray(p.kurse)) throw new Error('Die Reihenfolge-Datei ist unvollständig.');
    return {
      reihenfolge: true, stand: Number(p.stand) || now(),
      kurse: p.kurse.filter(k => k && Array.isArray(k.kuerzel)).slice(0, 200).map(k => ({
        blatt: String(k.blatt || '').slice(0, 40),
        kuerzel: k.kuerzel.filter(x => typeof x === 'string' && x.trim()).slice(0, 200).map(x => x.trim().slice(0, 20))
      })).filter(k => k.kuerzel.length)
    };
  }
  // Je Kurs das Tabellenblatt mit den meisten passenden Kürzeln; Platz = Zeile im Blatt
  function kmOrderApply(p) {
    let kurse = 0, ohne = 0;
    commit(d => {
      for (const c of classesSorted()) {
        const sts = studentsOf(c.id), mit = sts.filter(s => s.km);
        ohne += sts.length - mit.length;
        if (!mit.length) continue;
        let best = null, bn = 0;
        for (const k of p.kurse) {
          const n = mit.filter(s => k.kuerzel.includes(s.km)).length;
          if (n > bn || (n === bn && n && normKurs(k.blatt) === normKurs(c.name))) { best = k; bn = n; }
        }
        if (!best) continue;
        let ch = false;
        for (const s of sts) {
          const i = s.km ? best.kuerzel.indexOf(s.km) : -1, pos = i >= 0 ? i + 1 : undefined;
          if (s.pos === pos) continue;
          const neu = Object.assign({}, d.students[s.id], { updatedAt: now() });
          if (pos) neu.pos = pos; else delete neu.pos;
          d.students[s.id] = neu; ch = true;
        }
        if (ch) kurse++;
      }
    });
    return { kurse, ohne };
  }
  function kmOrderReport(r, manuell) {
    if (r.kurse) toast(`Reihenfolge wie in der Kürzel-Tabelle: ${plural(r.kurse, 'Kurs', 'Kurse')} neu sortiert${r.ohne ? ` · ${plural(r.ohne, 'Kind', 'Kinder')} ohne Kürzel (Kurs → Zahnrad → „Aus Kürzel-Tabelle übernehmen“)` : ''}`, { ms: 6000 });
    else if (manuell) toast('Reihenfolge war schon aktuell');
  }
  /* ---------- Neuer Stundenplan „gültig ab“ (z. B. von Claude aus einem Untis-Screenshot) ----------
     Wie beim Import der Ganzjahresplanung: Bis zum Vortag gilt der alte Plan weiter, ab „ab“ der neue.
     Mehrfach anwenden (zweites Gerät) ändert nichts. */
  function kmPlanCheck(p) {
    if (!p || p.format !== 'km-stundenplan' || !/^\d{4}-\d{2}-\d{2}$/.test(p.ab || '') || !Array.isArray(p.kurse)) throw new Error('Die Stundenplan-Datei ist unvollständig.');
    return {
      stundenplan: true, ab: p.ab, stand: Number(p.stand) || now(), ende: p.ende !== false,
      kurse: p.kurse.filter(k => k && typeof k.kurs === 'string' && Array.isArray(k.stunden)).slice(0, 60).map(k => ({
        kurs: k.kurs.trim().slice(0, 40), fach: String(k.fach || '').trim().slice(0, 40), anlegen: !!k.anlegen, raum: String(k.raum || '').trim().slice(0, 20),
        slots: k.stunden.map(s => ({ wd: +s.tag, from: +s.von, to: +(s.bis ?? s.von), room: String(s.raum ?? k.raum ?? '').trim().slice(0, 20) }))
          .filter(s => s.wd >= 1 && s.wd <= 5 && s.from >= 1 && s.to >= s.from && s.to <= 14)
      }))
    };
  }
  // Kurs-Vorschlag zum Plan-Eintrag: Klasse („06c“ = „6c“ = „06c E“) und Fach (voller Name, Abkürzung oder Anfangsbuchstabe).
  // Nur ein Vorschlag – zugeordnet wird erst, wenn du im Fenster „Neuer Stundenplan“ bestätigst.
  const kmPlanAuto = c => /^sp-/.test(c.id); // von 7.5.9/7.5.10 angelegt
  const kmPlanHatDaten = cid => ['students', 'entries', 'assessments', 'obs', 'overrides'].some(m => live(S.data[m]).some(x => x.classId === cid));
  const kmPlanKinder = cid => live(S.data.students).filter(x => x.classId === cid).length;
  const spNorm = normKurs;
  function kmPlanGuess(k) {
    const kt = spNorm(k.kurs), kf = spNorm(k.fach), fl = kf.charAt(0);
    if (!kt) return null;
    const nameOk = c => { const n = spNorm(c.name); return n === kt || (n.startsWith(kt) && !/^\d/.test(n.slice(kt.length))); }; // „6c“, „6ce“, „q1lk“ – nicht „6c“ für „16c“ oder „q1“ für „q12“
    const fachVoll = c => { const a = spNorm(c.subject); return !!(a && kf) && (a === kf || a.startsWith(kf) || kf.startsWith(a)); };
    const fachOk = c => fachVoll(c) || (!!fl && (spNorm(c.subject).charAt(0) === fl || (!spNorm(c.subject) && spNorm(c.name).slice(kt.length).charAt(0) === fl)));
    const cs = classesSorted().filter(c => nameOk(c) && fachOk(c));
    cs.sort((x, y) => (fachVoll(y) - fachVoll(x)) || (kmPlanAuto(x) - kmPlanAuto(y)) || (kmPlanKinder(y.id) - kmPlanKinder(x.id)));
    return cs[0] || null;
  }
  const kmPlanDone = p => { const r = S.data.prefs?.['sp-' + p.ab]; return r && !r.deleted && (r.stand || 0) >= p.stand ? r : null; };
  const kmPlanZeiten = k => k.slots.map(x => `${WD[x.wd - 1]} ${x.from === x.to ? x.from : x.from + '–' + x.to}`).join(', ');
  // Fenster: jede Zeile des neuen Plans einem Kurs zuordnen (vorgewählt), dann übernehmen
  async function kmPlanAsk(p) {
    if (!p) return;
    const done = kmPlanDone(p), cs = classesSorted();
    const opts = sel => `<option value="">– nicht übernehmen –</option>` + cs.map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(clsLabel(c))}${kmPlanKinder(c.id) ? ` (${plural(kmPlanKinder(c.id), 'Kind', 'Kinder')})` : ' (ohne Kinder)'}</option>`).join('');
    const pre = p.kurse.map((k, i) => { const m = done?.map?.[i]; if (m !== undefined) return S.data.classes[m] && !S.data.classes[m].deleted ? m : ''; const g = kmPlanGuess(k); return g ? g.id : ''; });
    const map = await openModal({
      title: `Neuer Stundenplan ab ${fmtISO(p.ab)}`,
      body: `<p class="muted small">Bitte prüfen, welcher Kurs zu welcher Zeile gehört. Bis ${fmtISO(addDaysISO(p.ab, -1))} gilt der alte Plan weiter. Kurse, die hier nicht ausgewählt sind, behalten ihren bisherigen Stundenplan.</p>
        ${p.kurse.map((k, i) => `<label class="field"><span><strong>${esc(k.kurs)} ${esc(k.fach)}</strong> · ${esc(kmPlanZeiten(k))}${k.raum ? ' · ' + esc(k.raum) : ''}</span><select id="sp-${i}">${opts(pre[i])}</select></label>`).join('')}`,
      actions: [{ label: 'Später', value: null }, { label: 'Übernehmen', cls: 'primary', run: root => p.kurse.map((k, i) => root.querySelector('#sp-' + i).value) }]
    });
    if (!map) return;
    kmPlanReport(kmPlanApply(p, map), p);
    persistLocal(); render();
  }
  function kmPlanApply(p, map) {
    const vf = p.ab, dayBefore = addDaysISO(vf, -1), r = { kurse: [], ohne: [], entfernt: [], offen: [] };
    const ziel = new Map(), raum = new Map();
    p.kurse.forEach((k, i) => {
      const c = map[i] && S.data.classes[map[i]];
      if (!c || c.deleted) { r.ohne.push(`${k.kurs} ${k.fach}`.trim()); return; }
      ziel.set(c.id, (ziel.get(c.id) || []).concat(k.slots.map(s => Object.assign({}, s, { validFrom: vf }))));
      if (k.raum && !raum.has(c.id)) raum.set(c.id, k.raum);
      if (!r.kurse.includes(c)) r.kurse.push(c);
    });
    // leere Doppelkurse aus 7.5.9/7.5.10, die nicht ausgewählt wurden, wieder entfernen
    const weg = live(S.data.classes).filter(c => kmPlanAuto(c) && !ziel.has(c.id) && !kmPlanHatDaten(c.id));
    const plan = c => (c.slots || []).filter(x => !x.validFrom || x.validFrom < vf).map(x => (!x.validTo || x.validTo > dayBefore) ? Object.assign({}, x, { validTo: dayBefore }) : x).concat(ziel.get(c.id) || []);
    // nicht ausgewählte Kurse: alter Plan bleibt (ein früher hier zum Vortag beendeter Plan wird wieder geöffnet, neue Stunden ab dem Datum entfernt)
    const bleibt = c => (c.slots || []).filter(x => x.validFrom !== vf).map(x => { if (x.validTo !== dayBefore) return x; const y = Object.assign({}, x); delete y.validTo; return y; });
    const neu = new Map();
    for (const c of live(S.data.classes)) {
      if (weg.includes(c)) continue;
      const sl = ziel.has(c.id) ? plan(c) : bleibt(c);
      if (JSON.stringify(sl) !== JSON.stringify(c.slots || [])) { neu.set(c.id, sl); if (!ziel.has(c.id)) r.offen.push(c); }
    }
    r.entfernt = weg;
    commit(d => {
      const t = now();
      for (const [id, slots] of neu) d.classes[id] = Object.assign({}, d.classes[id], { slots }, raum.has(id) ? { room: raum.get(id) } : {}, { updatedAt: t });
      for (const c of weg) d.classes[c.id] = { id: c.id, deleted: true, updatedAt: t };
      if (!d.prefs) d.prefs = {};
      d.prefs['sp-' + p.ab] = { id: 'sp-' + p.ab, stand: p.stand, map: map.slice(), updatedAt: t };
    });
    untisCache = null;
    return r;
  }
  function kmPlanReport(r, p) {
    let msg = `Stundenplan ab ${fmtISO(p.ab)} übernommen: ${r.kurse.map(clsLabel).join(', ') || 'kein Kurs'}`;
    if (r.ohne.length) msg += ` · nicht übernommen: ${r.ohne.join(', ')}`;
    if (r.entfernt.length) msg += ` · leere Doppelkurse entfernt: ${r.entfernt.map(clsLabel).join(', ')}`;
    toast(msg, { ms: 9000 });
  }
  function kmPlanReceived(p) { // aus dem Eingang: merken und – falls noch nicht bestätigt – zum Zuordnen fragen
    S.device.planLast = p; persistLocal();
    if (kmPlanDone(p)) return;
    if ($('#modal-root')?.innerHTML) return toast(`Neuer Stundenplan ab ${fmtISO(p.ab)} – unter Plan „Kurse zuordnen“ antippen.`, { ms: 7000 });
    kmPlanAsk(p);
  }
  function kmCalCheck(p) {
    if (!p || p.format !== 'km-kalender' || !/^[a-z0-9_-]{1,30}$/.test(p.quelle || '') || !['schule', 'privat', 'gemeinsam', 'untis'].includes(p.art) || !Array.isArray(p.termine))
      throw new Error('Die Kalenderdatei ist unvollständig.');
    return {
      kalender: true, quelle: p.quelle, name: String(p.name || p.quelle).slice(0, 40), art: p.art, stand: Number(p.stand) || now(),
      termine: p.termine.filter(t => t && CAL_DT.test(t.start || '') && CAL_DT.test(t.ende || t.start)).slice(0, 5000).map(t => ({
        id: String(t.id || '').slice(0, 40), start: t.start, ende: t.ende || t.start, ganztags: !!t.ganztags,
        titel: String(t.titel || '').slice(0, 120), ort: String(t.ort || '').slice(0, 80), entfall: !!t.entfall, aenderung: !!t.aenderung, info: String(t.info || '').slice(0, 500) }))
    };
  }
  // Mehrarbeit: jede neue Untis-Stunde (Vertretung oder zusätzliche Stunde) ab November dauerhaft merken
  // Nebenaufsicht: Untis-Stunde zeitgleich mit eigenem Unterricht, der stattfindet (oder ausdrücklich „Aufsicht“) –
  // keine zusätzliche Unterrichtsstunde, zählt nicht als Mehrarbeit
  function isNebenaufsicht(date, x) {
    if (/aufsicht|mitbetreu/i.test(`${x.fach || ''} ${x.titel || ''}`)) return true;
    return planLessonsOn(date).some(l => !l.cancelled && !l.away && l.start && x.start && overlapMin(l.start, l.end, x.start, x.end) > 0);
  }
  function maSync(d, termine, stand) {
    if (!d.mehrarbeit) d.mehrarbeit = {};
    untisCache = null;
    const heute = todayISO(), ds = [...new Set(termine.filter(t => !t.ganztags).map(t => t.start.slice(0, 10)))].sort(), bis = ds[ds.length - 1] || '';
    const da = new Set();
    for (const date of ds) {
      if (date < MA_START) continue;
      const u = untisDay(date);
      for (const x of u.fremd.concat(u.eigen)) {
        const id = 'ma-' + x.id; let prev = d.mehrarbeit[id];
        da.add(id);
        if (prev && prev.deleted && !prev.revoked) continue; // vom Nutzer gelöscht: nicht wiederholen
        const neu = { date, from: x.from, to: x.to, start: x.start, end: x.end, fach: x.fach, klassen: x.klassen.join(', '), ort: x.ort || '', ber: x.ber, classId: x.cls ? x.cls.id : null };
        const neben = isNebenaufsicht(date, x);
        if (prev && !prev.deleted && prev.neben === undefined) { // einmal prüfen; danach entscheidet der Haken
          d.mehrarbeit[id] = prev = Object.assign({}, prev, { neben }, neben ? { zaehlt: false } : {}, { updatedAt: stand });
        }
        if (prev && !prev.deleted) {
          if (prev.edited) continue;
          if (Object.keys(neu).every(k => String(prev[k] ?? '') === String(neu[k] ?? ''))) continue;
          d.mehrarbeit[id] = Object.assign({}, prev, neu, { updatedAt: stand });
        } else d.mehrarbeit[id] = Object.assign({ id, quelle: 'untis', fuer: '', zaehlt: !neben, neben, createdAt: stand }, neu, { updatedAt: stand });
      }
    }
    // in Untis wieder verschwunden (und noch nicht gehalten) → entfernen
    for (const m of Object.values(d.mehrarbeit)) {
      if (m.deleted || m.quelle !== 'untis' || da.has(m.id) || m.date < heute || m.date > bis || m.edited) continue;
      d.mehrarbeit[m.id] = Object.assign({}, m, { deleted: true, revoked: true, updatedAt: stand });
    }
    untisCache = null;
  }
  // WebUntis auswerten: wöchentliche Stunden merken, Ausfälle eintragen bzw. zurücknehmen, Mehrarbeit speichern
  function untisAuswerten(d, cal, stand, old = cal) {
    const termine = cal.termine || [];
    const alt = addDaysISO(todayISO(), -120), regel = {};
    for (const [k, v] of Object.entries(old?.regel || {})) if (v >= alt) regel[k] = v;
    for (const [k, v] of untisRegelKeys(termine)) if (!regel[k] || regel[k] < v) regel[k] = v;
    cal.regel = regel;
    untisCache = null;
    // Ausfall: in Untis entfallen, einmalig fehlend oder von einer anderen Lehrkraft gehalten (z. B. weil ich krank bin)
    const me = untisMe(termine), aktiv = new Set();
    let aus = 0;
    const kandidaten = termine.filter(x => x.entfall && !x.ganztags).concat(untisFehlend(termine))
      .concat(termine.filter(x => !x.ganztags && !x.entfall && untisNichtIch(x, me)).map(x => ({ ...x, durch: untisInfo(x).lehrer })));
    for (const t of kandidaten) {
      const date = t.start.slice(0, 10), time = t.start.slice(11, 16), endT = (t.ende || t.start).slice(11, 16);
      const own = t.durch ? untisOwn(untisToks(t.titel + ' ' + untisInfo(t).klassen.join(' '))) : null;
      const pr = periodRange(time, endT, date), jeKurs = new Map();
      for (const l of planLessonsOn(date).filter(x => !x.away && overlapMin(x.start, x.end, time, endT) > 0 && (!own || own.some(c => c.id === x.cls.id)))) {
        const a = pr ? Math.max(l.from, pr[0]) : l.from, b = pr ? Math.min(l.to, pr[1]) : l.to;
        const f = a <= b ? a : l.from, z = a <= b ? b : l.to, x = jeKurs.get(l.cls.id);
        jeKurs.set(l.cls.id, x ? { from: Math.min(x.from, f), to: Math.max(x.to, z) } : { from: f, to: z });
      }
      for (const [cid, std] of jeKurs) {
        const id = 'untis-' + t.id + '-' + cid, prev = d.events[id];
        aktiv.add(id);
        const note = t.durch ? (t.durch.length ? `Vertretung durch ${t.durch.join(', ')} (WebUntis)` : 'Entfall laut WebUntis (ohne Lehrkraft)') : 'Entfall laut WebUntis';
        if (prev && prev.deleted && !prev.revoked) continue; // vom Nutzer gelöscht
        if (prev && !prev.deleted && !prev.revoked) { // schon eingetragen: Stunden nachführen (auch ältere Einträge ohne Stundenangabe)
          if (prev.from !== std.from || prev.to !== std.to) d.events[id] = Object.assign({}, prev, std, { updatedAt: Math.max(stand, prev.updatedAt || 0) });
          continue;
        }
        d.events[id] = { id, type: 'ausfall', kind: null, classId: cid, date, from: std.from, to: std.to, note, untis: true, updatedAt: stand };
        aus++;
      }
    }
    // Entfall in Untis zurückgenommen → automatisch eingetragenen Ausfall wieder entfernen
    const ds = termine.map(t => t.start.slice(0, 10)).sort(), bis = ds[ds.length - 1] || '', heute = todayISO();
    for (const e of Object.values(d.events)) {
      if (e.deleted || !String(e.id).startsWith('untis-') || !(e.untis || e.note === 'Entfall laut WebUntis') || aktiv.has(e.id) || e.date < heute || e.date > bis) continue;
      d.events[e.id] = Object.assign({}, e, { deleted: true, revoked: true, updatedAt: stand });
    }
    maSync(d, termine, stand);
    cal.ausgewertet = APP_VERSION + '|' + todayISO();
    return aus;
  }
  function untisNeuAuswerten() { // nach einem App-Update bzw. einmal am Tag, auch ohne neue Untis-Datei
    const cal = untisCals()[0];
    if (!cal || cal.ausgewertet === APP_VERSION + '|' + todayISO()) return;
    let aus = 0;
    commit(d => { const c = Object.assign({}, d.calendars[cal.id]); d.calendars[cal.id] = c; aus = untisAuswerten(d, c, now()); });
    if (aus) toast(`WebUntis: ${plural(aus, 'Ausfall', 'Ausfälle')} eingetragen`, { ms: 5000 });
  }
  function kmCalApply(p) {
    const old = S.data.calendars[p.quelle];
    if (old && !old.deleted && (old.updatedAt || 0) >= p.stand) return { n: 0, aus: 0 };
    let aus = 0;
    commit(d => {
      const cal = { id: p.quelle, name: p.name, art: p.art, stand: p.stand, termine: p.termine, updatedAt: p.stand };
      d.calendars[p.quelle] = cal;
      if (p.art !== 'untis') return;
      aus = untisAuswerten(d, cal, p.stand, old);
    });
    return { n: p.termine.length, aus };
  }
  function kmCalReport(r, p, loud = false) {
    if (r.aus) toast(`WebUntis: ${plural(r.aus, 'Ausfall', 'Ausfälle')} eingetragen`, { ms: 5000 });
    else if (loud) toast(`${p.name}: ${plural(r.n, 'Termin', 'Termine')} übernommen`);
  }
  const calTime = t => t.ganztags ? 'ganztägig' : t.start.slice(11, 16);
  const CAL_HIDE_DEFAULT = ['Offene Sprechstunde Fr. Kretschmann-Dulisch'];
  const normT = x => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const calHidden = t => { const list = (S.data.prefs?.calhide?.titles || CAL_HIDE_DEFAULT).map(normT); const n = normT(t.titel); return list.some(h => h && n.startsWith(h)); };
  // Termin vorbei? – seit etwa einer Stunde beendet (ganztägige: ab dem Folgetag)
  const calDone = t => t.ganztags ? t.ende.slice(0, 10) < todayISO() : new Date(t.ende).getTime() < now() - 3600000;
  function calItemsOn(iso, { alle = false } = {}) { // Kalendertermine eines Tages; WebUntis nur Vertretungen (Stunden, die nicht im eigenen Plan stehen)
    const out = [];
    for (const c of live(S.data.calendars)) for (const t of c.termine || []) {
      if (iso < t.start.slice(0, 10) || iso > t.ende.slice(0, 10)) continue;
      if (!alle && calDone(t)) continue;
      if (c.art === 'untis') { // Untis-Stunden stehen im Stundenplan; hier nur, was sich keiner Stunde zuordnen lässt
        if (t.entfall || t.ganztags) continue;
        const u = untisDay(t.start.slice(0, 10));
        if (u.handled.has(t.id) || freeReason(t.start.slice(0, 10)) && !t.aenderung) continue;
      }
      if (calHidden(t)) continue;
      out.push(Object.assign({}, t, { art: c.art === 'privat' || c.art === 'gemeinsam' ? 'privat' : 'schule', untis: c.art === 'untis', gemeinsam: c.art === 'gemeinsam', calId: c.id }, c.art === 'untis' && !t.titel ? { titel: 'Aufsicht' } : {}));
    }
    return out.sort((a, b) => (a.ganztags ? '0' : '1' + a.start).localeCompare(b.ganztags ? '0' : '1' + b.start));
  }
  const relTag = iso => { const n = diffDays(todayISO(), iso); return n === 0 ? 'heute' : n === 1 ? 'morgen' : `in ${n} T.`; };
  // Privat = eigener Google-Kalender, Gemeinsam = gemeinsamer Familienkalender (beide unter „Privat“ einsortiert)
  const calArtLabel = t => t.gemeinsam ? 'Gemeinsam' : t.art === 'privat' ? 'Privat' : t.untis ? 'WebUntis' : 'Schulkalender';
  const calLi = t => `<li class="cal-li ${t.art}${t.gemeinsam ? ' gemeinsam' : ''}"><i class="cal-dot"></i><span><b>${calTime(t)}</b> ${t.untis ? 'Untis: ' : ''}${esc(t.titel || 'Termin')}${t.ort ? ` <small class="muted">· ${esc(t.ort)}</small>` : ''}</span></li>`;
  function calRow(t, iso, why = '') {
    const von = t.ganztags ? 'ganztägig' : `${t.start.slice(11, 16)}–${t.ende.slice(11, 16)} Uhr`;
    const tage = t.start.slice(0, 10) !== t.ende.slice(0, 10) ? ` · bis ${fmtISO(t.ende.slice(0, 10), true)}` : '';
    return `<details class="cal-det ${t.art}${t.gemeinsam ? ' gemeinsam' : ''}"><summary class="ev-row cal-row ${t.art}${t.gemeinsam ? ' gemeinsam' : ''}">${picto('termin')}<span class="ev-date"><b>${WD[wdOf(iso)]}</b>${fmtISO(iso)}</span><span class="ev-main"><strong>${t.untis ? 'WebUntis: ' : ''}${esc(t.titel || 'Termin')}${calRemOf(t.id) ? ` <span class="cal-bell" title="Erinnerung gesetzt">${icon('bell')}</span>` : ''}</strong><small>${calTime(t)}${t.ort ? ' · ' + esc(t.ort) : ''} · ${calArtLabel(t)}</small></span>${why ? `<span class="ev-right"><b>${relTag(iso)}</b><small>${esc(why)}</small></span>` : ''}</summary>
      <div class="cal-more"><p><b>${von}</b>${tage}</p>${t.ort ? `<p>Ort: ${esc(t.ort)}</p>` : ''}${t.info ? `<p class="cal-info">${esc(t.info)}</p>` : ''}
        <p class="muted small">${t.gemeinsam ? 'Gemeinsamer Kalender (Google)' : t.art === 'privat' ? 'Privater Kalender (Google)' : t.untis ? 'WebUntis' : 'Schulkalender (Outlook)'}</p>
        ${isIOS() ? `<a class="btn small" href="calshow:${Math.floor(new Date(t.ganztags ? t.start.slice(0, 10) + 'T08:00' : t.start).getTime() / 1000) - 978307200}">${icon('cal')} Im iOS-Kalender öffnen</a>` : ''}
        ${t.calId ? `<button type="button" class="btn small" data-action="calRem" data-cal="${esc(t.calId)}" data-tid="${esc(t.id)}">${icon('bell')} ${calRemOf(t.id) ? 'Erinnerung: ' + esc(calRemOf(t.id).codes.map(c => remLabel(c, !t.ganztags)).join(', ')) : 'Erinnerung'}</button>` : ''}
        ${t.calId ? `<button type="button" class="btn small" data-action="wvCal" data-cal="${esc(t.calId)}" data-tid="${esc(t.id)}">${icon('bell')} ${S.data.wiedervorlagen['wv-c-' + t.id] && !S.data.wiedervorlagen['wv-c-' + t.id].deleted && !S.data.wiedervorlagen['wv-c-' + t.id].erledigt ? `Wiedervorlage am ${fmtISO(S.data.wiedervorlagen['wv-c-' + t.id].am)}` : 'Auf Wiedervorlage legen'}</button>` : ''}
        <button type="button" class="btn small ghost" data-action="calHide" data-t="${esc(t.titel || '')}">Solche Termine nie mehr anzeigen</button></div></details>`;
  }
  async function ewhCatalogRefresh() { // Katalog der Korrektur-App (öffentliches Repo ewh): welche Klausuren sind fertig korrigiert?
    if (!ghReady()) return;
    const c = S.device.ewhCat;
    if (c && now() - c.at < 6 * 3600000) return;
    const g = S.device.gh;
    const r = await GH.req(g, `${GH.base}/repos/${encodeURIComponent(g.owner)}/ewh/contents/klausuren/index.json`, { headers: { Accept: 'application/vnd.github.raw+json' } });
    if (!r.ok) return;
    const j = await r.json();
    S.device.ewhCat = { at: now(), list: (j.klausuren || []).filter(e => e.status === 'fertig' && e.id && !/^ewh-notentest-/.test(e.id)).map(e => ({ id: e.id, titel: String(e.titel || e.id).slice(0, 80), kurs: String(e.kurs || ''), fertig: String(e.fertig_am || ''), ns: !!e.nachschrift_von })) };
    persistLocal();
  }
  function kmMissingResults() {
    const t = todayISO(), ign = S.data.prefs?.kmignore?.ids || [], abgl = new Set(kmAbgl().map(x => x.id));
    return (S.device.ewhCat?.list || []).filter(e => {
      if (e.ns || ign.includes(e.id)) return false;
      const m = e.fertig.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
      if (!m || diffDays(`${m[3]}-${pad(+m[2])}-${pad(+m[1])}`, t) < 1) return false;
      const a = S.data.assessments['km-' + e.id];
      if (abgl.has(e.id)) return false;
      return !(a && !a.deleted) && !kmPendingList().some(p => p.id === e.id);
    });
  }
  async function kmAskDialog(id) {
    const e = kmMissingResults().find(x => x.id === id);
    if (!e) return;
    const v = await openModal({
      title: 'Noten fehlen noch',
      body: `<p><strong>${esc(e.titel)}</strong> (${esc(e.kurs)}) ist seit ${esc(e.fertig)} fertig korrigiert, aber im Notenheft sind noch keine Noten angekommen.</p>
        <p class="muted small">Entweder am PC die Auswertung laufen lassen („Auswertung liegt vor“) – die Noten kommen dann von selbst. Oder in der Korrektur-App „An Notenheft senden“ tippen und hier einfügen.</p>`,
      actions: [{ label: 'Nicht mehr fragen', value: 'ign' }, { label: 'Schließen', value: null }, { label: 'Ergebnis einfügen', cls: 'primary', value: 'paste' }]
    });
    if (v === 'paste') return kmPasteDialog();
    if (v === 'ign') commit(d => { d.prefs.kmignore = { id: 'kmignore', ids: [...(S.data.prefs?.kmignore?.ids || []), id], updatedAt: now() }; });
  }

  /* ---------- Termine verschlüsselt an den PC (Excel „Notenheft-Termine.xlsx“ in OneDrive) ---------- */
  async function kmEncryptFor(pub, obj) {
    const empf = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: pub.x, y: pub.y }, KM_ALG, false, []);
    const einmal = await crypto.subtle.generateKey(KM_ALG, true, ['deriveBits']);
    const geheim = await crypto.subtle.deriveBits({ name: 'ECDH', public: empf }, einmal.privateKey, 256);
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const hk = await crypto.subtle.importKey('raw', geheim, 'HKDF', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: utf8('notenheft-pc-v1') }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8(JSON.stringify(obj))));
    const epk = await crypto.subtle.exportKey('jwk', einmal.publicKey);
    return { format: 'notenheft-pc', v: 1, epk: { kty: 'EC', crv: 'P-256', x: epk.x, y: epk.y }, salt: bytesToB64(salt), iv: bytesToB64(iv), ct: bytesToB64(ct) };
  }
  // Alles für die automatisch erzeugte Ganzjahresplanung (keine Namen von Kindern)
  function planExport() {
    const tc = termCfg(), P = periods();
    const kurse = classesSorted().map(c => ({ id: c.id, kurs: clsLabel(c), name: c.name, fach: c.subject || '', raum: c.room || '', stufe: levelOf(c), farbe: clsColor(c),
      wochenstunden: weeklyHours(c), arbeiten: { HJ1: examsRequired(c, 'HJ1'), HJ2: examsRequired(c, 'HJ2') },
      raster: (c.slots || []).map(sl => ({ tag: sl.wd, von: sl.from, bis: sl.to, raum: sl.room || '', ab: sl.validFrom || '', bisDatum: sl.validTo || '', beginn: periodTimes(sl.from, sl.to).start, ende: periodTimes(sl.from, sl.to).end })) }));
    const stunden = [];
    for (let d = tc.start; d <= tc.end; d = addDaysISO(d, 1)) {
      if (wdOf(d) >= 5) continue;
      for (const l of lessonsOn(d)) stunden.push({ datum: d, kursId: l.cls.id, kurs: clsLabel(l.cls), von: l.from, bis: l.to, std: l.hours, beginn: l.start, ende: l.end, raum: l.room || '',
        plan: l.away ? 'getauscht' : l.cancelled ? 'ausgefallen' : 'regulär', grund: l.away ? l.cancelled || 'Tausch' : l.cancelled || (l.swapIn ? `Tausch (statt ${swapName(l.swapFrom, l.cls)})` : '') });
    }
    const pruefungen = live(S.data.events).filter(e => e.type === 'pruefung' && e.classId && S.data.classes[e.classId]).map(e => {
      const a = live(S.data.assessments).find(x => x.eventId === e.id || (x.classId === e.classId && Math.abs(diffDays(x.date, e.date)) <= 7 && x.type === 'schriftlich'));
      return { id: e.id, datum: e.date, kursId: e.classId, kurs: clsLabel(S.data.classes[e.classId]), art: e.kind || 'Prüfung', notiz: e.note || '', noten: a ? live(S.data.results).filter(r => r.assessmentId === a.id && r.value != null).length : 0 };
    }).sort((a, b) => a.datum.localeCompare(b.datum));
    const feiertageListe = [];
    for (const y of [tc.sy, tc.sy + 1]) for (const [d, n] of feiertage(y)) if (d >= tc.start && d <= tc.end) feiertageListe.push({ datum: d, name: n });
    return { schuljahr: `${tc.sy}/${String(tc.sy + 1).slice(2)}`, start: tc.start, ende: tc.end, hj1Ende: tc.hj1End, perioden: P, kurse, stunden, pruefungen,
      feiertage: feiertageListe.sort((a, b) => a.datum.localeCompare(b.datum)) };
  }
  async function pcExport() {
    if (!S.data || !ghReady()) return;
    const g = S.device.gh;
    if (!S.device.pcPub || now() - (S.device.pcPubAt || 0) > 86400000) {
      const f = await GH.getText(g, 'pc/schluessel.json');
      if (!f) return;
      try { S.device.pcPub = JSON.parse(f.text).pub; S.device.pcPubAt = now(); } catch { return; }
    }
    const termine = live(S.data.events).filter(e => e.type !== 'tausch').map(e => ({ id: e.id, datum: e.date, art: e.type, titel: evTitle(e), kurs: e.classId && S.data.classes[e.classId] ? clsLabel(S.data.classes[e.classId]) : '', notiz: e.note || '', termin: e.terminId || '' }))
      .sort((a, b) => a.datum.localeCompare(b.datum));
    const ferien = live(S.data.holidays).map(h => ({ name: h.name, von: h.from, bis: h.to })).sort((a, b) => a.von.localeCompare(b.von));
    const plan = planExport();
    const key = JSON.stringify({ termine, ferien, plan });
    if (S.device.pcLast !== key) {
      const blob = await kmEncryptFor(S.device.pcPub, { format: 'nh-termine', v: 2, stand: now(), termine, ferien, plan });
      await GH.putText(g, 'ausgang/termine.json', JSON.stringify(blob), 'Notenheft: Termine für den PC');
      S.device.pcLast = key; persistLocal();
    }
    // Noten für die wöchentliche Backup-Mail (Excel am PC): nur Kürzel, keine Namen
    const sheets = notenExportSheets(true), nkey = JSON.stringify(sheets);
    if (S.device.pcNotenLast === nkey) return;
    const nb = await kmEncryptFor(S.device.pcPub, { format: 'nh-noten', v: 1, stand: now(), sheets });
    await GH.putText(g, 'ausgang/noten.json', JSON.stringify(nb), 'Notenheft: Noten für die Sicherung (nur Kürzel)');
    S.device.pcNotenLast = nkey; persistLocal();
  }
  function kmPendingPanel(c) {
    const pend = kmPendingList();
    if (!pend.length) return '';
    const hasKm = studentsOf(c.id).some(s => s.km);
    return `<section class="panel km-pend"><h2>${icon('download')} Neue Noten aus dem Klausurmanager</h2>
      <p class="muted small">Der Kurs ließ sich nicht eindeutig zuordnen.${hasKm ? '' : ' Tipp: Erst unter Zahnrad → „Aus Kürzel-Tabelle übernehmen“ die Kinder einlesen – dann klappt die Zuordnung automatisch.'}</p>
      ${pend.map(p => `<div class="km-row"><div><strong>${esc(p.titel)}</strong><span class="muted small">${esc(p.kurs)} · ${fmtISO(p.datum, true)} · ${plural(p.ergebnisse.length, 'Kürzel', 'Kürzel')}${p.nachschrift ? ' · Nachschrift' : ''}</span></div>
        <div class="btnrow"><button type="button" class="btn small primary" data-action="kmAssign" data-key="${esc(p.quelle)}" data-cid="${c.id}">In ${esc(clsLabel(c))} eintragen</button>
        <button type="button" class="btn small ghost" data-action="kmDismiss" data-key="${esc(p.quelle)}">Verwerfen</button></div></div>`).join('')}
    </section>`;
  }

  /* ---------- Kürzel-Tabelle: Kinder samt Kürzel übernehmen (nur Vorname, Nachname, Kürzel) ---------- */
  async function importKuerzel(file) {
    const c = S.data.classes[S.courseId];
    if (!file || !c) return;
    let sheets;
    try { sheets = await readXlsx(file); } catch (e) { return toast(e.message, { error: true }); }
    // Es werden ausschließlich Vorname, Nachname und „Kürzel (final)“ gelesen – E-Mail-Adressen u. Ä. werden ignoriert.
    const tables = {};
    for (const name of Object.keys(sheets)) {
      const rows = sheetTable({ [name]: sheets[name] }, name, ['Vorname', 'Nachname', 'Kürzel'])
        .map(o => ({ first: String(o['vorname'] ?? '').trim(), last: String(o['nachname'] ?? '').trim(), km: String(o['kürzel (final)'] ?? pick(o, 'kürzel') ?? '').trim() }))
        .filter(r => r.km && (r.first || r.last));
      if (rows.length) tables[name] = rows;
    }
    const names = Object.keys(tables);
    if (!names.length) return toast('Keine Tabelle mit „Vorname“, „Nachname“ und „Kürzel (final)“ gefunden.', { error: true });
    const want = normKurs(c.name);
    const guess = kursBlatt(c, names) || names.find(n => normKurs(n) === want) || names.find(n => want && (normKurs(n).includes(want) || want.includes(normKurs(n)))) || names[0];
    const plan = sheet => {
      const sts = studentsOf(c.id), used = new Set(), zeile = new Map(tables[sheet].map(r => [r.km, r]));
      // Kürzel frei zum Umbenennen: Es steht nicht mehr im Blatt oder gehört dort jetzt einem anderen Namen (Tausch)
      const frei = x => !zeile.has(x.km) || (hasLocalName(x) && !matchStudent(zeile.get(x.km).first, zeile.get(x.km).last, [x]));
      const out = tables[sheet].map(r => {
        let s = sts.find(x => x.km === r.km && !used.has(x.id));
        if (s && hasLocalName(s) && !matchStudent(r.first, r.last, [s])) s = matchStudent(r.first, r.last, sts.filter(x => !used.has(x.id) && frei(x))) || s; // Kürzel getauscht: der Name entscheidet
        if (!s) s = matchStudent(r.first, r.last, sts.filter(x => !used.has(x.id) && (!x.km || x.km === r.km || frei(x))));
        if (s) used.add(s.id);
        return Object.assign({}, r, { s });
      });
      // Immer mit vollem Nachnamen; ein abgekürzter Name („Anna M.“) wird ergänzt
      for (const r of out) if (!r.s || fullKidName(r) !== (S.device.names || {})[r.s.id]) r.name = fullKidName(r);
      return { out, rest: sts.filter(s => !used.has(s.id)).length };
    };
    const preview = sheet => {
      const { out, rest } = plan(sheet);
      return `<div class="imp-list">${out.map(r => `<div class="imp-row"><span class="imp-name">${esc(r.name || r.s.name)}</span><span class="res-chip none">${esc(r.km)}</span><span class="muted small">${r.s ? (r.s.km && r.s.km !== r.km ? `Kürzel geändert (bisher ${esc(r.s.km)})` : r.name ? 'vorhanden – Name ergänzt' : r.s.km === r.km ? 'schon da' : 'vorhanden – Kürzel ergänzt') : 'neu'}</span></div>`).join('')}</div>
        <p class="muted small">${plural(out.filter(r => r.s).length, 'Kind', 'Kinder')} erkannt, ${plural(out.filter(r => !r.s).length, 'Kind', 'Kinder')} neu.${rest ? ` ${plural(rest, 'Kind', 'Kinder')} im Kurs ${rest === 1 ? 'steht' : 'stehen'} nicht in diesem Blatt und ${rest === 1 ? 'bleibt' : 'bleiben'} unverändert.` : ''}</p>`;
    };
    const res = await openModal({
      title: 'Kinder aus der Kürzel-Tabelle',
      body: `<p class="muted small">Übernommen werden nur Vorname, Nachname und Kürzel. Die Namen bleiben auf diesem Gerät, online liegen nur die Kürzel. Vorhandene Kinder und ihre Noten bleiben erhalten. Die Reihenfolge im Kurs wird wie im Tabellenblatt.</p>
        ${names.length > 1 ? `<label class="field"><span>Tabellenblatt</span><select id="m-sh">${names.map(n => `<option value="${esc(n)}" ${n === guess ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
        <div id="m-prev">${preview(guess)}</div>`,
      mount: root => { const sel = root.querySelector('#m-sh'); if (sel) sel.addEventListener('change', () => { root.querySelector('#m-prev').innerHTML = preview(sel.value); }); },
      actions: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', cls: 'primary', run: root => plan(root.querySelector('#m-sh')?.value || guess).out }]
    });
    if (!res) return;
    let upd = 0, add = 0, moved = 0, benannt = 0;
    commit(d => {
      const usedC = usedCodes(d), nm = S.device.names || (S.device.names = {});
      res.forEach((r, i) => {
        const pos = i + 1;
        if (r.s) {
          if (r.name) { nm[r.s.id] = r.name; benannt++; }
          const old = d.students[r.s.id];
          if (old.km !== r.km || old.pos !== pos) { if (old.km !== r.km) upd++; else moved++; d.students[r.s.id] = Object.assign({}, old.km && old.km !== r.km ? kmKzNeu(old, r.km) : old, { km: r.km, pos, updatedAt: now() }); }
        } else { const id = uid(); nm[id] = r.name; d.students[id] = { id, classId: c.id, code: newCode(usedC), km: r.km, pos, updatedAt: now() }; add++; }
      });
    });
    toast(upd || add || moved || benannt ? `${plural(add, 'Kind', 'Kinder')} neu, ${upd} Kürzel ergänzt oder geändert${benannt ? `, ${plural(benannt, 'Name', 'Namen')} ergänzt` : ''}${moved ? ', Reihenfolge wie in der Tabelle' : ''}` : 'Alles war schon aktuell');
    kmRetryPending();
  }
  // Neues Gerät: Kinder sind per Sync da (nur Kürzel), die Namen fehlen. Alle Kurse auf einmal über „Kürzel (final)“ aus der Kürzel-Tabelle benennen.
  // Gelesen werden nur Vorname, Nachname und Kürzel; die Namen bleiben lokal auf diesem Gerät (S.device.names), nie im Sync.
  async function namesFromKuerzel(file, { still = false } = {}) {
    if (!file || !S.data) return;
    let sheets;
    try { sheets = await readXlsx(file); } catch (e) { if (!still) toast(e.message, { error: true }); return; }
    const tables = {};
    for (const name of Object.keys(sheets)) {
      const rows = sheetTable({ [name]: sheets[name] }, name, ['Vorname', 'Nachname', 'Kürzel'])
        .map(o => ({ first: String(o['vorname'] ?? '').trim(), last: String(o['nachname'] ?? '').trim(), km: String(o['kürzel (final)'] ?? pick(o, 'kürzel') ?? '').trim() }))
        .filter(r => r.km && (r.first || r.last));
      if (rows.length) tables[name] = new Map(rows.map(r => [r.km, r]));
    }
    if (!Object.keys(tables).length) return still ? undefined : toast('Keine Tabelle mit „Vorname“, „Nachname“ und „Kürzel (final)“ gefunden.', { error: true });
    // Kürzel sind nur je Lerngruppe eindeutig (dasselbe Kürzel steht in anderen Blättern für andere Kinder) –
    // deshalb nur aus dem Blatt des Kurses benennen, nie tabellenweit.
    const nm = S.device.names || (S.device.names = {});
    let n = 0;
    const ohneBlatt = [], neuKm = [];
    for (const c of classesSorted()) {
      const sts = studentsOf(c.id).filter(s => s.km);
      if (!sts.length) continue;
      const bn = kursBlatt(c, Object.keys(tables)), blatt = bn ? tables[bn] : null;
      if (!blatt) { if (sts.some(s => !hasLocalName(s))) ohneBlatt.push(clsLabel(c)); continue; }
      const da = new Set(sts.map(s => s.km)), gehoert = (s, r) => !nm[s.id] || nm[s.id] === fullKidName(r) || !!matchStudent(r.first, r.last, [s]);
      for (const s of sts) {
        let r = blatt.get(s.km);
        // Kürzel fehlt in der Tabelle oder gehört dort einem anderen Kind (z. B. zwei Kinder mit „JS“, eines heißt inzwischen „JAS“):
        // Passt der Name zu genau einer Zeile, deren Kürzel hier noch niemand hat, bekommt das Kind dieses Kürzel
        if (!r || !gehoert(s, r)) {
          const frei = [...blatt.values()].filter(x => !da.has(x.km) && hasLocalName(s) && matchStudent(x.first, x.last, [s]));
          if (frei.length === 1) { r = frei[0]; da.add(r.km); neuKm.push([s.id, r.km]); }
        }
        const alt = nm[s.id];
        if (!r || alt === fullKidName(r)) continue;
        // Steht das Kürzel in der Tabelle inzwischen bei einem ganz anderen Namen (Tausch), bleibt der Name – sonst hingen die Noten am falschen Kind
        if (alt && !matchStudent(r.first, r.last, [s]) && normName(alt).split(' ')[0] !== normName(r.first).split(' ')[0]) continue;
        nm[s.id] = fullKidName(r); n++;
      }
    }
    S.device.kzVoll = true;
    if (neuKm.length) commit(d => { for (const [id, km] of neuKm) d.students[id] = kmKzNeu(d.students[id], km); });
    if (n) hydrateNames();
    if (n || !still) render();
    persistLocal();
    const rest = missingNames();
    if (still && !n) return;
    toast(`${n ? `${plural(n, 'Name', 'Namen')} aus der Kürzel-Tabelle übernommen` : 'Alle Namen waren schon aktuell'}${ohneBlatt.length ? ` · kein Tabellenblatt für ${ohneBlatt.join(', ')} (Kurs → Kinder → „Aus Kürzel-Tabelle übernehmen“)` : rest ? ` · ${rest} ohne passendes Kürzel` : ''}`, { ms: rest || ohneBlatt.length ? 9000 : 3200 });
  }
  /* Am PC merkt sich Chrome die ausgewählte Kürzel-Tabelle (nur der Verweis auf die Datei, nur auf diesem Gerät). Beim Entsperren
     und beim Zurückkehren liest das Notenheft sie neu, wenn sie sich geändert hat. Am iPhone wird die Datei einmal ausgewählt. */
  const kzSpeicher = (modus, fn) => new Promise((ok, nein) => {
    const o = indexedDB.open('notenheft-lokal', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('dateien');
    o.onerror = () => nein(o.error);
    o.onsuccess = () => { const tx = o.result.transaction('dateien', modus), r = fn(tx.objectStore('dateien')); tx.oncomplete = () => { o.result.close(); ok(r.result); }; tx.onerror = () => { o.result.close(); nein(tx.error); }; };
  });
  async function kzWaehlen() {
    if (!window.showOpenFilePicker) {
      const i = document.createElement('input'); i.type = 'file'; i.accept = '.xlsx';
      i.onchange = () => namesFromKuerzel(i.files && i.files[0]);
      return i.click();
    }
    let h;
    try { [h] = await window.showOpenFilePicker({ id: 'kuerzel', types: [{ description: 'Kürzel-Tabelle', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }] }); } catch { return; }
    const f = await h.getFile();
    await namesFromKuerzel(f);
    if (!S.device.kzVoll) return;
    S.device.kzStand = f.lastModified + '|' + APP_VERSION; persistLocal();
    try { await kzSpeicher('readwrite', s => s.put(h, 'kuerzel')); } catch (e) { console.warn('Kürzel-Tabelle merken:', e); }
  }
  let kzLiest = false;
  async function kzAutoLesen(fragen) {
    if (kzLiest || !S.data || !window.showOpenFilePicker || !window.indexedDB) return;
    kzLiest = true;
    try {
      const h = await kzSpeicher('readonly', s => s.get('kuerzel'));
      if (!h) return;
      let p = await h.queryPermission({ mode: 'read' });
      if (p === 'prompt' && fragen && missingNames()) p = await h.requestPermission({ mode: 'read' });
      if (p !== 'granted' || !S.data) return;
      const f = await h.getFile();
      const stand = f.lastModified + '|' + APP_VERSION; // nach einem Update einmal neu lesen
      if (stand === S.device.kzStand && !missingNames()) return;
      await namesFromKuerzel(f, { still: true });
      if (S.data) { S.device.kzStand = stand; persistLocal(); }
    } catch (e) { console.warn('Kürzel-Tabelle lesen:', e); } finally { kzLiest = false; }
  }
  // Tabellenblatt eines Kurses: „Q2“ (Deutsch, GK) → „Q2-D-GK“, „05d“ → „5d“. Stufe/Klasse muss passen, bei mehreren entscheiden Fach und GK/LK.
  function kursBlatt(c, blaetter) {
    const tk = s => String(s || '').toLowerCase().split(/[^0-9a-zäöüß]+/).filter(Boolean).map(x => x.replace(/^0+(?=\d)/, ''));
    const kurs = new Set([...tk(c.name), ...tk(c.kmKurs)]), stufe = tk(c.name).filter(x => /\d/.test(x) || /^(ef|q1|q2)$/.test(x));
    const fach = String(c.subject || '').toLowerCase().replace(/[^a-zäöüß]/g, '');
    const kandidaten = blaetter.filter(b => { const t = tk(b); return stufe.length ? stufe.every(x => t.includes(x)) : tk(c.name).every(x => t.includes(x)); });
    if (kandidaten.length < 2) return kandidaten[0] || null;
    const punkte = b => tk(b).reduce((p, x) => p + (kurs.has(x) ? 2 : 0) + (x.length <= 2 && /^[a-zäöüß]+$/.test(x) && fach.startsWith(x) ? 1 : 0), 0);
    const best = Math.max(...kandidaten.map(punkte)), top = kandidaten.filter(b => punkte(b) === best);
    return top.length === 1 ? top[0] : null;
  }

  /* ---------- Gewichtung der Teilnoten (je Kurs) ---------- */
  const gewNur = c => { const g = gewOf(c); return { vok: g.vok, praes: g.praes }; };
  const gewMax = (c, k, v) => Math.max(0, Math.min(v, 100 - gewOf(c)[k === 'vok' ? 'praes' : 'vok'])); // zusammen höchstens 100 %
  const gewTests = c => !!c.vocab || assessmentsOf(c.id, 'vokabel').length > 0;
  const gewX = w => '×' + fmtNum(w, 1).replace(',0', '');
  function gewSomiInfo(c, g) { // Balken und Anteile; g = { vok, praes } (beim Schieben noch nicht gespeichert)
    const v = gewTests(c) ? g.vok : 0, p = g.praes;
    const bar = (l, parts) => `<div class="gw-ex"><span>${l}</span><div class="gw-bar">${parts.filter(x => x[2] > 0).map(([k, n, w]) => `<i class="gw-${k}" style="flex:${w}" title="${n} ${w} %">${w >= 10 ? w + ' %' : ''}</i>`).join('')}</div></div>`;
    const m = ['m', 'mündlich'], t = ['v', 'Tests'], pr = ['p', 'Präsentation'];
    return `<div class="gw-leg"><span><i class="gw-m"></i>mündlich</span>${gewTests(c) ? '<span><i class="gw-v"></i>Tests</span>' : ''}<span><i class="gw-p"></i>Präsentation</span></div>
      ${bar('Kind mit Präsentation', [[...m, 100 - v - p], [...t, v], [...pr, p]])}${bar('Kind ohne Präsentation', [[...m, 100 - v], [...t, v]])}`;
  }
  function viewGewichtung(c) {
    const g = gewOf(c), tc = termCfg(), term = currentTerm(levelOf(c));
    const schr = assessmentsOf(c.id, 'schriftlich', tc.start, tc.end), wAll = sum(schr.map(weightOf));
    const slider = (k, l, v, hint) => `<label class="gw-row"><span class="gw-l">${l}<small>${hint}</small></span><output data-gwout="${k}">${v} %</output><input type="range" min="0" max="100" step="5" value="${v}" data-change="gewSomi" data-k="${k}" aria-label="Anteil ${l} an der SoMi-Note in Prozent"></label>`;
    const rows = entryStudents(c.id).map(s => ({ s, r: applyPrior(calcRaw(s, c, term.from, term.to), s, c, term) }));
    const hp = rows.some(x => x.r.pCount), ht = gewTests(c);
    const num = (v, n) => `<td class="num">${v != null ? avgText(v, 2, c) : '–'}${n ? `<small class="sub">${n}</small>` : ''}</td>`;
    return `<section class="panel"><div class="section-head tight"><h3>SoMi-Note</h3><button type="button" class="link" data-action="gewReset">Standard</button></div>
        <p class="muted small">Gilt nur für diesen Kurs. Tests und Präsentation einstellen, mündlich ist der Rest. Hat ein Kind keine Präsentation gehalten, geht der Anteil an mündlich – 0 % heißt: zählt nicht.</p>
        ${ht ? slider('vok', 'Tests', g.vok, 'Vokabeltests und irregular verbs') : ''}
        ${slider('praes', 'Präsentation', g.praes, 'nur bei Kindern, die eine gehalten haben')}
        <div class="gw-row"><span class="gw-l">Mündlich<small>der Rest</small></span><output data-gwout="muendl">${100 - (ht ? g.vok : 0) - g.praes} %</output></div>
        <div id="gw-info">${gewSomiInfo(c, g)}</div></section>
      <section class="panel"><h3>Schriftliche Note</h3>
        ${schr.length ? `<p class="muted small">×1 ist normal, ×2 zählt doppelt. Rechts steht der Anteil an der schriftlichen Note, wenn alle Arbeiten mitgeschrieben sind.</p>${schr.map(a => `<label class="gw-row"><span class="gw-l">${esc(a.title)}<small>${fmtISO(a.date, true)}${a.art === 'muendlich' ? ' · Mündliche Prüfung' : ''}</small></span><output data-gwa="${a.id}">${gewX(weightOf(a))} · ${pctT(weightOf(a) / wAll)}</output><input type="range" min="0.5" max="3" step="0.5" value="${weightOf(a)}" data-change="gewArbeit" data-aid="${a.id}" aria-label="Gewicht von ${esc(a.title)}"></label>`).join('')}` : '<p class="muted small">In diesem Schuljahr gibt es noch keine Klassenarbeiten/Klausuren.</p>'}</section>
      ${rows.length ? `<h2 class="sub-h">So wirkt es sich aus – ${term.label}</h2>
      <div class="table-wrap"><table class="ov zt"><thead><tr><th>Name</th><th class="num">Mündlich Ø</th>${ht ? '<th class="num">Tests Ø</th>' : ''}${hp ? '<th class="num">Präs. Ø</th>' : ''}<th class="num">SoMi</th><th class="num">Schriftl.</th></tr></thead>
      <tbody>${rows.map(({ s, r }) => `<tr data-action="studentDetail" data-sid="${s.id}" tabindex="0"><td>${esc(s.name)}</td>${num(r.mAvg, r.mShare ? pctT(r.mShare) : '')}${ht ? num(r.vAvg, r.vCount ? pctT(r.vShare) : '') : ''}${hp ? num(r.pAvg, r.pCount ? pctT(r.pShare) : '') : ''}${num(r.somi, r.priorShare && r.priorSomi != null ? `mit SoMi Vorgänger (${pctT(r.priorShare)})` : '')}${num(r.schr)}</tr>`).join('')}</tbody></table></div>
      <p class="muted small">Von Hand eingetragene Zeugnis- und Quartalsnoten bleiben unverändert, nur die Vorschläge rechnen neu.</p>` : ''}`;
  }
  document.addEventListener('input', e => { // beim Schieben sofort anzeigen, gespeichert wird beim Loslassen
    const el = e.target;
    if (!S.data || !el.matches || !el.matches('input[type=range][data-change^=gew]')) return;
    const c = curCls(); if (!c) return;
    if (el.dataset.k) {
      const k = el.dataset.k, v = gewMax(c, k, +el.value), g = Object.assign(gewNur(c), { [k]: v });
      el.value = v;
      document.querySelector(`[data-gwout="${k}"]`).textContent = `${v} %`;
      document.querySelector('[data-gwout="muendl"]').textContent = `${100 - (gewTests(c) ? g.vok : 0) - g.praes} %`;
      document.getElementById('gw-info').innerHTML = gewSomiInfo(c, g);
    } else {
      const all = [...document.querySelectorAll('[data-change="gewArbeit"]')], w = sum(all.map(x => +x.value));
      for (const x of all) document.querySelector(`[data-gwa="${x.dataset.aid}"]`).textContent = `${gewX(+x.value)} · ${pctT(+x.value / w)}`;
    }
  });

  /* ---------- Zeugnis & Blaue Briefe ---------- */
  function termSelect(c) {
    return `<label class="sel"><span class="sr">Zeitraum</span><select data-change="setZTerm">${termsFor(levelOf(c)).map(t => `<option value="${t.key}" ${t.key === S.zTerm ? 'selected' : ''}>${t.label} (${fmtISO(t.from)}–${fmtISO(t.to)})</option>`).join('')}</select></label>`;
  }
  // Blaue Briefe gibt es frühestens ab Klasse 6
  const hatBlaueBriefe = c => { if (!c || isSII(c)) return true; const m = String(c.name || '').match(/\d+/); return !m || +m[0] >= 6; };
  function viewZeugnis() {
    const c = ensureClass();
    if (!c) return emptyState('Noch kein Kurs angelegt', '', `<button type="button" class="btn primary" data-action="newClass">${icon('plus')} Kurs anlegen</button>`);
    const terms = termsFor(levelOf(c));
    if (!S.zTerm || !terms.some(t => t.key === S.zTerm)) { const t = todayISO(); S.zTerm = (terms.find(x => x.zeugnis && t >= x.from && t <= x.to) || terms.find(x => x.zeugnis)).key; }
    const ws = warnInfo(c).filter(w => w.was4 && w.drift && !w.warned).length;
    const sii = isSII(c);
    const zt = (S.zTab === 'warn' && hatBlaueBriefe(c)) || (S.zTab === 'somi' && sii) ? S.zTab : 'noten';
    let html = `<div class="toolbar">${classSelect()}${zt === 'noten' ? termSelect(c) : zt === 'somi' ? quarterSelect(c) : ''}</div>
      <div class="seg full"><button type="button" data-action="zTab" data-tab="noten" class="${zt === 'noten' ? 'on' : ''}">Zeugnisnoten</button>${sii ? `<button type="button" data-action="zTab" data-tab="somi" class="${zt === 'somi' ? 'on' : ''}">SoMi-Quartalsnoten</button>` : ''}${hatBlaueBriefe(c) ? `<button type="button" data-action="zTab" data-tab="warn" class="${zt === 'warn' ? 'on' : ''}">Blaue Briefe${ws ? ` <span class="badge">${ws}</span>` : ''}</button>` : ''}</div>`;
    if (zt === 'warn') return html + viewWarn(c);
    if (zt === 'somi') return html + viewSomiQ(c);
    const t = terms.find(x => x.key === S.zTerm);
    const students = entryStudents(c.id);
    if (!students.length) return html + emptyState('Keine Kinder in diesem Kurs', '', '', 'users');
    const rows = students.map(s => ({ s, r: calc(s, t, c) }));
    const pt = priorTerm(c, t), psh = pt ? priorShare(c, pt) : 0;
    const prInfo = pt ? ` <strong>Kurs übernommen am ${fmtISO(takeoverOf(c), true)}:</strong> SoMi des Vorgängers zählt ${Math.round(psh * 100)} % der SoMi${pt !== t ? ` im ${pt.label}` : ''} (Schulwochen ohne Ferien), Arbeiten des Vorgängers zählen wie eigene.${sii ? ' Volle Quartale des Vorgängers als SoMi-Quartalsnote eintragen.' : ''}` : '';
    html += `<p class="muted small range-info">${isSII(c) ? 'Oberstufe: Zeugnis in Punkten. ' : `Sek I: Noten mit Tendenz (1,7 = 2+ · 2,0 = 2 · 2,3 = 2-), Ganzjahresnote – ${t.year ? 'Jahreszeugnis aus allen Noten des Schuljahres' : 'Halbjahreszeugnis = Zwischenstand'}. `}Gewichtung: schriftlich 50 % · SoMi 50 %${c.vocab || hasPraes(c, t.from, t.to) ? ` (SoMi: ${gewText(c, hasPraes(c, t.from, t.to))})` : ''}${t.parts ? ' · SoMi = Schnitt der beiden Quartale (eingetragene SoMi-Quartalsnoten gehen vor, Stern *)' : ''}${t.quarter && sii ? ' · SoMi = eingetragene SoMi-Quartalsnote (*), sonst berechnet' : ''}.${prInfo} Zeile antippen zum Korrigieren.</p>
      ${kidBar(students, false)}
      <div class="table-wrap"><table class="ov zt">
      <thead><tr><th>Name</th>${pt ? '<th class="num">SoMi Vorgänger</th>' : ''}<th class="num">SoMi</th><th class="num">Schriftl.</th><th class="num">Vorschlag</th><th class="num">Zeugnis</th><th>Korrektur</th><th>Begründung</th></tr></thead>
      <tbody>${rows.map(({ s, r }) => `<tr data-action="zOverride" data-sid="${s.id}" data-kid="${s.id}" tabindex="0" class="${r.override ? 'ovr' : ''}">
        <td>${esc(s.name)}</td>
        ${pt ? (() => { const p = priorSomiOf(c, s); return `<td class="num"><button type="button" class="res-chip ${p ? valCls(p.value) : 'empty'}" data-action="zPriorSomi" data-sid="${s.id}" aria-label="SoMi des Vorgängers für ${esc(s.name)}">${p ? gradeText(c, p.value) : '+ Note'}</button></td>`; })() : ''}
        <td class="num">${r.somi != null ? avgText(r.somi, 2, c) : '–'}${r.somiSet ? '*' : ''}${r.vCount || r.pCount ? `<small class="sub">${[r.vCount ? `Vok. ${pctT(r.vShare)}` : '', r.pCount ? `Präs. ${pctT(r.pShare)}` : ''].filter(Boolean).join(' · ')}</small>` : ''}${r.quarterSomi ? `<small class="sub">${r.quarterSomi.map((q, i) => q != null ? avgText(q, 1, c) + (r.quarterSet[i] ? '*' : '') : '–').join(' / ')}</small>` : ''}</td>
        <td class="num">${r.schr != null ? avgText(r.schr, 2, c) : '–'}</td>
        <td class="num"><span class="avg ${valCls(r.suggest)} light">${gradeText(c, r.suggest)}</span></td>
        <td class="num"><span class="avg ${valCls(r.final)}">${gradeText(c, r.final)}</span></td>
        <td>${r.override ? (dirHtml(r.dir) || '<span class="dir">manuell</span>') : ''}</td>
        <td class="reason">${r.override ? esc(r.override.reason || '') : ''}</td></tr>`).join('')}</tbody></table></div>
      <div class="export">
        <button type="button" class="btn" data-action="printConference">${icon('print')} Zeugniskonferenz drucken / PDF</button>
        <button type="button" class="btn" data-action="exportZeugnis">${icon('download')} Als CSV</button>
      </div>`;
    return html;
  }
  async function overrideDialog(c, s, t) {
    const r = calc(s, t, c);
    const sii = isSII(c);
    let val = r.final;
    const opts = sii ? Array.from({ length: 16 }, (_, i) => 15 - i).map(p => [String(p), pointsToValue(p), `${p}`]) : GRID.map(([l, v]) => [l, v, l]);
    const sel = v => v != null && opts.find(o => Math.abs(o[1] - v) < 1e-6);
    const line = (l, v, n) => `<div class="calc-row"><span>${l}</span><strong>${v != null ? avgText(v, 2, c) : '–'}</strong>${n != null ? `<small>${n}</small>` : ''}</div>`;
    const res = await openModal({
      title: `${s.name} · ${t.label}`,
      body: `<div class="calc">
          ${line('Mündlich Ø', r.mAvg, plural(r.mCount, S.data.settings.weighting === 'woche' ? 'Woche' : 'Note', S.data.settings.weighting === 'woche' ? 'Wochen' : 'Noten'))}
          ${c.vocab ? line('Vokabeltests Ø', r.vAvg, `${plural(r.vCount, 'Test', 'Tests')} · ${pctT(r.vShare)} der SoMi`) : ''}
          ${r.pCount ? line('Präsentation Ø', r.pAvg, `${plural(r.pCount, 'Präsentation', 'Präsentationen')} · ${pctT(r.pShare)} der SoMi`) : ''}
          ${r.priorShare ? line('SoMi Vorgänger', r.priorSomi, `${Math.round(r.priorShare * 100)} % der SoMi · bis ${fmtISO(addDaysISO(takeoverOf(c), -1))}${r.ownSomi != null ? ` · eigene SoMi ${avgText(r.ownSomi, 2, c)}` : ''}`) : ''}
          ${line(t.parts ? 'SoMi (Schnitt der Quartale)' : r.somiSet ? 'SoMi (Quartalsnote eingetragen)' : 'SoMi', r.somi, r.quarterSomi ? r.quarterSomi.map((q, i) => q != null ? avgText(q, 2, c) + (r.quarterSet[i] ? '*' : '') : '–').join(' / ') + (r.quarterSet.some(Boolean) ? ' · * eingetragen' : '') : r.somiSet ? `berechnet ${r.somiCalc != null ? avgText(r.somiCalc, 2, c) : '–'}` : null)}
          ${line(r.weighted ? 'Schriftlich Ø (gewichtet)' : 'Schriftlich Ø', r.schr, plural(r.sCount, 'Arbeit', 'Arbeiten'))}
          ${line('Gesamt (50 / 50)', r.total, null)}
          <div class="calc-row big"><span>Vorschlag</span><strong>${gradeText(c, r.suggest)}</strong></div>
        </div>
        <div class="field"><span>Zeugnisnote${sii ? ' (Punkte)' : ''}</span>${gradeGroups(opts.map(o => ({ g: gOf(o[1]), html: `<button type="button" class="pbtn ${sel(val) && sel(val)[0] === o[0] ? 'on' : ''} ${sel(r.suggest) && sel(r.suggest)[0] === o[0] ? 'sug' : ''}" data-v="${o[1]}" data-k="${o[0]}">${o[2]}</button>` })), { cols: 3, two: sii, id: 'm-g', label: 'Zeugnisnote' })}
          <small class="muted">Umrandet: Vorschlag der App</small></div>
        <label class="field"><span>Begründung (bei Korrektur)</span><input id="m-reason" maxlength="160" value="${esc(r.override?.reason || '')}" placeholder="z. B. deutliche Steigerung im 2. Quartal"></label>
        <button type="button" class="link" data-close="detail">${icon('chart')} Entwicklung &amp; Details ansehen</button>`,
      mount: (root, close) => {
        root.querySelector('#m-g').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; val = +b.dataset.v; root.querySelectorAll('#m-g button').forEach(x => x.classList.toggle('on', x === b)); });
        root.querySelector('[data-close=detail]').addEventListener('click', () => close('__detail'));
      },
      actions: [...(r.override ? [{ label: 'Vorschlag übernehmen', value: '__reset' }] : []), { label: 'Abbrechen', value: null },
        { label: 'Speichern', cls: 'primary', run: root => ({ v: val, reason: root.querySelector('#m-reason').value.trim() }) }]
    });
    if (!res) return;
    if (res === '__detail') { S.detailStudent = s.id; S.detailFrom = 'zeugnis'; S.notenTab = 'uebersicht'; render(); window.scrollTo(0, 0); return; }
    if (res === '__reset' || res.v == null || (r.suggest != null && Math.abs(res.v - r.suggest) < 1e-6 && !res.reason)) {
      if (r.override) commit(d => { d.overrides[r.key] = { id: r.key, deleted: true, updatedAt: now() }; });
      return;
    }
    commit(d => { d.overrides[r.key] = { id: r.key, classId: c.id, studentId: s.id, term: `${termCfg().sy}-${t.key}`, value: res.v, suggestAtTime: r.suggest, reason: res.reason, updatedAt: now() }; });
    toast('Zeugnisnote gespeichert');
  }
  async function priorSomiDialog(c, s) { // SoMi-Note des Vorgängers für die Zeit bis zur Übernahme
    const cur = priorSomiOf(c, s), sii = isSII(c), tk = takeoverOf(c);
    if (!tk) return;
    const opts = sii ? Array.from({ length: 16 }, (_, i) => 15 - i).map(p => [String(p), pointsToValue(p)]) : GRID.map(([l, v]) => [l, v]);
    const res = await openModal({
      title: `${s.name} · SoMi des Vorgängers`,
      body: `<p class="muted small">SoMi-Note${sii ? ' in Punkten' : ''} für die Zeit bis ${fmtISO(addDaysISO(tk, -1), true)}${sii ? ' im Quartal der Übernahme' : ''}. Sie zählt anteilig nach Schulwochen.</p>
        ${gradeGroups(opts.map(([l, v]) => ({ g: gOf(v), html: `<button type="button" class="pbtn ${cur && Math.abs(cur.value - v) < 1e-6 ? 'on' : ''}" data-l="${l}">${l}</button>` })), { cols: 3, two: sii })}`,
      mount: (root, close) => root.querySelectorAll('[data-l]').forEach(b => b.addEventListener('click', () => close(b.dataset.l))),
      actions: [...(cur ? [{ label: 'Entfernen', cls: 'danger', value: '__del' }] : []), { label: 'Abbrechen', value: null }]
    });
    if (!res) return;
    const key = priorKey(c, s);
    if (res === '__del') { commit(d => { d.overrides[key] = { id: key, deleted: true, updatedAt: now() }; }); toast('SoMi des Vorgängers gelöscht'); return; }
    const v = opts.find(o => o[0] === res)[1];
    commit(d => { d.overrides[key] = { id: key, classId: c.id, studentId: s.id, term: `${termCfg().sy}-prior-somi`, kind: 'priorSomi', value: v, label: res, updatedAt: now() }; });
    toast(`${s.name}: SoMi Vorgänger ${sii ? res + ' P.' : res}`);
  }
  /* ---------- SoMi-Quartalsnoten (Oberstufe) ---------- */
  function quarterSelect(c) {
    const qs = termsFor(levelOf(c)).filter(x => x.quarter);
    if (!S.sqTerm || !qs.some(q => q.key === S.sqTerm)) { const d = todayISO(); S.sqTerm = (qs.find(q => d >= q.from && d <= q.to) || qs.find(q => d < q.from) || qs[qs.length - 1]).key; }
    return `<label class="sel"><span class="sr">Quartal</span><select data-change="setSQTerm">${qs.map(q => `<option value="${q.key}" ${q.key === S.sqTerm ? 'selected' : ''}>${q.label} (${fmtISO(q.from)}–${fmtISO(q.to)})</option>`).join('')}</select></label>`;
  }
  function viewSomiQ(c) {
    const q = termsFor(levelOf(c)).find(x => x.key === S.sqTerm);
    const students = entryStudents(c.id);
    if (!students.length) return emptyState('Keine Kinder in diesem Kurs', '', '', 'users');
    const unit = n => plural(n, S.data.settings.weighting === 'woche' ? 'Woche' : 'Note', S.data.settings.weighting === 'woche' ? 'Wochen' : 'Noten');
    const rows = students.map(s => { const r = applyPrior(calcRaw(s, c, q.from, q.to), s, c, q); return { s, r, sug: snap(c, r.somi), set: somiQOf(c, s, q.key) }; });
    const done = rows.filter(x => x.set).length, hp = hasPraes(c, q.from, q.to);
    return `<p class="muted small range-info">SoMi-Quartalsnote in Punkten für das ${q.label}. Vorschlag = Schnitt der mündlichen Noten${c.vocab ? ', Vokabeltests' : ''} und Präsentationen im Quartal, gewichtet (Reiter „Gewichtung“). Eingetragene Noten zählen fürs Halbjahreszeugnis (SoMi = Schnitt der beiden Quartale) und werden mitsynchronisiert. Zeile antippen zum Eintragen · ${done} von ${students.length} eingetragen.</p>
      ${kidBar(students, false)}
      <div class="table-wrap"><table class="ov zt">
      <thead><tr><th>Name</th><th class="num">Mündlich Ø</th>${c.vocab ? '<th class="num">Vok. Ø</th>' : ''}${hp ? '<th class="num">Präs. Ø</th>' : ''}<th class="num">Vorschlag</th><th class="num">Quartalsnote SoMi</th><th>Bemerkung</th></tr></thead>
      <tbody>${rows.map(({ s, r, sug, set }) => `<tr data-action="zSomiQ" data-sid="${s.id}" data-kid="${s.id}" tabindex="0" class="${set ? 'ovr' : ''}">
        <td>${esc(s.name)}</td>
        <td class="num">${r.mAvg != null ? avgText(r.mAvg, 2, c) : '–'}<small class="sub">${unit(r.mCount)}</small></td>
        ${c.vocab ? `<td class="num">${r.vAvg != null ? avgText(r.vAvg, 2, c) : '–'}</td>` : ''}
        ${hp ? `<td class="num">${r.pAvg != null ? avgText(r.pAvg, 2, c) : '–'}</td>` : ''}
        <td class="num"><span class="avg ${valCls(sug)} light">${gradeText(c, sug)}</span></td>
        <td class="num">${set ? `<span class="avg ${valCls(set.value)}">${gradeText(c, set.value)}</span>` : '<span class="muted">offen</span>'}</td>
        <td class="reason">${set ? esc(set.reason || '') : ''}</td></tr>`).join('')}</tbody></table></div>
      <div class="export">
        ${done < students.length ? `<button type="button" class="btn" data-action="somiQAll">Vorschläge für alle offenen übernehmen</button>` : ''}
        <button type="button" class="btn" data-action="exportSomiQ">${icon('download')} Als CSV</button>
      </div>`;
  }
  async function somiQDialog(c, s, q) {
    const r = applyPrior(calcRaw(s, c, q.from, q.to), s, c, q), sug = snap(c, r.somi), cur = somiQOf(c, s, q.key);
    let val = cur ? cur.value : sug;
    const opts = Array.from({ length: 16 }, (_, i) => 15 - i);
    const on = (v, p) => v != null && toPoints(v) === p;
    const line = (l, v, n) => `<div class="calc-row"><span>${l}</span><strong>${v != null ? avgText(v, 2, c) : '–'}</strong>${n != null ? `<small>${n}</small>` : ''}</div>`;
    const res = await openModal({
      title: `${s.name} · SoMi ${q.label}`,
      body: `<div class="calc">
          ${line('Mündlich Ø', r.mAvg, plural(r.mCount, S.data.settings.weighting === 'woche' ? 'Woche' : 'Note', S.data.settings.weighting === 'woche' ? 'Wochen' : 'Noten'))}
          ${c.vocab ? line('Vokabeltests Ø', r.vAvg, plural(r.vCount, 'Test', 'Tests')) : ''}
          ${r.pCount ? line('Präsentation Ø', r.pAvg, plural(r.pCount, 'Präsentation', 'Präsentationen')) : ''}
          ${r.priorShare ? line('SoMi Vorgänger', r.priorSomi, `${Math.round(r.priorShare * 100)} % · Kurs übernommen am ${fmtISO(takeoverOf(c))}${r.priorSomi == null ? ' · unter Zeugnisnoten eintragen' : ''}`) : ''}
          <div class="calc-row big"><span>Vorschlag</span><strong>${gradeText(c, sug)}</strong></div>
        </div>
        <div class="field"><span>Quartalsnote SoMi (Punkte)</span>${gradeGroups(opts.map(p => ({ g: gOf(pointsToValue(p)), html: `<button type="button" class="pbtn ${on(val, p) ? 'on' : ''} ${on(sug, p) ? 'sug' : ''}" data-p="${p}">${p}</button>` })), { cols: 3, two: true, id: 'm-g', label: 'Punkte' })}
          <small class="muted">Umrandet: Vorschlag der App</small></div>
        <label class="field"><span>Bemerkung (optional)</span><input id="m-reason" maxlength="160" value="${esc(cur?.reason || '')}" placeholder="z. B. Referat eingerechnet"></label>`,
      mount: root => {
        root.querySelector('#m-g').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (!b) return; val = pointsToValue(+b.dataset.p); root.querySelectorAll('#m-g button').forEach(x => x.classList.toggle('on', x === b)); });
      },
      actions: [...(cur ? [{ label: 'Eintrag löschen', value: '__del' }] : []), { label: 'Abbrechen', value: null },
        { label: 'Speichern', cls: 'primary', run: root => ({ v: val, reason: root.querySelector('#m-reason').value.trim() }) }]
    });
    if (!res) return;
    const key = somiQKey(c, s, q.key);
    if (res === '__del') { commit(d => { d.overrides[key] = { id: key, deleted: true, updatedAt: now() }; }); toast('Quartalsnote gelöscht'); return; }
    if (res.v == null) { toast('Bitte eine Punktzahl wählen'); return; }
    commit(d => { d.overrides[key] = { id: key, classId: c.id, studentId: s.id, term: `${termCfg().sy}-${q.key}`, kind: 'somiQ', value: res.v, suggestAtTime: sug, reason: res.reason, updatedAt: now() }; });
    toast('Quartalsnote SoMi gespeichert');
  }
  async function somiQAll() {
    const c = ensureClass(), q = termsFor(levelOf(c)).find(x => x.key === S.sqTerm);
    const open = studentsOf(c.id).map(s => ({ s, sug: snap(c, applyPrior(calcRaw(s, c, q.from, q.to), s, c, q).somi) })).filter(x => !somiQOf(c, x.s, q.key) && x.sug != null);
    if (!open.length) { toast('Keine offenen Vorschläge – ohne mündliche Noten gibt es keinen Vorschlag'); return; }
    const ok = await openModal({ title: 'Vorschläge übernehmen', body: `<p>${plural(open.length, 'Kind bekommt', 'Kinder bekommen')} den Vorschlag der App als Quartalsnote SoMi (${q.label}). Einzelne Noten kannst du danach antippen und ändern.</p>`, actions: [{ label: 'Abbrechen', value: null }, { label: 'Übernehmen', cls: 'primary', value: true }] });
    if (!ok) return;
    commit(d => { for (const { s, sug } of open) { const key = somiQKey(c, s, q.key); d.overrides[key] = { id: key, classId: c.id, studentId: s.id, term: `${termCfg().sy}-${q.key}`, kind: 'somiQ', value: sug, suggestAtTime: sug, reason: '', updatedAt: now() }; } });
    toast(`${plural(open.length, 'Quartalsnote', 'Quartalsnoten')} gespeichert`);
  }
  function exportSomiQ() {
    const c = ensureClass(), q = termsFor(levelOf(c)).find(x => x.key === S.sqTerm);
    const out = [['Kurs', 'Fach', 'Quartal', 'Name', 'Mündlich Ø', 'Vokabeln Ø', 'Präsentation Ø', 'Vorschlag (P.)', 'Quartalsnote SoMi (P.)', 'Bemerkung']];
    for (const s of studentsOf(c.id)) { const r = applyPrior(calcRaw(s, c, q.from, q.to), s, c, q), set = somiQOf(c, s, q.key); out.push([c.name, c.subject || '', q.label, s.name, r.mAvg != null ? avgNum(r.mAvg, 2, c) : '', r.vAvg != null ? avgNum(r.vAvg, 2, c) : '', r.pAvg != null ? avgNum(r.pAvg, 2, c) : '', r.somi != null ? String(toPoints(r.somi)) : '', set ? String(toPoints(set.value)) : '', set?.reason || '']); }
    downloadCSV(`Notenheft_${safeName(c.name)}_${safeName(c.subject || '')}_SoMi_${q.key}.csv`, out);
  }
  function viewWarn(c) {
    const tc = termCfg();
    const dl = tc.warnDeadline;
    const days = dl ? diffDays(todayISO(), dl) : null;
    const info = warnInfo(c).sort((a, b) => byListPos(a.s, b.s));
    const need = info.filter(w => w.was4), extra = info.filter(w => !w.was4 && !w.was56 && w.drift), already = info.filter(w => w.was56);
    const status = w => w.now == null ? '<span class="pill soft">noch keine Noten</span>' : w.drift ? `<span class="pill red">abdriftend</span>` : w.border ? '<span class="pill amber">grenzwertig</span>' : '<span class="pill green">stabil</span>';
    const row = w => `<div class="warn-row ${w.warned ? 'done' : ''}">
        <div class="wr-name"><strong>${esc(w.s.name)}</strong><span>Halbjahreszeugnis <b>${gradeText(c, w.hj1)}</b> · jetzt <b>${w.now != null ? gradeText(c, w.nowSuggest) : '–'}</b>${w.now != null ? ` (${avgText(w.now, 2, c)})` : ''}</span></div>
        ${status(w)}
        <label class="warn-check"><input type="checkbox" data-change="toggleWarn" data-key="${w.key}" data-cid="${c.id}" data-sid="${w.s.id}" ${w.warned ? 'checked' : ''}><span>gewarnt${w.warned ? `<small>${fmtISO(w.warned.date, true)}</small>` : ''}</span></label>
      </div>`;
    const warned = info.filter(w => w.warned);
    return `<section class="panel deadline ${days != null && days < 0 ? 'over' : days != null && days <= 14 ? 'soon' : ''}">
        <div class="dl-ic">${icon('bell')}</div>
        <div class="dl-body"><strong>${dl ? (days > 0 ? `Frist in ${plural(days, 'Tag', 'Tagen')}` : days === 0 ? 'Frist ist heute' : 'Frist abgelaufen') : 'Frist noch nicht eingetragen'}</strong>
          <span>Blaue Briefe (2. Halbjahr, alle Kurse)</span></div>
        <input type="date" value="${dl || ''}" data-change="warnDeadline" aria-label="Frist für Blaue Briefe">
      </section>
      ${!inHJ2() ? `<p class="muted small pad">Wird ab dem 2. Halbjahr relevant. Grundlage ist die Note auf dem Halbjahreszeugnis (${fmtISO(tc.hj1End, true)}); „jetzt“ ist der laufende Stand ${isSII(c) ? 'des 2. Halbjahres' : 'der Jahresnote (ganzes Schuljahr)'}.</p>` : ''}
      <section class="section"><div class="section-head"><h2>Halbjahreszeugnis ${isSII(c) ? '5–6 Punkte' : 'Note 4'} – Entscheidung nötig</h2></div>
        ${need.length ? `<div class="warn-list">${need.map(row).join('')}</div>` : '<p class="muted small pad">Niemand in diesem Kurs.</p>'}</section>
      ${extra.length ? `<section class="section"><div class="section-head"><h2>Zusätzlich auffällig</h2></div><p class="muted small pad">Auf dem Halbjahreszeugnis besser als ${isSII(c) ? '5 Punkte' : '4'}, jetzt aber im Bereich ${isSII(c) ? 'unter 5 Punkten' : '5/6'}.</p><div class="warn-list">${extra.map(row).join('')}</div></section>` : ''}
      ${already.length ? `<p class="muted small pad">Bereits mit ${isSII(c) ? 'Defizit' : '5 oder 6'} auf dem Halbjahreszeugnis (keine Warnung nötig): ${already.map(w => esc(w.s.name)).join(', ')}</p>` : ''}
      <section class="section"><div class="section-head"><h2>Gewarnte Schülerinnen und Schüler</h2><button type="button" class="link" data-action="printWarned">${icon('print')} Liste aller Kurse</button></div>
        ${warned.length ? `<div class="mini-list">${warned.map(w => `<div class="mini-row"><span class="mini-date">${fmtISO(w.warned.date)}</span><span class="mini-text"><strong>${esc(w.s.name)}</strong> · Halbjahreszeugnis ${gradeText(c, w.hj1)}</span></div>`).join('')}</div>` : '<p class="muted small pad">In diesem Kurs noch niemand.</p>'}
      </section>`;
  }

  /* ---------- Drucken (Elternsprechtag, Zeugniskonferenz, Warnliste) ---------- */
  function printDoc(title, html) {
    let root = $('#print-root');
    if (!root) { root = document.createElement('div'); root.id = 'print-root'; document.body.appendChild(root); }
    root.innerHTML = `<div class="print-doc"><header><img src="icons/icon.svg" alt="" width="28" height="28"><div><h1>${esc(title)}</h1><p>Stand: ${fmtISO(todayISO(), true)} · vertraulich – nach Gebrauch vernichten</p></div></header>${html}</div>`;
    const iosApp = isIOS() && isStandalone(); // dort tut window.print() nichts – Drucken geht über das PDF
    root.insertAdjacentHTML('beforeend', `<div class="print-bar">${iosApp ? '' : `<button type="button" class="btn" data-pa="print">${icon('print')} Drucken</button>`}
      <button type="button" class="btn primary" data-pa="share">${icon('upload')} ${iosApp ? 'PDF – drucken oder sichern' : 'Als PDF speichern'}</button><button type="button" class="btn" data-pa="close">Schließen</button></div>`);
    root.dataset.title = title;
    document.body.classList.add('print-preview');
    root.scrollTop = 0;
    if (!root.dataset.wired) {
      root.dataset.wired = '1';
      root.addEventListener('click', async e => {
        const b = e.target.closest('[data-pa]'); if (!b) return;
        if (b.dataset.pa === 'close') return printClose();
        if (b.dataset.pa === 'print') { document.body.classList.add('printing'); setTimeout(() => window.print(), 60); return; }
        b.disabled = true; const alt = b.innerHTML; b.textContent = 'PDF wird erstellt …';
        try {
          const pdf = await pdfAus(root.querySelector('.print-doc'));
          const name = `${root.dataset.title} ${todayISO()}.pdf`.replace(/[\\/:*?"<>|]/g, '-');
          await saveFile(name, pdf);
        } catch (err) { if (err?.name !== 'AbortError') toast('PDF hat nicht geklappt: ' + err.message, { error: true, ms: 7000 }); }
        finally { b.disabled = false; b.innerHTML = alt; }
      });
    }
  }
  const ladeSkript = src => new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error('Programmteil nicht ladbar (offline?)')); document.head.appendChild(sc); });
  async function pdfAus(el) { // A4-PDF aus dem Druckblatt: Bild je Seite, Seitenumbruch zwischen Zeilen/Abschnitten
    await ladeSkript('vendor/html2canvas.min.js'); await ladeSkript('vendor/jspdf.umd.min.js');
    const W = 760, box = el.getBoundingClientRect(), f = W / box.width;
    const canvas = await window.html2canvas(el, { scale: 2 * f, backgroundColor: '#ffffff', useCORS: true, logging: false, ignoreElements: x => x.tagName === 'IMG' });
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const mmW = 186, pxPerMm = canvas.width / mmW, pageMm = 271, pagePx = pageMm * pxPerMm;
    const k = canvas.width / box.width; // Canvas-Pixel je CSS-Pixel
    const cuts = [...el.querySelectorAll('tr, h2, p, li, .pd-chart, header, .pd-lines, table')].map(x => (x.getBoundingClientRect().bottom - box.top) * k).filter(y => y > 0).sort((a, b) => a - b);
    let y = 0, first = true;
    while (y < canvas.height - 2) {
      let end = Math.min(canvas.height, y + pagePx);
      if (end < canvas.height) { const c = cuts.filter(v => v > y + pagePx * 0.5 && v <= end).pop(); if (c) end = c; }
      const h = end - y, part = document.createElement('canvas');
      part.width = canvas.width; part.height = Math.ceil(h);
      const ctx = part.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, part.width, part.height); ctx.drawImage(canvas, 0, -y);
      if (!first) doc.addPage();
      doc.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', 12, 12, mmW, h / pxPerMm);
      first = false; y = end;
    }
    return doc.output('blob');
  }
  function printClose() { document.body.classList.remove('print-preview', 'printing'); const r = $('#print-root'); if (r) r.innerHTML = ''; }
  window.addEventListener('afterprint', () => { document.body.classList.remove('printing'); });
  function printSheet(sid) {
    const s = S.data.students[sid], c = S.data.classes[s.classId];
    const terms = termsFor(levelOf(c));
    const obs = live(S.data.obs).filter(o => o.studentId === sid).sort((a, b) => a.date.localeCompare(b.date));
    const results = assessmentsOf(c.id).map(a => ({ a, r: resultOf(a.id, sid) })).filter(x => x.r), hp = results.some(x => isPraes(x.a) && x.r.value != null);
    const html = `<p class="pd-sub"><strong>${esc(s.name)}</strong> · ${esc(clsLabel(c))} · Schuljahr ${termCfg().sy}/${String(termCfg().sy + 1).slice(2)}</p>
      <table class="pt"><thead><tr><th>Zeitraum</th><th>Mündlich Ø</th>${c.vocab ? '<th>Vokabeln Ø</th>' : ''}${hp ? '<th>Präsentation Ø</th>' : ''}<th>SoMi</th><th>Schriftlich Ø</th><th>Zeugnis/Stand</th></tr></thead><tbody>
      ${terms.map(t => { const r = calc(s, t, c); return `<tr class="${t.zeugnis ? 'z' : ''}"><td>${t.label}</td><td>${r.mAvg != null ? avgText(r.mAvg, 2, c) : '–'}</td>${c.vocab ? `<td>${r.vAvg != null ? avgText(r.vAvg, 2, c) : '–'}</td>` : ''}${hp ? `<td>${r.pAvg != null ? avgText(r.pAvg, 2, c) : '–'}</td>` : ''}<td>${r.somi != null ? avgText(r.somi, 2, c) : '–'}</td><td>${r.schr != null ? avgText(r.schr, 2, c) : '–'}</td><td><strong>${gradeText(c, r.final)}</strong>${r.override ? ' (korrigiert)' : ''}</td></tr>`; }).join('')}
      </tbody></table>
      <h2>Entwicklung im Schuljahr</h2><div class="pd-chart">${studentChartSVG(s, c, 680, 'sj')}</div>
      ${results.length ? `<h2>Tests, Arbeiten${hp ? ' &amp; Präsentationen' : ''}</h2><table class="pt"><tbody>${results.map(({ a, r }) => `<tr><td>${fmtISO(a.date, true)}</td><td>${esc(a.title)}</td><td>${r.value == null ? 'fehlte' : a.type === 'vokabel' ? `${testPts(a, r)} – ${esc(r.label)}` : esc(r.label)}</td></tr>`).join('')}</tbody></table>` : ''}
      <h2>Beobachtungen</h2>${obs.length ? `<ul>${obs.map(o => `<li><b>${fmtISO(o.date, true)}:</b> ${esc(o.text)}</li>`).join('')}</ul>` : '<p>–</p>'}
      <h2>Gesprächsnotizen</h2><div class="pd-lines"></div>`;
    printDoc('Elternsprechtag', html);
  }
  function zeugnisRows(c, t) { return studentsOf(c.id).map(s => ({ s, r: calc(s, t, c) })); }
  function printConference() {
    const c = ensureClass(); const t = termsFor(levelOf(c)).find(x => x.key === S.zTerm);
    const rows = zeugnisRows(c, t);
    printDoc(`Zeugniskonferenz – ${clsLabel(c)}`, `<p class="pd-sub">${t.label} (${fmtISO(t.from, true)}–${fmtISO(t.to, true)}) · Gewichtung schriftlich 50 % / SoMi 50 %</p>
      <table class="pt"><thead><tr><th>Name</th><th>SoMi</th><th>Schriftl.</th><th>Vorschlag</th><th>Zeugnis</th><th>Korrektur</th><th>Begründung</th></tr></thead><tbody>
      ${rows.map(({ s, r }) => `<tr><td>${esc(s.name)}</td><td>${r.somi != null ? avgText(r.somi, 2, c) : '–'}</td><td>${r.schr != null ? avgText(r.schr, 2, c) : '–'}</td><td>${gradeText(c, r.suggest)}</td><td><strong>${gradeText(c, r.final)}</strong></td><td>${r.dir === 'up' ? '▲ nach oben' : r.dir === 'down' ? '▼ nach unten' : r.override ? 'manuell' : ''}</td><td>${r.override ? esc(r.override.reason || '') : ''}</td></tr>`).join('')}
      </tbody></table>`);
  }
  function printWarned() {
    const sy = termCfg();
    const blocks = classesSorted().map(c => ({ c, list: warnInfo(c).filter(w => w.warned).sort((a, b) => byListPos(a.s, b.s)) })).filter(b => b.list.length);
    printDoc('Gewarnte Schülerinnen und Schüler', `<p class="pd-sub">Schuljahr ${sy.sy}/${String(sy.sy + 1).slice(2)}${sy.warnDeadline ? ` · Frist ${fmtISO(sy.warnDeadline, true)}` : ''}</p>
      ${blocks.length ? blocks.map(b => `<h2>${esc(clsLabel(b.c))}</h2><table class="pt"><thead><tr><th>Name</th><th>Halbjahreszeugnis</th><th>Stand jetzt</th><th>gewarnt am</th></tr></thead><tbody>
        ${b.list.map(w => `<tr><td>${esc(w.s.name)}</td><td>${gradeText(b.c, w.hj1)}</td><td>${gradeText(b.c, w.nowSuggest)}</td><td>${fmtISO(w.warned.date, true)}</td></tr>`).join('')}</tbody></table>`).join('') : '<p>Noch niemand als gewarnt markiert.</p>'}`);
  }
  function exportZeugnis() {
    const c = ensureClass(); const t = termsFor(levelOf(c)).find(x => x.key === S.zTerm);
    const out = [['Kurs', 'Fach', 'Zeitraum', 'Name', 'Mündlich Ø', 'Vokabeln Ø', 'Präsentation Ø', 'SoMi', 'Schriftlich Ø', 'Gesamt', 'Vorschlag', 'Zeugnis', 'Korrektur', 'Begründung']];
    for (const { s, r } of zeugnisRows(c, t)) out.push([c.name, c.subject || '', t.label, s.name, r.mAvg != null ? avgNum(r.mAvg, 2, c) : '', r.vAvg != null ? avgNum(r.vAvg, 2, c) : '', r.pAvg != null ? avgNum(r.pAvg, 2, c) : '', r.somi != null ? avgNum(r.somi, 2, c) : '', r.schr != null ? avgNum(r.schr, 2, c) : '', r.total != null ? avgNum(r.total, 2, c) : '', gradeText(c, r.suggest), gradeText(c, r.final), r.dir === 'up' ? 'nach oben' : r.dir === 'down' ? 'nach unten' : r.override ? 'manuell' : '', r.override?.reason || '']);
    downloadCSV(`Notenheft_${safeName(c.name)}_${safeName(c.subject || '')}_Zeugnis_${t.key}.csv`, out);
  }

  /* ---------- Hinweise auf „Heute“ ---------- */
  function reminderBanner() {
    const r = activeReminder();
    if (!r) return '';
    const missing = sum(r.miss.map(m => m.miss));
    return `<div class="remind"><div class="remind-ic">${icon('bell')}</div><div class="remind-body">
      <strong>Noten KW ${isoWeek(parseISO(r.ws))}: ${plural(missing, 'Eintrag fehlt', 'Einträge fehlen')}</strong>
      <span>in ${r.miss.map(m => esc(m.c.name)).join(', ')}</span>
      <div class="remind-btns"><button type="button" class="btn small primary" data-action="openNoten" data-cid="${r.miss[0].c.id}" data-date="${addDaysISO(r.ws, 4)}">Eintragen</button>
        <button type="button" class="btn small ghost" data-action="snooze" data-ws="${r.ws}">Morgen</button>
        <button type="button" class="btn small ghost" data-action="remindDone" data-ws="${r.ws}">Erledigt</button></div></div></div>`;
  }
  function warnCard() {
    if (!inHJ2()) return '';
    const tc = termCfg(), ws = warnSummary();
    const days = tc.warnDeadline ? diffDays(todayISO(), tc.warnDeadline) : null;
    if (days != null && days < -7) return '';
    if (!ws.total && days != null) return '';
    return `<button type="button" class="banner warn" data-action="openWarn">${icon('bell')}<div><strong>Blaue Briefe${days != null ? ` · Frist ${days >= 0 ? relDays(days) : 'abgelaufen'}` : ' · Frist eintragen'}</strong>
      <span>${ws.open ? `${plural(ws.open, 'Entscheidung', 'Entscheidungen')} offen (abdriftend, noch nicht gewarnt)` : `${plural(ws.total, 'Kind', 'Kinder')} mit Halbjahresnote 4 im Blick`}</span></div>${icon('right')}</button>`;
  }

  /* ---------- Kurse (Registerkarten) ---------- */
  const CTABS = [['ueberblick', 'Überblick', 'chart'], ['muendlich', 'Mündlich', 'edit'], ['tests', 'Arbeiten/Klausuren', 'edit'], ['uebersicht', 'Notenübersicht', 'list'], ['zeugnis', 'Zeugnis', 'award'], ['gewichtung', 'Gewichtung', 'gear'], ['bearbeiten', 'Kurs bearbeiten', 'gear']];
  // Reiter nach Zweck: Wo werden Noten eingetragen, wo nur angesehen?
  const CTAB_GRP = { muendlich: 'ein', tests: 'ein', uebersicht: 'aus' };
  function courseTabsHtml(tab) {
    const btn = ([k, l, ic]) => `<button type="button" data-action="courseTab" data-tab="${k}" class="${tab === k ? 'on' : ''}">${CTAB_GRP[k] ? icon(ic) : ''}${l}</button>`;
    const grp = (g, l) => `<div class="stg ${g}" role="group" aria-label="${l}"><span class="stg-l" aria-hidden="true">${l}</span><div>${CTABS.filter(x => CTAB_GRP[x[0]] === g).map(btn).join('')}</div></div>`;
    const one = k => btn(CTABS.find(x => x[0] === k));
    return one('ueberblick') + grp('ein', 'Noten eintragen') + grp('aus', 'Noten ansehen') + one('zeugnis') + one('gewichtung');
  }
  function courseRegister(activeId) {
    if (!activeId) return '';
    return `<div class="course-back"><button type="button" class="btn small ghost" data-action="openCourse" data-cid="">${icon('left')} Alle Kurse</button></div>`;
  }
  function courseRegisterAlt(activeId) {
    const cs = classesSorted();
    return `<div class="course-tabs-row reg">
      <button type="button" class="ctab all ${!activeId ? 'on' : ''}" data-action="openCourse" data-cid="">${icon('grid')}Alle</button>
      ${cs.map(c => `<button type="button" class="ctab ${c.id === activeId ? 'on' : ''}" ${ccStyle(c)} data-action="openCourse" data-cid="${c.id}"><i></i>${esc(c.name)}<small>${esc(c.subject || '')}</small></button>`).join('')}
      <button type="button" class="ctab add" data-action="newClass" aria-label="Neuen Kurs anlegen">${icon('plus')}</button></div>`;
  }
  // Fahne hinter dem Kurs: Englisch → Union Jack, Deutsch → Deutschland
  const FLAG_UK = '<svg class="flag" viewBox="0 0 60 30" aria-label="Englisch"><clipPath id="fuk"><path d="M0 0v30h60V0z"/></clipPath><clipPath id="fuk2"><path d="M30 15h30v15zv15H0zH0V0zV0h30z"/></clipPath><g clip-path="url(#fuk)"><path d="M0 0v30h60V0z" fill="#012169"/><path d="M0 0l60 30m0-30L0 30" stroke="#fff" stroke-width="6"/><path d="M0 0l60 30m0-30L0 30" clip-path="url(#fuk2)" stroke="#C8102E" stroke-width="4"/><path d="M30 0v30M0 15h60" stroke="#fff" stroke-width="10"/><path d="M30 0v30M0 15h60" stroke="#C8102E" stroke-width="6"/></g></svg>';
  const FLAG_DE = '<svg class="flag" viewBox="0 0 5 3" aria-label="Deutsch"><path d="M0 0h5v1H0z" fill="#000"/><path d="M0 1h5v1H0z" fill="#DD0000"/><path d="M0 2h5v1H0z" fill="#FFCE00"/></svg>';
  const flagOf = c => { const t = `${c?.name || ''} ${c?.subject || ''}`; return /englisch/i.test(t) ? FLAG_UK : /deutsch/i.test(t) ? FLAG_DE : ''; };
  function viewKurse() {
    const cs = classesSorted();
    if (S.courseId) {
      const c = S.data.classes[S.courseId];
      if (c && !c.deleted) return viewCourse(c);
      S.courseId = null;
    }
    let html = pageHead('Kurse', cs.length ? `${plural(cs.length, 'Kurs', 'Kurse')} · ${sum(cs.map(weeklyHours))} Wochenstunden` : '', `<button type="button" class="btn small" data-action="newClass">${icon('plus')} Kurs</button>`);
    if (!cs.length) return html + emptyState('Noch keine Kurse', 'Importiere die Ganzjahresplanung (Reiter „Jahr“) oder lege Kurse von Hand an. Die Namen der Kinder kannst du direkt aus Excel einfügen.', `<button type="button" class="btn primary" data-action="newClass">${icon('plus')} Kurs anlegen</button>`);
    html += `<div class="seg full kurse-seg"><button type="button" data-action="kurseTab" data-t="kurse" class="${S.kurseTab !== 'sicherung' ? 'on' : ''}">${icon('users')} Kurse</button><button type="button" data-action="kurseTab" data-t="sicherung" class="${S.kurseTab === 'sicherung' ? 'on' : ''}">${icon('save')} Sicherung</button></div>`;
    if (S.kurseTab === 'sicherung') return html + `<section class="panel">
        <h2>${icon('cloud')} In OneDrive sichern</h2>
        <p class="muted small">Wie die automatische Sicherung am PC (montags und donnerstags): verschlüsselte Sicherung und Excel-Datei mit Namen in <b>Klausuren &amp; Noten → Notenheft-Sicherung → Schuljahr → Halbjahr → Kalenderwoche</b>. Auf Knopfdruck erledigt das der PC beim nächsten stündlichen Lauf – er muss dafür an sein.</p>
        ${(() => { const x = S.pcSich, a = S.device.sichAnfrage;
          const letzte = x ? `<p class="ok-t small">${icon('check')} Letzte Sicherung: ${fmtShort(x.zeit.slice(0, 10))} ${x.zeit.slice(11, 16)} Uhr · ${esc(x.ordner.replace(/\\/g, ' › '))}${x.excel ? ' · mit Excel' : ` · <b>${esc(x.info || 'ohne Excel')}</b>`}</p>` : ghReady() ? '<p class="muted small">Letzte Sicherung wird geladen …</p>' : '';
          const wartet = a && (!x || new Date(x.zeit).getTime() < a) ? `<p class="warn-t small">Angefordert ${fmtDate(new Date(a))} ${new Date(a).toTimeString().slice(0, 5)} Uhr – der PC sichert beim nächsten Lauf.</p>` : '';
          return letzte + wartet; })()}
        <button type="button" class="btn primary" data-action="onedriveSichern" ${ghReady() ? '' : 'disabled'}>${icon('cloud')} Jetzt in OneDrive sichern</button>
        ${ghReady() ? '' : '<p class="muted small">Dafür muss die Synchronisierung über GitHub eingerichtet sein.</p>'}</section>
      <section class="panel">
        <h2>${icon('sheet')} Noten als Excel</h2>
        <p class="muted small">Eine Datei mit einem Blatt „Übersicht“ und je Kurs einem Blatt: Namen, Ø mündlich mit Tendenz, SoMi, schriftlich, Vorschlag und Zeugnisnote je Halbjahr, alle Arbeiten und Tests sowie die mündlichen Noten je Woche. Die Datei entsteht nur auf diesem Gerät und enthält Klarnamen – sicher aufbewahren.</p>
        <button type="button" class="btn primary" data-action="notenExcel">${icon('download')} Excel-Datei speichern</button></section>
      <section class="panel">
        <h2>${icon('shield')} Verschlüsselte Sicherung</h2>
        <p class="muted small">Alle Daten samt Namensliste, nur mit deinem Notenheft-Passwort lesbar. Damit lässt sich alles wiederherstellen (Mehr → Sicherung einspielen). Zusätzlich legt der PC montags und donnerstags automatisch eine Sicherung und eine Excel-Datei mit Namen in deinen OneDrive (Klausuren &amp; Noten → Notenheft-Sicherung → Schuljahr → Halbjahr → Kalenderwoche).</p>
        <button type="button" class="btn" data-action="backupDownload">${icon('download')} Verschlüsselte Sicherung speichern</button></section>`;
    html += courseRegister(null);
    const [hf, ht] = rangeFor('hj');
    html += `<div class="course-grid">${cs.map(c => {
      const nl = nextLessons(c.id, 1)[0];
      const ex = upcomingExams(c.id, 90)[0];
      const n = studentsOf(c.id).length;
      const avgs = overviewRows(c, hf, ht).map(r => r.st.avg).filter(x => x != null);
      return `<button type="button" class="course-card" ${ccStyle(c)} data-action="openCourse" data-cid="${c.id}">
        <div class="cc-head"><span class="cc-name">${esc(c.name)}</span><span class="cc-subj">${esc(c.subject || '')}${flagOf(c)}</span><span class="cc-level">${levelLabel(c)}</span></div>
        <div class="cc-meta"><span>${weeklyHours(c)} Std./Woche</span><span>${plural(n, 'Kind', 'Kinder')}</span>${avgs.length ? `<span>Ø ${avgText(mean(avgs), 2, c)}</span>` : ''}</div>
        <div class="cc-lines">
          ${nl ? `<span>${icon('clock')}Nächste Stunde ${nl.date === todayISO() ? 'heute' : fmtShort(nl.date)}${nl.cancelled ? ' · <b class="x">entfällt</b>' : ''}</span>` : ''}
          ${ex ? `<span class="e">${icon('exam')}${esc(shortKind(ex.kind))} ${relDays(examInfo(ex).days)} · noch ${examInfo(ex).lessons ?? 0} Std.</span>` : ''}
        </div>
      </button>`;
    }).join('')}</div>`;
    return html;
  }
  function viewCourse(c) {
    S.classId = c.id;
    let tab = S.courseTab === 'schueler' || S.courseTab === 'stundenplan' ? 'bearbeiten' : CTABS.some(x => x[0] === S.courseTab) ? S.courseTab : 'ueberblick';
    let html = `<div class="chead cdark" ${ccStyle(c)}>
        <div class="ch-top">
          <button type="button" class="icon-btn ch-back" data-action="openCourse" data-cid="" aria-label="Alle Kurse" title="Alle Kurse">${icon('left')}<span class="sr">Alle Kurse</span></button>
          <i class="ch-bar" aria-hidden="true"></i>
          <div class="ch-t"><h1>${esc(c.name)} <span>${esc(c.subject || '')}</span></h1><p>${levelLabel(c)} · ${plural(studentsOf(c.id).length, 'Kind', 'Kinder')}${c.room ? ` · ${esc(c.room)}` : ''} · ${weeklyHours(c)} Std./Woche</p></div>
          <button type="button" class="icon-btn ${tab === 'bearbeiten' ? 'on' : ''}" data-action="courseTab" data-tab="bearbeiten" aria-label="Kurs bearbeiten" title="Kurs bearbeiten: Kinder, Stunden, Einstellungen">${icon('gear')}</button>
        </div>
        ${courseKpis(c)}
        <div class="subtabs">${courseTabsHtml(tab)}</div>
      </div>`;
    if (tab === 'muendlich') html += viewErfassen();
    else if (tab === 'tests') html += viewLeistungen();
    else if (tab === 'uebersicht') html += viewUebersicht();
    else if (tab === 'zeugnis') html += viewZeugnis();
    else if (tab === 'gewichtung') html += viewGewichtung(c);
    else if (tab === 'bearbeiten') html += `<h2 class="sub-h">${icon('users')} Kinder</h2>` + courseStudents(c) + `<h2 class="sub-h">${icon('clock')} Stunden im Stundenplan</h2>` + courseSlots(c) + `<h2 class="sub-h">${icon('gear')} Einstellungen</h2>` + courseEdit(c);
    else html += courseOverview(c);
    return html;
  }
  function courseKpis(c) { // die 1–3 wichtigsten Zahlen des Kurses für den Kopf
    const [hf, ht] = rangeFor('hj');
    const avgs = overviewRows(c, hf, ht).map(r => r.st.avg).filter(x => x != null);
    const k = [];
    if (!c.noOral && avgs.length) k.push(`<div class="ch-k"><b>${avgText(mean(avgs), 1, c)}</b><span>Ø mündlich</span></div>`);
    const ws = weekKey(todayISO()), st = weekCourseStatus(ws).find(x => x.c.id === c.id);
    if (st) k.push(`<button type="button" class="ch-k" data-action="courseTab" data-tab="muendlich"><b class="${st.miss ? 'o' : ''}">${st.miss || icon('check')}</b><span>${st.miss ? 'fehlen' : 'fertig'} KW ${isoWeek(parseISO(ws))}</span></button>`);
    const ex = upcomingExams(c.id, 365)[0];
    if (ex) { const inf = examInfo(ex); k.push(`<button type="button" class="ch-k" data-action="editEvent" data-eid="${ex.id}"><b>${inf.lessons ?? inf.days}</b><span>${inf.lessons != null ? 'Std.' : 'Tage'} bis ${esc(shortKind(ex.kind))}</span></button>`); }
    return k.length ? `<div class="ch-kpis">${k.join('')}</div>` : '';
  }
  function courseOverview(c) {
    const st = courseStats(c.id);
    const exams = upcomingExams(c.id, 365);
    const t = todayISO();
    const aus = live(S.data.events).filter(e => e.type === 'ausfall' && (e.classId === c.id || !e.classId) && e.date >= st.from && e.date <= st.to)
      .filter(e => e.classId === c.id || lessonsOn(e.date, c.id).length || freeReason(e.date) === null && (c.slots || []).some(s => s.wd === wdOf(e.date) + 1))
      .sort((a, b) => a.date.localeCompare(b.date));
    const nl = nextLessons(c.id, 5);
    const pct = x => st.soll ? Math.round(x / st.soll * 100) : 0;
    const cTodos = openTodos().filter(x => x.classId === c.id).sort(todoSort);
    return `<section class="section"><div class="section-head"><h2>${picto('todo', 'sm')} To-dos</h2><span class="head-links"><button type="button" class="link" data-action="newTodo" data-cid="${c.id}" data-date="">${icon('plus')} To-do</button><button type="button" class="link" data-action="todoFilterGo" data-f="${c.id}">Alle ${icon('right')}</button></span></div>
        ${todoList(cTodos, { course: false }, 'Für diesen Kurs ist nichts offen.')}</section>
      <section class="section"><div class="section-head"><h2>Prüfungen</h2><button type="button" class="link" data-action="newEvent" data-cid="${c.id}" data-type="pruefung">${icon('plus')} Prüfung</button></div>
        ${(() => { const x = examsLeft(c); return `<div class="sumbar">
          <div class="sum-item exam ${x.open ? '' : 'zero'}"><strong>${x.open}</strong><span>noch offen bis Halbjahresende</span></div>
          <div class="sum-item less ${Math.min(x.open, x.planned) ? '' : 'zero'}"><strong>${Math.min(x.open, x.planned)}</strong><span>davon terminiert</span></div>
          <div class="sum-item aus ${x.unplanned ? '' : 'zero'}"><strong>${x.unplanned}</strong><span>nicht terminiert</span></div></div>
          <p class="muted small pad">${x.hj === 'HJ1' ? '1.' : '2.'} Halbjahr: ${plural(x.need, 'Arbeit', 'Arbeiten')} vorgesehen, ${x.written} geschrieben.</p>`; })()}
        ${exams.length ? `<div class="glist">${exams.map(examTile).join('')}</div>` : '<p class="empty-line">Keine anstehenden Prüfungen.</p>'}
      </section>
      <section class="section"><div class="section-head"><h2>Nächste Stunden</h2><button type="button" class="link" data-action="newEvent" data-cid="${c.id}" data-type="ausfall">${icon('ban')} Ausfall</button></div>
        ${nl.length ? `<div class="glist">${nl.map(l => lessonCard(l, { showDate: true })).join('')}</div>` : '<p class="empty-line">Keine Stunden gefunden – trage über das Zahnrad die Unterrichtszeiten ein.</p>'}
      </section>
      ${aus.length ? `<section class="section"><div class="section-head"><h2>Ausfälle bis ${st.next ? esc(st.next.name) : fmtISO(st.to)}</h2></div>${(() => {
        const up = aus.filter(e => e.date >= t), past = aus.filter(e => e.date < t);
        const row = e => `<button type="button" class="mini-row ${e.date < t ? 'past' : ''}" data-action="editEvent" data-eid="${e.id}" ${ccStyle(c)}><span class="dot ${e.classId ? '' : 'all'}"></span><span class="mini-date">${fmtShort(e.date)}</span><span class="mini-text">${e.classId ? '' : '<strong>ganzer Tag</strong> – '}${esc(e.note || 'Ausfall')}</span></button>`;
        return (up.length ? `<div class="mini-list">${up.map(row).join('')}</div>` : '<p class="empty-line">Keine weiteren Ausfälle geplant.</p>')
          + (past.length ? `<details class="past-aus"><summary>${plural(past.length, 'vergangener Ausfall', 'vergangene Ausfälle')}</summary><div class="mini-list">${past.map(row).join('')}</div></details>` : '');
      })()}</section>` : ''}`;

  }
  // Drag & Drop in der Namensliste: Griff festhalten, ziehen, loslassen → neue Listenreihenfolge (pos)
  (function dndInit() {
    let drag = null;
    document.addEventListener('pointerdown', e => {
      const h = e.target.closest('.stud-list[data-dnd] .drag-h'); if (!h) return;
      const li = h.closest('li'), ul = li.parentElement;
      e.preventDefault();
      drag = { li, ul, y0: e.clientY, id: e.pointerId };
      li.classList.add('dragging');
      try { h.setPointerCapture(e.pointerId); } catch { /* egal */ }
    });
    document.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      e.preventDefault();
      const { li, ul } = drag;
      const sibs = [...ul.children].filter(x => x !== li);
      const before = sibs.find(x => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; }) || null;
      if (before !== li.nextElementSibling) ul.insertBefore(li, before);
    }, { passive: false });
    const end = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const { li, ul } = drag; drag = null;
      li.classList.remove('dragging');
      const ids = [...ul.children].map(x => x.dataset.sid);
      if (ids.every((sid, i) => S.data.students[sid]?.pos === i + 1)) return;
      commit(d => ids.forEach((sid, i) => { const st = d.students[sid]; if (st && st.pos !== i + 1) d.students[sid] = Object.assign({}, st, { pos: i + 1, updatedAt: now() }); }));
      toast('Reihenfolge gespeichert');
    };
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  })();
  function courseStudents(c) {
    const sts = studentsOf(c.id);
    const others = classesSorted().filter(o => o.id !== c.id && studentsOf(o.id).length);
    return `<section class="panel">
        <h3>${plural(sts.length, 'Kind', 'Kinder')}</h3>
        ${sts.length > 1 ? '<p class="muted small">Reihenfolge wie in der echten Klassenliste: Kind am Griff ☰ festhalten und verschieben. Beim Sortieren nach Nachname entscheidet sie, wenn Nachnamen gleich anfangen (z. B. „H.“ für Halde und Hilde).</p>' : ''}
        ${sts.length ? `<ul class="stud-list" data-dnd="${c.id}">${sts.map(s => `<li data-sid="${s.id}"><span class="drag-h" aria-label="Verschieben" title="Verschieben">☰</span><span>${esc(s.name)} <small class="muted">${esc(s.km || s.code || '')}</small></span>
          <button type="button" class="icon-btn plain" data-action="renameStudent" data-sid="${s.id}" aria-label="${esc(s.name)} umbenennen">${icon('pencil')}</button>
          <button type="button" class="icon-btn plain" data-action="deleteStudent" data-sid="${s.id}" aria-label="${esc(s.name)} entfernen">${icon('trash')}</button></li>`).join('')}</ul>` : '<p class="muted small">Noch keine Kinder eingetragen.</p>'}
        <form data-submit="addStudents">
          <label class="field"><span>Kinder hinzufügen – ein Name pro Zeile (auch aus Excel einfügbar)</span><textarea name="names" rows="4" placeholder="Anna M.&#10;Ben K."></textarea></label>
          <button type="submit" class="btn primary">${icon('plus')} Hinzufügen</button>
        </form>
        <div class="btnrow"><label class="btn file-btn">${icon('sheet')} Aus Kürzel-Tabelle übernehmen<input type="file" accept=".xlsx" data-change="importKuerzel"></label></div>
        <p class="muted small">Liest aus deiner Kürzel-Tabelle nur Vorname, Nachname und „Kürzel (final)“. Mit diesen Kürzeln ordnet das Notenheft die Noten aus dem Klausurmanager automatisch zu.</p>
        ${others.length ? `<div class="copy-from"><label class="field"><span>… oder Liste aus einem anderen Kurs übernehmen</span>
          <select data-change="copyStudents"><option value="">Kurs wählen …</option>${others.map(o => `<option value="${o.id}">${esc(clsLabel(o))} (${studentsOf(o.id).length})</option>`).join('')}</select></label></div>` : ''}
        <p class="muted small">Die Namen bleiben nur auf deinen Geräten. Online liegen nur die Kürzel. Vorname und Anfangsbuchstabe reichen meist aus.</p>
      </section>`;
  }
  function courseSlots(c) {
    const P = periods();
    const opts = sel => P.map((p, i) => `<option value="${i + 1}" ${i + 1 === sel ? 'selected' : ''}>${i + 1}. (${esc(p.start)})</option>`).join('');
    const slots = [...(c.slots || [])].sort((a, b) => a.wd - b.wd || a.from - b.from);
    return `<section class="panel">
        <h3>Wöchentliche Stunden</h3>
        ${slots.length ? `<ul class="slot-list">${slots.map(s => {
          const t = periodTimes(s.from, s.to, s.wd);
          const past = s.validTo && s.validTo < todayISO();
          const valid = s.validFrom || s.validTo ? ` · ${s.validFrom ? 'ab ' + fmtISO(s.validFrom) : ''}${s.validFrom && s.validTo ? ' ' : ''}${s.validTo ? 'bis ' + fmtISO(s.validTo) : ''}` : '';
          return `<li ${ccStyle(c)} class="${past ? 'past' : ''}"><span class="slot-day">${WD[s.wd - 1]}</span><span class="slot-p">${pLabel(s.from, s.to)}<small>${esc(t.start)}–${esc(t.end)}${s.room ? ' · ' + esc(s.room) : ''}${valid}</small></span>
            <button type="button" class="icon-btn plain" data-action="deleteSlot" data-wd="${s.wd}" data-from="${s.from}" data-vf="${s.validFrom || ''}" aria-label="Entfernen">${icon('trash')}</button></li>`;
        }).join('')}</ul>` : '<p class="muted small">Noch keine Stunden eingetragen.</p>'}
        <form data-submit="addSlot" class="slot-form">
          <label class="field"><span>Tag</span><select name="wd">${WD.slice(0, 5).map((w, i) => `<option value="${i + 1}">${WD_LONG[i]}</option>`).join('')}</select></label>
          <label class="field"><span>von Stunde</span><select name="from">${opts(1)}</select></label>
          <label class="field"><span>bis Stunde</span><select name="to">${opts(1)}</select></label>
          <label class="field"><span>Raum</span><input name="room" placeholder="${esc(c.room || 'optional')}" maxlength="20"></label>
          <button type="submit" class="btn primary">${icon('plus')} Hinzufügen</button>
        </form>
      </section>`;
  }
  function courseEdit(c) {
    return `<section class="panel">
        <label class="field"><span>Kurs / Klasse</span><input data-change="className" value="${esc(c.name)}" maxlength="40"></label>
        <label class="field"><span>Fach</span><input data-change="classSubject" value="${esc(c.subject || '')}" maxlength="40" placeholder="optional"></label>
        <label class="field"><span>Raum</span><input data-change="classRoom" value="${esc(c.room || '')}" maxlength="20" placeholder="optional"></label>
        <label class="field"><span>Stufe (bestimmt Halbjahre/Quartale und Noten bzw. Punkte)</span><select data-change="classLevel">${LEVELS.map(([k, l]) => `<option value="${k}" ${levelOf(c) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field"><span>Mündliche Noten</span><select data-change="classGradeMode"><option value="woche" ${weeklyMode(c) ? 'selected' : ''}>einmal pro Woche (Standard)</option><option value="stunde" ${weeklyMode(c) ? '' : 'selected'}>für einzelne Unterrichtsstunden</option></select></label>
        <label class="field"><span>Kurs übernommen am (leer = eigener Kurs von Schuljahresbeginn an)</span><input type="date" data-change="classTakeover" value="${esc(c.takeover || '')}"></label>
        ${c.takeover ? `<p class="muted small">${takeoverOf(c) ? 'Arbeiten des Vorgängers unter Arbeiten/Klausuren mit „Vorgänger-Arbeit“ eintragen, seine SoMi-Noten unter Zeugnis in der Spalte „SoMi Vorgänger“. Die SoMi zählt anteilig nach Schulwochen ohne Ferien.' : 'Das Datum liegt nicht im laufenden Schuljahr und wirkt sich nicht aus.'}</p>` : ''}
        <label class="field"><span>Klassenarbeiten/Klausuren pro Halbjahr</span><select data-change="classExams"><option value="">automatisch (${examsRequired(c, 'HJ1')} im 1. / ${examsRequired(c, 'HJ2')} im 2. Halbjahr)</option>${[1, 2, 3, 4].map(n => `<option value="${n}" ${c.examsPerHj === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" data-change="classNoOral" ${c.noOral ? 'checked' : ''}><span>Keine mündlichen Noten mehr eintragen (zählt nicht mehr bei fehlenden Noten und Erinnerungen)</span></label>
        <label class="check"><input type="checkbox" data-change="classVocab" ${c.vocab ? 'checked' : ''}><span>Vokabeltests in diesem Kurs (zählen ${gewOf(c).vok} % der SoMi-Note, änderbar im Reiter „Gewichtung“)</span></label>
        <div class="field"><span>Farbe</span><div class="swatches">${COLORS.map(col => `<button type="button" class="swatch ${col === c.color ? 'on' : ''}" style="--sw:${col}" data-action="setColor" data-color="${col}" aria-label="Farbe ${col}"></button>`).join('')}</div></div>
      </section>
      <section class="panel">
        <h3>Kurs löschen</h3>
        <p class="muted small">Löscht den Kurs mit allen Kindern, Noten und kursbezogenen Terminen – auch auf deinen anderen Geräten.</p>
        <button type="button" class="btn danger" data-action="deleteClass" data-cid="${c.id}">${icon('trash')} Kurs löschen</button>
      </section>`;
  }

  /* ---------- Mehr / Einstellungen ---------- */
  /* ---------- Mehrarbeit: Vertretungen gegen ersatzlos ausgefallene Stunden, je Kalendermonat ---------- */
  const MA_SCHWELLE = 4;
  const maList = () => live(S.data.mehrarbeit);
  const maHours = m => Math.max(1, (m.to || m.from) - m.from + 1);
  const maDone = m => m.date < todayISO() || m.date === todayISO() && m.end && tsOf(m.date, m.end) <= now();
  const monthEnd = ym => addDaysISO(toISO(new Date(+ym.slice(0, 4), +ym.slice(5, 7), 1)), -1);
  const monthLabel = ym => `${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
  function ausfallRows(from, to) { // eigene ausgefallene Stunden, je Ausfall-Eintrag und Tag
    const rows = new Map();
    for (let d = from; d <= to; d = addDaysISO(d, 1)) for (const l of lessonsOn(d)) {
      if (!l.cancelled || !l.ausfall || l.away) continue;
      for (const a of (l.ausfaelle?.length ? l.ausfaelle : [{ ev: l.ausfall, from: l.from, to: l.to }])) {
        const k = a.ev.id + '|' + d;
        if (!rows.has(k)) rows.set(k, { ev: a.ev, date: d, ls: [] });
        rows.get(k).ls.push({ cls: l.cls, from: a.from, to: a.to, hours: a.to - a.from + 1 });
      }
    }
    return [...rows.values()].map(r => ({ ...r, hours: sum(r.ls.map(l => l.hours)) }));
  }
  // Wöchentliche Untis-Stunden ohne Notenheft-Kurs (z. B. LW, nicht GD/Bereitschaft): zählen wie ein Kurs.
  // Entfällt eine davon laut Untis, hat das immer dienstliche Gründe: anrechenbar, wird nicht gegengerechnet.
  const isGD = x => /^(gd|gottesdienst)$/i.test(String(x.fach || x.titel || '').trim());
  function regelAusfall(d) {
    if (!untisCals().length || freeReason(d)) return [];
    const U = untisData(), base = planLessonsOn(d), out = [];
    for (const t of U.byDate.get(d) || []) {
      if (!t.entfall || !t.titel || isBer(t) || isGD({ fach: t.titel }) || !U.regular.has(untisKey(t))) continue;
      const time = t.start.slice(11, 16), endT = (t.ende || t.start).slice(11, 16);
      if (base.some(l => overlapMin(l.start, l.end, time, endT) > 0)) continue; // eigener Kurs: läuft über die Ausfälle
      const pr = periodRange(time, endT, d); if (!pr) continue;
      const fach = t.titel.replace(/\s+/g, ' ').trim(), prev = out[out.length - 1];
      if (prev && prev.fach === fach && prev.to + 1 === pr[0]) { prev.to = pr[1]; prev.end = endT; continue; }
      out.push({ date: d, fach, from: pr[0], to: pr[1], start: time, end: endT });
    }
    return out.map(x => ({ ...x, hours: Math.max(1, Math.round((tmin(x.end) - tmin(x.start)) / 45)) }));
  }
  function maMonthStats(ym) {
    const from = ym + '-01', to = monthEnd(ym);
    const ma = maList().filter(m => m.date >= from && m.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.from - b.from);
    const aus = ausfallRows(from, to), regAus = [];
    for (let d = from; d <= to; d = addDaysISO(d, 1)) regAus.push(...regelAusfall(d));
    const plus = sum(ma.filter(m => m.zaehlt !== false).map(maHours)), minus = sum(aus.filter(r => ausGrund(r.ev) === 'ersatzlos').map(r => r.hours));
    return { from, to, ma, aus, regAus, plus, minus, saldo: plus - minus, offen: ma.filter(m => m.zaehlt !== false && !maDone(m)).length, ohneKuerzel: ma.filter(m => m.zaehlt !== false && !m.fuer).length };
  }
  const ausGrund = e => e.grund || (e.ersatzlos ? 'ersatzlos' : ''); // '' | 'dienstlich' | 'ersatzlos' | 'krank'
  const ausUntis = e => !!e.untis || String(e.id).startsWith('untis-');
  const ausOffen = e => ausUntis(e) && !ausGrund(e) && !e.terminId; // Entfall laut WebUntis, noch nicht entschieden
  const AUS_G = [['dienstlich', 'dienstlich'], ['ersatzlos', 'ersatzlos'], ['krank', 'krank']];
  function ausWahl(r) { // drei Knöpfe + was die Wahl bewirkt
    const g = ausGrund(r.ev), offen = ausOffen(r.ev);
    const wirkung = g === 'ersatzlos' ? `steht im Antrag: −${r.hours} Std.` : offen ? 'noch offen – zählt bis dahin als dienstlich (Iststunde, nicht im Antrag)' : 'zählt als Iststunde · nicht im Antrag';
    return `<div class="aus-wahl"><div class="seg aus-seg">${AUS_G.map(([k, l]) => `<button type="button" data-action="maGrundSet" data-eid="${esc(r.ev.id)}" data-g="${k}" class="${k === g || (k === 'dienstlich' && !g && !offen) ? 'on ' + k : ''}">${l}</button>`).join('')}</div>
      <small class="aus-wirk ${g === 'ersatzlos' ? 'minus' : offen ? 'offen' : ''}">${wirkung}</small></div>`;
  }
  const maAlt = () => { const sy = termCfg().start; return maList().filter(m => m.date < sy); };
  function maText(ym) {
    const st = maMonthStats(ym);
    const z = st.ma.filter(m => m.zaehlt !== false);
    const lines = [`Mehrarbeit ${monthLabel(ym)}`, '', 'Datum\tStunde\tvertretene Lehrkraft\tKlasse\tFach\tStd.'];
    for (const m of z) lines.push(`${fmtISO(m.date, true)}\t${pLabel(m.from, m.to)}\t${m.fuer || '?'}\t${m.klassen || ''}\t${m.fach || ''}\t${maHours(m)}`);
    lines.push('', `Mehrarbeit: ${st.plus} Std.`);
    const ers = st.aus.filter(r => ausGrund(r.ev) === 'ersatzlos');
    if (ers.length) {
      lines.push('', 'Ersatzlos ausgefallen (gegengerechnet):');
      for (const r of ers) lines.push(`${fmtISO(r.date, true)}\t${r.ls.map(l => `${pLabel(l.from, l.to)} ${clsLabel(l.cls)}`).join(', ')}\t${r.ev.note || 'Ausfall'}\t${r.hours}`);
      lines.push(`Ersatzlos ausgefallen: ${st.minus} Std.`);
    }
    lines.push('', `Verrechnet: ${st.saldo} Std.`);
    return lines.join('\n');
  }
  function viewMehrarbeit() {
    const ym = S.maMonth || todayISO().slice(0, 7), st = maMonthStats(ym), t = todayISO();
    const nav = `<div class="day-nav">
        <button type="button" class="icon-btn" data-action="maMonth" data-step="-1" aria-label="Vorheriger Monat">${icon('left')}</button>
        ${ym === t.slice(0, 7) ? '' : '<button type="button" class="btn small" data-action="maMonth" data-step="0">Aktuell</button>'}
        <button type="button" class="icon-btn" data-action="maMonth" data-step="1" aria-label="Nächster Monat">${icon('right')}</button></div>`;
    let html = pageHead('Mehrarbeit', `${monthLabel(ym)} · Vertretungen minus ersatzlos ausgefallene Stunden`, nav);
    const alt = maAlt();
    if (alt.length) html += `<div class="ma-hint warn">${icon('info')}<span>Es sind noch ${plural(alt.length, 'Vertretung', 'Vertretungen')} aus dem letzten Schuljahr gespeichert. Können sie gelöscht werden?</span><button type="button" class="btn small" data-action="maAltLoeschen">Löschen …</button></div>`;
    const ok = st.saldo >= MA_SCHWELLE;
    html += glance([
      { value: String(st.plus), label: 'Std. Mehrarbeit', tone: st.plus ? 'less' : 'less zero', action: 'scrollTo', data: 'data-target="ma-vertr"' },
      { value: st.minus ? '−' + st.minus : '0', label: 'ersatzlos ausgefallen', tone: st.minus ? 'term' : 'term zero', action: 'scrollTo', data: 'data-target="ma-aus"' },
      { value: String(st.saldo), label: 'verrechnet', tone: ok ? 'tdo' : 'tdo zero', action: 'scrollTo', data: 'data-target="ma-antrag"' },
      { value: ok ? '✓' : String(Math.max(0, MA_SCHWELLE - st.saldo)), label: ok ? 'Antrag möglich' : `fehlen bis ${MA_SCHWELLE} Std.`, tone: ok ? 'exam' : 'exam zero', action: 'scrollTo', data: 'data-target="ma-antrag"' }
    ], true);
    if (st.offen) html += `<p class="muted small ma-note">${plural(st.offen, 'Stunde ist', 'Stunden sind')} noch nicht gehalten (geplant) und schon mitgezählt.</p>`;
    if (st.ohneKuerzel) html += `<div class="ma-hint">${icon('edit')}<span>Bei ${plural(st.ohneKuerzel, 'Vertretung', 'Vertretungen')} fehlt das Kürzel der vertretenen Lehrkraft – das steht nicht im Untis-Kalender. Antippen und eintragen.</span></div>`;
    // Vertretungen
    html += `<section class="section" id="ma-vertr"><div class="section-head"><h2>${picto('lesson', 'sm')} Vertretungen &amp; zusätzliche Stunden</h2><button type="button" class="link" data-action="maNew">${icon('plus')} Nachtragen</button></div>`;
    html += st.ma.length ? `<div class="ev-list">${st.ma.map(m => `<div class="ma-row ${m.zaehlt === false ? 'off' : ''} ${maDone(m) ? '' : 'plan'}">
        <label class="ma-chk" title="zählt als Mehrarbeit"><input type="checkbox" data-change="maZaehlt" data-id="${esc(m.id)}" ${m.zaehlt !== false ? 'checked' : ''}></label>
        <button type="button" class="ma-main" data-action="maOpen" data-mid="${esc(m.id)}">
          <span class="ev-date"><b>${WD[wdOf(m.date)]}</b>${fmtISO(m.date)}</span>
          <span class="ev-main"><strong>${esc(m.fach || 'Stunde')}${m.klassen ? ' · ' + esc(m.klassen) : ''}</strong>
            <small>${pLabel(m.from, m.to)} · ${m.fuer ? 'für ' + esc(m.fuer) : '<b class="ma-miss">Kürzel fehlt</b>'}${m.ber ? ' · Bereitschaft' : ''}${m.neben ? ' · <b>Nebenaufsicht – zählt nicht</b>' : ''}${m.ort ? ' · ' + esc(m.ort) : ''}${maDone(m) ? '' : ' · geplant'}${m.quelle === 'hand' ? ' · nachgetragen' : ''}</small></span>
          <span class="ev-right"><b>${maHours(m)}</b><small>Std.</small></span></button></div>`).join('')}</div>`
      : `<p class="empty-line">In diesem Monat keine Vertretungen${ym + '-01' < MA_START ? ' (gespeichert wird ab November 2026)' : ''}.</p>`;
    html += '</section>';
    // Ausfälle
    html += `<section class="section" id="ma-aus"><div class="section-head"><h2>${picto('ausfall', 'sm')} Ausgefallene Stunden</h2><button type="button" class="link" data-action="maKrank">${icon('plus')} Krank …</button></div>
      <p class="muted small ma-note"><b>dienstlich</b> (Klassenfahrt, Konferenz …) und <b>krank</b> zählen als Iststunde und stehen nicht im Antrag. Nur <b>ersatzlos</b> (echter Ausfall ohne anderes Dienstgeschäft) steht in der Spalte „ausgefallene Stunde“ und wird abgezogen.</p>`;
    const nOffen = st.aus.filter(r => ausOffen(r.ev)).length;
    if (nOffen) html += `<div class="ma-hint">${icon('info')}<span>${plural(nOffen, 'Ausfall', 'Ausfälle')} laut WebUntis noch nicht entschieden – erwähnen (ersatzlos) oder nicht?</span></div>`;
    html += st.aus.length ? `<div class="ev-list">${st.aus.map(r => { const g = ausGrund(r.ev); return `<div class="ma-row aus ${g === 'ersatzlos' ? '' : 'off'} ${ausOffen(r.ev) ? 'offen' : ''}">
        <span class="ma-main"><span class="ev-date"><b>${WD[wdOf(r.date)]}</b>${fmtISO(r.date)}</span>
          <span class="ev-main"><strong>${r.ls.map(l => esc(clsLabel(l.cls))).join(', ')}</strong><small>${r.ls.map(l => pLabel(l.from, l.to)).join(', ')} · ${ausUntis(r.ev) ? 'laut WebUntis' : esc(r.ev.note || 'Ausfall')}</small></span>
          <span class="ev-right"><b>${g === 'ersatzlos' ? '−' : ''}${r.hours}</b><small>${g === 'ersatzlos' ? 'Std.' : 'Std. · zählt nicht'}</small></span>
          ${ausWahl(r)}</span></div>`; }).join('')}</div>`
      : st.regAus.length ? '' : '<p class="empty-line">Keine ausgefallenen Stunden in diesem Monat.</p>';
    if (st.regAus.length) html += `<div class="ev-list">${st.regAus.map(r => `<div class="ma-row aus off"><span class="ma-main"><span class="ev-date"><b>${WD[wdOf(r.date)]}</b>${fmtISO(r.date)}</span>
        <span class="ev-main"><strong>${esc(r.fach)}</strong><small>${pLabel(r.from, r.to)} · entfällt laut WebUntis – dienstlich, zählt als Iststunde</small></span>
        <span class="ev-right"><b>${r.hours}</b><small>Std. · zählt nicht</small></span></span></div>`).join('')}</div>`;
    html += '</section>';
    html += `<section class="section" id="ma-antrag"><div class="section-head"><h2>${picto('termin', 'sm')} Für den Antrag</h2></div>
      <p class="muted small">Ab ${MA_SCHWELLE} verrechneten Stunden im Kalendermonat kannst du die Vergütung beantragen. Am letzten Schultag des Monats erscheint dafür ein To-do.${S.data.todos['ma-antrag-' + ym]?.gesendet ? ` Verschickt am ${fmtISO(S.data.todos['ma-antrag-' + ym].gesendet.slice(0, 10), true)}.` : ''}</p>
      <div class="ma-btns"><button type="button" class="btn ${ok ? 'primary' : ''}" data-action="maAntrag" data-ym="${ym}">${icon('mail')} Antrag per Mail</button>
      <button type="button" class="btn" data-action="maCopy" data-ym="${ym}">${icon('list')} Liste kopieren</button></div></section>`;
    return html;
  }
  async function maEdit(m0, { neu = false } = {}) { // Details einer Vertretung; Kürzel der vertretenen Lehrkraft eintragen
    const m = Object.assign({ fuer: '', zaehlt: true, ber: false, fach: '', klassen: '', ort: '', from: 1, to: 1, date: todayISO() }, m0);
    const stdOpts = (date, sel) => { // „1. Std. · 08:00–08:45“, „1.–2. Std. · 08:00–09:30“ … (Raster des Tages)
      const P = periods(/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null), out = [];
      for (let f = 1; f <= P.length; f++) for (let t = f; t <= Math.min(P.length, f + 2); t++) {
        const tt = periodTimes(f, t, date), v = `${f}-${t}`;
        out.push(`<option value="${v}" ${v === sel ? 'selected' : ''}>${pLabel(f, t)} · ${esc(tt.start)}–${esc(tt.end)} Uhr${t > f ? ` (${t - f + 1} Std.)` : ''}</option>`);
      }
      return out.join('');
    };
    const r = await openModal({
      title: neu ? 'Vertretung nachtragen' : 'Vertretung',
      body: `${neu ? '' : `<div class="ma-head"><b>${fmtLong(m.date)}</b><span>${pLabel(m.from, m.to || m.from)} · ${esc(m.start || periodTimes(m.from, m.to || m.from, m.date).start)}–${esc(m.end || periodTimes(m.from, m.to || m.from, m.date).end)} Uhr${m.ber ? ' · in deiner Bereitschaft' : ''}</span></div>`}
        ${m.quelle === 'untis' ? `<p class="muted small">Aus WebUntis. Die vertretene Lehrkraft steht nicht im Untis-Kalender – bitte das Kürzel eintragen.</p>` : ''}
        <label class="field"><span>Vertretene Lehrkraft (Kürzel)</span><input id="ma-fuer" maxlength="10" autocapitalize="characters" value="${esc(m.fuer)}" placeholder="z. B. VT"></label>
        <div class="two-col"><label class="field"><span>Klasse</span><input id="ma-kl" maxlength="60" value="${esc(m.klassen)}" placeholder="z. B. 09b"></label>
          <label class="field"><span>Fach</span><input id="ma-fach" maxlength="30" value="${esc(m.fach)}" placeholder="z. B. E"></label></div>
        <div class="two-col"><label class="field"><span>Datum</span><input id="ma-date" type="date" value="${esc(m.date)}"></label>
          <label class="field"><span>Raum</span><input id="ma-ort" maxlength="30" value="${esc(m.ort)}"></label></div>
        <label class="field"><span>Stunde</span><select id="ma-std">${stdOpts(m.date, `${m.from}-${m.to || m.from}`)}</select></label>
        <label class="check"><input type="checkbox" id="ma-ber" ${m.ber ? 'checked' : ''}> in meiner Bereitschaft</label>
        <label class="check"><input type="checkbox" id="ma-z" ${m.zaehlt !== false ? 'checked' : ''}> zählt als Mehrarbeit</label>`,
      actions: [...(neu ? [] : [{ label: 'Löschen', cls: 'danger', value: 'del' }]), { label: 'Abbrechen', value: null },
        { label: 'Speichern', cls: 'primary', run: root => {
          const v = id => root.querySelector(id).value.trim();
          const [from, to] = v('#ma-std').split('-').map(Number);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(v('#ma-date'))) { toast('Bitte ein Datum wählen.'); return false; }
          return { fuer: v('#ma-fuer').toUpperCase(), klassen: v('#ma-kl'), fach: v('#ma-fach'), date: v('#ma-date'), ort: v('#ma-ort'), from, to,
            ber: root.querySelector('#ma-ber').checked, zaehlt: root.querySelector('#ma-z').checked };
        } }],
      autofocus: neu && canHover(),
      mount: root => { const di = root.querySelector('#ma-date'), st = root.querySelector('#ma-std'); di.addEventListener('change', () => { st.innerHTML = stdOpts(di.value, st.value); }); }
    });
    if (!r) return;
    const id = m.id || 'ma-' + uid();
    if (r === 'del') {
      if (!await confirmDialog('Vertretung löschen', 'Die Stunde wird aus der Mehrarbeit entfernt und auch bei der nächsten Untis-Abfrage nicht wieder eingetragen. (Nur abwählen: Haken „zählt als Mehrarbeit“ entfernen.)', 'Löschen', true)) return;
      commit(d => { d.mehrarbeit[id] = { id, deleted: true, updatedAt: now() }; });
      toast('Gelöscht'); return;
    }
    const kern = ['date', 'from', 'to', 'fach', 'klassen', 'ort'].some(k => String(r[k]) !== String(m[k] ?? ''));
    const t = periodTimes(r.from, r.to, r.date);
    commit(d => {
      const prev = d.mehrarbeit[id] && !d.mehrarbeit[id].deleted ? d.mehrarbeit[id] : {};
      d.mehrarbeit[id] = Object.assign({ quelle: m.quelle || 'hand', createdAt: now(), classId: m.classId || null }, prev, r, { id, edited: prev.edited || kern || !m.quelle,
        start: kern || !m.start ? t.start : m.start, end: kern || !m.end ? t.end : m.end, updatedAt: now() });
    });
    toast('Gespeichert');
  }
  function maOpenUntis(uidv, date) { // aus Stundenplan/Heute: gespeicherte Mehrarbeit oder frisch aus Untis
    const id = 'ma-' + uidv, m = S.data.mehrarbeit?.[id];
    if (m && !m.deleted) return maEdit(m);
    const u = untisDay(date), x = u.fremd.concat(u.eigen, u.regel).find(y => y.id === uidv);
    if (!x) return toast('Diese Stunde steht nicht mehr in WebUntis.');
    if (x.regel) return openModal({ title: x.fach, body: `<div class="ma-head regel"><b>${fmtLong(date)}</b><span>${pLabel(x.from, x.to)} · ${esc(x.start)}–${esc(x.end)} Uhr</span></div>
      ${x.klassen.length ? `<p><b>Klassen:</b> ${esc(x.klassen.join(', '))}</p>` : ''}${x.ort ? `<p class="room-big">${esc(x.ort)}</p>` : ''}<p class="muted small">Wöchentliche Stunde laut WebUntis (kein Kurs im Notenheft, zählt nicht als Mehrarbeit).</p>`, actions: [{ label: 'Schließen' }] });
    return maEdit({ id, quelle: 'untis', date, from: x.from, to: x.to, start: x.start, end: x.end, fach: x.fach, klassen: x.klassen.join(', '), ort: x.ort || '', ber: x.ber, classId: x.cls?.id || null, zaehlt: true, fuer: '' });
  }
  /* ---------- Mehrarbeitsantrag (Schulformular): Soll/Ist je Tag, per Knopfdruck über GitHub als Mail ---------- */
  const FACH_LANG = { d: 'Deutsch', e: 'Englisch', m: 'Mathematik', f: 'Französisch', l: 'Latein', s: 'Spanisch', bi: 'Biologie', ch: 'Chemie', ph: 'Physik',
    ek: 'Erdkunde', ge: 'Geschichte', pk: 'Politik', po: 'Politik', sw: 'Sozialwissenschaften', wi: 'Wirtschaft', kr: 'kath. Religion', er: 'ev. Religion',
    pp: 'Prakt. Philosophie', ppl: 'Prakt. Philosophie', pl: 'Philosophie', ku: 'Kunst', mu: 'Musik', sp: 'Sport', if: 'Informatik', nw: 'Naturwissenschaften',
    kl: 'Klassengem.', klg: 'Klassengem.', kls: 'Klassengem.', lw: 'Lernwerkstatt' };
  const fachLang = f => FACH_LANG[String(f || '').trim().toLowerCase()] || String(f || '').trim() || 'Unterricht';
  const std45 = x => { const m = x.start && x.end ? tmin(x.end) - tmin(x.start) : 0; return m > 0 ? Math.max(1, Math.round(m / 45)) : Math.max(1, (x.to || x.from) - x.from + 1); }; // 90 Min. = 2, 45 Min. = 1
  function maSollTag(d) { // Pflichtstunden laut Stundenplan: eigene Kurse + wöchentliche Untis-Stunden ohne Kurs (z. B. LW), ohne GD und Bereitschaft
    if (freeReason(d)) return 0;
    let n = sum(planLessonsOn(d).filter(l => !l.swapIn).map(l => std45({ ...l, ...(l.start ? {} : periodTimes(l.from, l.to, d)) })));
    if (untisCals().length) n += sum(untisDay(d).regel.filter(x => !isGD(x) && !x.ber).map(std45)) + sum(regelAusfall(d).map(x => x.hours));
    return n;
  }
  const ddmmyy = iso => { const [y, m, d] = iso.split('-'); return `${+d}.${+m}.${y.slice(2)}`; };
  function maAntragDaten(ym) {
    const st = maMonthStats(ym), tage = {}, zeilen = [];
    for (let d = st.from; d <= st.to; d = addDaysISO(d, 1)) {
      const soll = maSollTag(d);
      const plus = sum(st.ma.filter(m => m.date === d && m.zaehlt !== false).map(std45));
      const aus = st.aus.filter(r => r.date === d);
      const minus = sum(aus.filter(r => ausGrund(r.ev) === 'ersatzlos').map(r => r.hours)), anr = sum(aus.filter(r => ausGrund(r.ev) !== 'ersatzlos').map(r => r.hours)) + sum(st.regAus.filter(r => r.date === d).map(r => r.hours));
      const ist = Math.max(0, soll - minus) + plus;
      if (soll || ist || anr) tage[+d.slice(8)] = { soll, ist, anr };
    }
    for (const m of st.ma.filter(m => m.zaehlt !== false)) {
      const h = std45(m);
      zeilen.push({ iso: m.date, from: m.from, datum: ddmmyy(m.date), klasse: m.klassen || '-', zusatz: fachLang(m.fach) + (h > 1 ? ` (${h} Stunden)` : ''), aus: '', grund: 'Abwesenheit Fachlehrkraft' });
    }
    const note = (e, alt) => e.note && !/webuntis/i.test(e.note) ? e.note : alt;
    for (const r of st.aus) {
      const g = ausGrund(r.ev);
      if (g === 'krank') continue; // Krankheitstage stehen nicht in der Tabelle
      const kl = [...new Set(r.ls.map(l => l.cls.name))].join(', '), from = r.ls[0]?.from || 0;
      if (g === 'ersatzlos') zeilen.push({ iso: r.date, from, datum: ddmmyy(r.date), klasse: kl, zusatz: '', aus: String(r.hours), grund: note(r.ev, 'Unterrichtsausfall') }); // nur echte Ausfälle stehen in der Tabelle
    }
    zeilen.sort((a, b) => a.iso.localeCompare(b.iso) || a.from - b.from);
    const t = todayISO();
    return { ym, monat: monthLabel(ym), datum: `${t.slice(8)}.${t.slice(5, 7)}.${t.slice(0, 4)}`, erstellt: new Date().toISOString(), tage,
      zeilen: zeilen.map(({ iso, from, ...z }) => z), offen: st.offen,
      summe: { soll: sum(Object.values(tage).map(x => x.soll)), ist: sum(Object.values(tage).map(x => x.ist)) } };
  }
  function lastSchoolDay(ym) { for (let d = monthEnd(ym); d >= ym + '-01'; d = addDaysISO(d, -1)) if (!freeReason(d)) return d; return null; }
  const prevYm = ym => { const y = +ym.slice(0, 4), m = +ym.slice(5, 7); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
  function maAntragTodo() { // ab dem letzten Schultag des Monats: To-do „Mehrarbeitsantrag stellen“, wenn genug Stunden zusammenkommen
    if (!S.data) return;
    const t = todayISO();
    for (const ym of [prevYm(t.slice(0, 7)), t.slice(0, 7)]) {
      const id = 'ma-antrag-' + ym, last = lastSchoolDay(ym);
      if (ym + '-01' < MA_START || S.data.todos[id] || !last || t < last) continue;
      if (maMonthStats(ym).saldo < MA_SCHWELLE) continue;
      commit(d => { d.todos[id] = { id, auto: 'mehrarbeit', ym, cat: 'sonst', text: `Mehrarbeitsantrag ${monthLabel(ym)} stellen`, note: 'Antippen: ausgefüllten Antrag per Mail schicken', classId: null, date: last, done: false, createdAt: now(), updatedAt: now() }; }, { sync: true });
    }
  }
  async function maAntrag(ym) {
    if (!ghReady()) return toast('Dafür muss die Synchronisierung über GitHub eingerichtet sein.', { error: true });
    const a = maAntragDaten(ym), td = S.data.todos['ma-antrag-' + ym];
    const mehr = a.summe.ist - a.summe.soll;
    const offen = maMonthStats(ym).aus.filter(r => ausOffen(r.ev));
    const r = await openModal({ title: `Mehrarbeitsantrag ${a.monat}`,
      mount: (root, close) => root.addEventListener('click', e => {
        const b = e.target.closest('[data-action="maGrundSet"]'); if (!b) return;
        e.stopPropagation(); e.preventDefault(); A.maGrundSet(b.dataset); close('neu');
      }, true),
      body: `${offen.length ? `<div class="aus-offen"><b>${plural(offen.length, 'Ausfall', 'Ausfälle')} laut WebUntis noch offen – erwähnen?</b>${offen.map(r => `<div class="aus-offen-row"><span>${WD[wdOf(r.date)]} ${fmtISO(r.date)} · ${r.ls.map(l => esc(l.cls.name)).join(', ')} · ${r.ls.map(l => pLabel(l.from, l.to)).join(', ')}</span>${ausWahl(r)}</div>`).join('')}</div>` : ''}
        ${td?.gesendet ? `<div class="ma-hint">${icon('check')}<span>Schon am ${fmtISO(td.gesendet.slice(0, 10), true)} verschickt. Du kannst ihn erneut schicken.</span></div>` : ''}
        ${glance([{ value: String(a.summe.soll), label: 'Sollstunden', tone: 'less' }, { value: String(a.summe.ist), label: 'Iststunden', tone: 'term' }, { value: String(mehr), label: 'Mehrarbeit', tone: mehr >= MA_SCHWELLE ? 'tdo' : 'tdo zero' }], true)}
        ${a.offen ? `<p class="muted small">${plural(a.offen, 'Stunde ist', 'Stunden sind')} noch nicht gehalten und schon mitgezählt.</p>` : ''}
        ${mehr < MA_SCHWELLE ? `<p class="muted small">Unter ${MA_SCHWELLE} Stunden – ein Antrag lohnt sich in der Regel nicht.</p>` : ''}
        <p class="muted small">Das ausgefüllte Formular (Word und PDF, Datum von heute, „nein“ angekreuzt, ${plural(a.zeilen.length, 'Zeile', 'Zeilen')} in der Tabelle) kommt in etwa 2–3 Minuten an deine Schuladresse.</p>`,
      actions: [{ label: 'Abbrechen', value: null }, { label: td?.gesendet ? 'Erneut senden' : 'Per Mail senden', cls: 'primary', value: true }] });
    if (r === 'neu') return maAntrag(ym);
    if (!r) return;
    try {
      await GH.putText(S.device.gh, 'mehrarbeit/auftrag.json', JSON.stringify(a, null, 1), `Notenheft: Mehrarbeitsantrag ${a.monat}`);
      const id = 'ma-antrag-' + ym;
      commit(d => { const x = d.todos[id] && !d.todos[id].deleted ? d.todos[id] : { id, auto: 'mehrarbeit', ym, cat: 'sonst', text: `Mehrarbeitsantrag ${monthLabel(ym)} stellen`, classId: null, date: todayISO(), createdAt: now() };
        d.todos[id] = Object.assign({}, x, { done: true, autoDone: true, doneAt: now(), gesendet: new Date().toISOString(), updatedAt: now() }); });
      toast('Antrag angefordert – die Mail kommt in etwa 2–3 Minuten.', { ms: 6000 });
    } catch (e) { toast('Senden hat nicht geklappt: ' + e.message, { error: true, ms: 7000 }); }
  }
  function viewMehr() {
    const g = S.device.gh || {};
    const lock = S.device.lockMinutes || 10;
    const w = S.data.settings.weighting;
    const pk = Passkey.rec();
    const P = periods();
    const hols = live(S.data.holidays).sort((a, b) => a.from.localeCompare(b.from));
    const t = todayISO();
    const evs = live(S.data.events).filter(e => e.date >= addDaysISO(t, -7)).sort((a, b) => a.date.localeCompare(b.date));
    const tc = termCfg();
    return pageHead('Einstellungen') + `
      <section class="panel">
        <h2>${icon('exam')} Klausurmanager</h2>
        <p class="muted small">Die Noten jeder im Klausurmanager ausgewerteten Klausur kommen automatisch unter <strong>Kurs → Arbeiten/Klausuren</strong> an. Übertragen werden nur Kürzel und Noten – verschlüsselt, lesbar nur für dein Notenheft.</p>
        ${kmKey() ? `<p class="ok-t small">Verbindungscode erstellt am ${fmtDate(new Date(kmKey().createdAt), true)}.${kmPendingList().length ? ` ${plural(kmPendingList().length, 'Ergebnis wartet', 'Ergebnisse warten')} auf Zuordnung (Kurs → Arbeiten/Klausuren).` : ''}</p>` : '<p class="muted small">Noch nicht verbunden: „Verbindungscode“ antippen und den Code einmal am PC an den Klausurmanager geben.</p>'}
        ${live(S.data.calendars).length ? `<p class="muted small">Kalender vom PC: ${live(S.data.calendars).map(c => `${esc(c.name)} (${plural((c.termine || []).length, 'Termin', 'Termine')}, Stand ${fmtDate(new Date(c.stand), true)})`).join(' · ')}</p>` : ''}
        <div class="btnrow">
          <button type="button" class="btn ${kmKey() ? '' : 'primary'}" data-action="kmCode">${icon('key')} Verbindungscode</button>
          ${kmKey() && ghReady() ? `<button type="button" class="btn" data-action="kmFetch">${icon('download')} Jetzt abholen</button>` : ''}
          ${kmKey() ? `<button type="button" class="btn" data-action="kmPaste">${icon('copy')} Ergebnis einfügen</button>` : ''}
          ${kmKey() ? `<label class="btn file-btn">${icon('upload')} Ergebnisdatei importieren<input type="file" accept=".json,application/json" data-change="importKm"></label>` : ''}
        </div>
      </section>

      <section class="panel slim"><label class="field"><span>Dein Name für die Begrüßung</span><input data-change="myName" maxlength="30" value="${esc(S.data.prefs?.profil?.name || '')}" placeholder="z. B. Andi"></label></section>
      <section class="panel slim"><label class="check"><input type="checkbox" data-change="startMenu" ${S.startMenu !== false ? 'checked' : ''}><span><strong>Beim Öffnen das Startmenü zeigen</strong><br><span class="muted small">Sonst öffnet die App direkt die zuletzt benutzte Ansicht. Zum Startmenü kommst du immer über „Start“ bzw. das Notenheft-Symbol oben links.</span></span></label></section>
      <section class="panel">
        <h2>Namensliste &amp; Datenschutz</h2>
        <p class="muted small">Online (GitHub) liegen nur zufällige Kürzel wie <strong>K7F3Q</strong>. Die Klarnamen bleiben auf jedem Gerät lokal und verschlüsselt. Schreib deshalb keine Klarnamen in Notizen oder To-dos.</p>
        ${missingNames() ? `<p class="warn-t"><strong>Auf diesem Gerät fehlen ${missingNames()} Namen.</strong> Am einfachsten: „Namen aus Kürzel-Tabelle“ und die Kürzel-Tabelle aus OneDrive wählen. Oder „Namensliste importieren“ mit dem Code vom anderen Gerät.</p>` : '<p class="ok-t small">Alle Namen sind auf diesem Gerät vorhanden.</p>'}
        <div class="btnrow">
          <button type="button" class="btn ${missingNames() || kurzeNamen() ? 'primary' : ''}" data-action="kzWaehlen">${icon('sheet')} Namen aus Kürzel-Tabelle</button>
          <button type="button" class="btn" data-action="makeNameList">${icon('key')} Namensliste für anderes Gerät</button>
          <button type="button" class="btn" data-action="importNameList">${icon('download')} Namensliste importieren</button>
        </div>
        <p class="muted small">„Namen aus Kürzel-Tabelle“ liest nur Vorname, Nachname und „Kürzel (final)“ und zeigt alle Kinder mit vollem Vor- und Nachnamen. Die Namen bleiben auf diesem Gerät. Am PC merkt sich das Notenheft die Datei und liest geänderte Namen beim Öffnen neu, wenn du Chrome das erlaubst („Bei jedem Besuch zulassen“).</p>
      </section>
      <section class="panel feature ${pk ? 'on' : ''}">
        <div class="feature-ic">${icon('face')}</div>
        <div class="feature-body">
          <h2>${Passkey.label()} zum Entsperren</h2>
          <p class="muted small">${pk ? `Aktiv auf diesem Gerät seit ${fmtDate(new Date(pk.created), true)}. Das Passwort brauchst du nur noch, wenn ${Passkey.label()} nicht klappt.`
            : `Statt das Passwort zu tippen, entsperrst du mit ${Passkey.label()}. Dafür wird ein Passkey angelegt; dein Passwort liegt dann – damit verschlüsselt – nur auf diesem Gerät.`}</p>
          <div class="btnrow">${pk ? `<button type="button" class="btn" data-action="passkeyRemove">Deaktivieren</button>` : `<button type="button" class="btn primary" data-action="passkeyEnroll">${icon('face')} ${Passkey.label()} einrichten</button>`}</div>
        </div>
      </section>

      <section class="panel">
        <h2>${icon('sheet')} Ganzjahresplanung importieren</h2>
        <p class="muted small">Liest aus deiner Excel-Datei den Stundenplan („Raster“), die Stundenzeiten, Prüfungen („Countdown“), Ausfälle und Ferien. Erneutes Importieren aktualisiert die Einträge.</p>
        <label class="btn primary file-btn">${icon('upload')} Excel-Datei wählen<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-change="importXlsx"></label>
      </section>

      <section class="panel">
        <h2>${icon('sun')} Ferien &amp; freie Tage</h2>
        <p class="muted small">Gesetzliche Feiertage in NRW werden automatisch berücksichtigt.</p>
        ${hols.length ? `<ul class="plain-list">${hols.map(h => `<li class="${h.to < t ? 'past' : ''}"><div><strong>${esc(h.name)}</strong><span>${fmtISO(h.from, true)}${h.to !== h.from ? ' – ' + fmtISO(h.to, true) : ''}</span></div>
          <button type="button" class="icon-btn plain" data-action="deleteHoliday" data-hid="${h.id}" aria-label="Löschen">${icon('trash')}</button></li>`).join('')}</ul>` : '<p class="muted small">Noch keine Ferien eingetragen.</p>'}
        <form data-submit="addHoliday" class="hol-form">
          <label class="field"><span>Bezeichnung</span><input name="name" placeholder="z. B. Beweglicher Ferientag" maxlength="60"></label>
          <label class="field"><span>von</span><input type="date" name="from"></label>
          <label class="field"><span>bis</span><input type="date" name="to"></label>
          <button type="submit" class="btn">${icon('plus')} Hinzufügen</button>
        </form>
      </section>

      <section class="panel">
        <h2>${icon('clock')} Stundenraster</h2>
        <div class="period-list">${P.map((p, i) => `<div class="period-row"><span>${i + 1}.</span>
          <input type="time" value="${esc(p.start)}" data-change="periodTime" data-i="${i}" data-k="start" aria-label="Beginn ${i + 1}. Stunde">
          <span class="muted">–</span>
          <input type="time" value="${esc(p.end)}" data-change="periodTime" data-i="${i}" data-k="end" aria-label="Ende ${i + 1}. Stunde"></div>`).join('')}</div>
        <div class="btnrow"><button type="button" class="btn small" data-action="addPeriod">${icon('plus')} Stunde</button>${P.length > 1 ? `<button type="button" class="btn small ghost" data-action="removePeriod">Letzte entfernen</button>` : ''}</div>
      </section>

      <section class="panel">
        <h2>${icon('calc')} Schuljahr &amp; Zeugnisse ${tc.sy}/${String(tc.sy + 1).slice(2)}</h2>
        <p class="muted small">Stichtage für Halbjahre und Quartale. Sek I: zwei Halbjahre. EF/Q1: vier Quartale, Zeugnis nach je zwei. Q2: eigenes, kürzeres Schuljahr.</p>
        <div class="term-form">
          ${[['hj1End', 'Ende 1. Halbjahr (alle)'], ['end', 'Ende Schuljahr (Sek I, EF, Q1)'], ['q1End', 'EF/Q1: Ende 1. Quartal'], ['q3End', 'EF/Q1: Ende 3. Quartal'],
            ['q2q1End', 'Q2: Ende 1. Quartal'], ['q2q3End', 'Q2: Ende 3. Quartal'], ['q2End', 'Q2: letzter Unterrichtstag'], ['warnDeadline', 'Frist Blaue Briefe']]
            .map(([k, l]) => `<label class="field"><span>${l}</span><input type="date" value="${esc(tc[k] || '')}" data-change="termDate" data-k="${k}"></label>`).join('')}
        </div>
      </section>

      <section class="panel">
        <h2>${icon('cloud')} Synchronisierung über GitHub</h2>
        <p class="muted small">Deine Daten werden auf dem Gerät verschlüsselt und nur so in deinem <strong>privaten</strong> Repository abgelegt.</p>
        <div id="sync-status" class="sync-status"></div>
        <form data-submit="ghSave" autocomplete="off" novalidate>
          ${ghFields(g)}
          <p class="err" hidden></p>
          <div class="btnrow">
            <button class="btn primary" type="submit">Speichern &amp; testen</button>
            ${ghReady() ? `<button type="button" class="btn" data-action="syncNow">Jetzt synchronisieren</button>
            <button type="button" class="btn" data-action="makeSetupCode">${icon('key')} Einrichtungscode</button>
            <button type="button" class="btn ghost danger" data-action="removeGh">Trennen</button>` : ''}
          </div>
        </form>
      </section>

      <section class="panel">
        <h2>${icon('bell')} Push-Erinnerungen</h2>
        <p class="muted small">Push-Nachrichten aufs Gerät: freitags gegen 15 Uhr, wenn für die Woche noch mündliche Noten fehlen (nicht in Ferienwochen) – dafür liegt online nur die Anzahl, keine Namen, keine Kurse. Außerdem To-dos mit Uhrzeit, Termine und Prüfungen mit „Erinnerung“ und Wiedervorlagen (7:15 Uhr). Für diese liegen Titel und Zeitpunkt im privaten Daten-Repo, also bitte keine Schülernamen in Termintitel schreiben. Nachrichten können bis zu 30 Minuten später eintreffen, nachts (22–6 Uhr) kommen keine.</p>
        ${S.device.pushSub ? '<p class="ok-t small">Auf diesem Gerät eingeschaltet.</p>' : pushOn() ? '<p class="muted small">Auf einem anderen Gerät eingeschaltet.</p>' : ''}
        <div class="btnrow">
          ${S.device.pushSub ? `<button type="button" class="btn" data-action="pushTest">${icon('bell')} Testnachricht</button><button type="button" class="btn ghost" data-action="pushOff">Auf diesem Gerät ausschalten</button>`
            : `<button type="button" class="btn primary" data-action="pushOn" ${ghReady() ? '' : 'disabled'}>${icon('bell')} Auf diesem Gerät einschalten</button>`}
        </div>
        ${isIOS() && !S.device.pushSub ? '<p class="muted small">iPhone: Notenheft muss vom Home-Bildschirm geöffnet sein (iOS 16.4 oder neuer).</p>' : ''}
      </section>

      <section class="panel">
        <h2>${icon('calc')} Durchschnitt berechnen</h2>
        <label class="radio"><input type="radio" name="w" value="note" data-change="setWeighting" ${w !== 'woche' ? 'checked' : ''}><span>Jede Note zählt gleich<small>Wer in einer Woche 3 Noten bekommt, geht dort dreifach ein.</small></span></label>
        <label class="radio"><input type="radio" name="w" value="woche" data-change="setWeighting" ${w === 'woche' ? 'checked' : ''}><span>Jede Woche zählt gleich<small>Erst Wochenschnitt, dann Schnitt über alle Wochen.</small></span></label>
      </section>

      <section class="panel">
        <h2>${icon('shield')} Sicherheit</h2>
        <label class="field"><span>Automatisch sperren nach</span>
          <select data-change="setLock">${[2, 5, 10, 30, 60].map(m => `<option value="${m}" ${m === lock ? 'selected' : ''}>${m} Minuten</option>`).join('')}</select></label>
        <div class="btnrow">
          <button type="button" class="btn" data-action="changePassword">Passwort ändern</button>
          <button type="button" class="btn" data-action="lock">${icon('lock')} Jetzt sperren</button>
        </div>
      </section>

      <section class="panel">
        <h2>${icon('save')} Sicherung</h2>
        <p class="muted small">Die Sicherungsdatei ist verschlüsselt und nur mit deinem Passwort lesbar. Beim Einspielen werden die Daten zusammengeführt.</p>
        <div class="btnrow">
          <button type="button" class="btn" data-action="backupDownload">${icon('download')} Sicherung herunterladen</button>
          <label class="btn file-btn">${icon('upload')} Sicherung einspielen<input type="file" accept=".json,application/json" data-change="backupImport"></label>
        </div>
      </section>

      <section class="panel">
        <h2>Datenschutz</h2>
        <p class="small">Notenheft speichert alles verschlüsselt (AES-256-GCM, Schlüssel aus deinem Passwort per PBKDF2 mit 600.000 Runden). Das Passwort verlässt nie das Gerät. Keine fremden Skripte, keine Tracker – die App spricht nur mit <em>api.github.com</em>.</p>
        <p class="small muted">CSV-Exporte sind <strong>unverschlüsselt</strong> – nur auf genehmigten Geräten speichern und danach löschen.</p>
        <div class="btnrow"><button type="button" class="btn ghost danger" data-action="resetDevice">Alle Daten von diesem Gerät entfernen</button></div>
        <p class="muted small">Notenheft ${APP_VERSION}</p>
      </section>`;
  }

  /* =====================================================================
     Aktionen: Noten
     ===================================================================== */
  function flashRow(sid) { requestAnimationFrame(() => document.getElementById('st-' + sid)?.classList.add('flash')); }
  function C_addKind(sid, kind) { // wie addGrade, nur ohne Note (fehlte)
    const hadQ = !!(S.kidQ || '').trim();
    S.kidQ = '';
    quickAdd(sid, kind, null);
    if (hadQ) { render(); requestAnimationFrame(() => document.getElementById('st-' + sid)?.scrollIntoView({ block: 'center' })); }
  }
  function quickAdd(sid, kind, grade) {
    const st = S.data.students[sid];
    if (!st) return;
    const e = addEntry({ sid, cid: st.classId, kind, grade, date: currentDay(sid, st.classId) });
    flashRow(sid);
    toast(entryToast(e, st.name), { undo: () => undoEntry(e) });
  }
  function cardAdd(kind, grade) {
    const list = cardList();
    const s = list[S.cardIdx];
    if (!s) return;
    // Weiter zum nächsten Kind – außer „automatisch weiter“ ist aus oder das Kind kam über die Suche
    const stay = S.autoNext === false || S.cardStay === s.id;
    S.cardStay = stay ? s.id : null;
    if (!S.onlyMissing && !stay) S.cardIdx++;
    const e = addEntry({ sid: s.id, cid: s.classId, kind, grade, date: currentDay(s.id, s.classId) });
    toast(entryToast(e, s.name), { undo: () => undoEntry(e) });
  }
  async function editEntry(entry, sid, opts = {}) {
    const isNew = !entry;
    sid = sid || entry.studentId;
    const st = S.data.students[sid];
    if (!st) return null;
    let kind = entry?.kind || 'note';
    let grade = entry?.grade || null;
    const date = entry?.date || opts.date || currentDay(sid);
    const body = `<p class="muted">${esc(st.name)}</p>
      <div class="seg full" id="m-kind">${[['note', 'Note'], ['fehlte', 'fehlte'], ['nb', 'ohne Note']].map(([k, l]) => `<button type="button" data-k="${k}" class="${k === kind ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="grade-pick ${kind !== 'note' ? 'hidden' : ''}" id="m-grades">${GRADES.map(g => `<button type="button" data-g="${g}" class="gbtn g${g} ${g === grade ? 'on' : ''}">${g}</button>`).join('')}</div>
      <label class="field"><span>Datum</span><input type="date" id="m-date" value="${date}"></label>
      <label class="field"><span>Notiz (optional)</span><input type="text" id="m-note" maxlength="200" value="${esc(entry?.note || '')}" placeholder="z. B. Referat, sehr aktiv"></label>`;
    const res = await openModal({
      title: isNew ? 'Eintrag hinzufügen' : 'Eintrag bearbeiten', body,
      mount: root => {
        root.querySelector('#m-kind').addEventListener('click', e => {
          const b = e.target.closest('[data-k]'); if (!b) return;
          kind = b.dataset.k;
          root.querySelectorAll('#m-kind button').forEach(x => x.classList.toggle('on', x === b));
          root.querySelector('#m-grades').classList.toggle('hidden', kind !== 'note');
        });
        root.querySelector('#m-grades').addEventListener('click', e => {
          const b = e.target.closest('[data-g]'); if (!b) return;
          grade = +b.dataset.g;
          root.querySelectorAll('#m-grades button').forEach(x => x.classList.toggle('on', x === b));
        });
      },
      actions: [
        ...(isNew ? [] : [{ label: 'Löschen', cls: 'danger', value: 'delete' }]),
        { label: 'Abbrechen', value: null },
        {
          label: 'Speichern', cls: 'primary', run: root => {
            if (kind === 'note' && !grade) { shake(root.querySelector('#m-grades')); return false; }
            const d = root.querySelector('#m-date').value;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { shake(root.querySelector('#m-date')); return false; }
            const other = entryOn(st.classId, sid, d);
            if (!isNew && other && other.id !== entry.id) { modalErr(root, `Am ${fmtLong(d)} hat ${st.name} schon einen Eintrag (${labelEntry(other)}). Pro Stunde ist nur eine Note möglich – bitte ein anderes Datum wählen oder den anderen Eintrag ändern.`); return false; }
            return { kind, grade: kind === 'note' ? grade : null, date: d, note: root.querySelector('#m-note').value.trim() };
          }
        }
      ]
    });
    if (!res) return null;
    if (res === 'delete') { removeEntry(entry.id, true); return 'deleted'; }
    if (isNew) {
      const e = addEntry(Object.assign({ sid, cid: st.classId }, res));
      toast(entryToast(e, st.name), { undo: () => undoEntry(e) });
    } else {
      commit(d => { d.entries[entry.id] = Object.assign({}, d.entries[entry.id], res, { updatedAt: now() }); });
      toast('Eintrag geändert');
    }
    return 'saved';
  }

  /* =====================================================================
     Aktionen: Termine, Stunden, Kurse
     ===================================================================== */
  async function eventInfo(ev) { // vorhandener Eintrag: erst nur ansehen
    const c = ev.classId ? S.data.classes[ev.classId] : null, t = todayISO();
    const title = `${evTitle(ev)}${ev.type === 'pruefung' && c?.subject ? ' ' + c.subject : ''}`;
    const rows = [];
    if (!c && ev.type === 'ausfall') rows.push(['Kurs', ev.from != null ? 'alle Kurse' : 'ganzer Tag – alle Kurse']);
    if (ev.time) rows.push(['Uhrzeit', `${esc(ev.time)}${ev.timeEnd ? '–' + esc(ev.timeEnd) : ''} Uhr`]);
    if (ev.from != null) rows.push(['Stunden', ausRangeText(ev)]);
    if (Array.isArray(ev.erinnerung) && ev.erinnerung.length) rows.push(['Erinnerung', ev.erinnerung.map(x => remLabel(x, !!ev.time)).join(', ')]);
    { const w = S.data.wiedervorlagen['wv-' + ev.id]; if (w && !w.deleted && !w.erledigt) rows.push(['Wiedervorlage', fmtLong(w.am)]); }
    if (ev.type === 'pruefung' && ev.date >= t && ev.classId) { const inf = examInfo(ev); if (inf.lessons != null) rows.push(['bis dahin', plural(inf.lessons, 'Unterrichtsstunde', 'Unterrichtsstunden')]); }
    if (ev.type === 'ausfall' && (ev.grund || ausOffen(ev))) rows.push(['Mehrarbeit', ev.grund === 'ersatzlos' ? 'ersatzlos – steht im Antrag, wird abgezogen' : ev.grund === 'krank' ? 'krank – zählt als Iststunde' : ev.grund === 'dienstlich' ? 'dienstlich – zählt als Iststunde' : 'noch offen (Plan → Mehrarbeit)']);
    const linked = live(S.data.events).filter(x => x.type === 'ausfall' && x.terminId === ev.id);
    if (linked.length) rows.push(['fällt aus', linked.map(x => esc(clsLabel(S.data.classes[x.classId])) + (x.from != null ? ` (${pLabel(x.from, x.to ?? x.from)})` : '')).join(', ')]);
    if (ev.note) rows.push([ev.type === 'ausfall' ? 'Grund' : ev.type === 'pruefung' ? 'Themen' : 'Notiz', esc(ev.note).replace(/\n/g, '<br>')]);
    const a = ev.type === 'pruefung' ? examAssessment(ev) : null;
    const r = await openModal({ title,
      body: `<div class="ev-info" ${c ? ccStyle(c) : ''}>${picto(ev.type)}<div><b>${c ? esc(clsLabel(c)) : PICTO[ev.type]?.[2] || 'Eintrag'}</b><p>${fmtLong(ev.date)} · ${relDays(diffDays(t, ev.date))}</p></div></div>
        <dl class="ev-dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
        ${ev.type === 'pruefung' && c && (a || ev.date <= t) ? `<button type="button" class="btn full" data-ev-noten>${icon('edit')} ${a ? 'Noten ansehen' : 'Noten eintragen'}</button>` : ''}`,
      mount: (root, close) => root.querySelector('[data-ev-noten]')?.addEventListener('click', () => close('noten')),
      actions: [{ label: 'Bearbeiten', value: 'edit' }, { label: 'Schließen', cls: 'primary', value: null }] });
    if (r === 'edit') return editEvent(ev, { edit: true });
    if (r === 'noten') examNoten(ev);
  }
  // Leistung zur Prüfung: verknüpft oder gleicher Kurs, höchstens 7 Tage auseinander
  const examAssessment = e => live(S.data.assessments).find(x => x.eventId === e.id) || live(S.data.assessments).find(x => x.classId === e.classId && x.type === 'schriftlich' && Math.abs(diffDays(x.date, e.date)) <= 7) || null;
  function examNoten(ev) {
    const a = examAssessment(ev);
    if (a) { S.view = 'kurse'; S.courseId = a.classId; S.classId = a.classId; S.courseTab = 'tests'; S.assessId = a.id; render(); }
    else A.assessFromEvent({ eid: ev.id });
  }
  function examTodos() { // nach der Prüfung: To-do „Noten eintragen“, erledigt sich, sobald Noten da sind
    if (!S.data) return;
    const t = todayISO(), ab = addDaysISO(t, -30);
    for (const e of live(S.data.events)) {
      if (e.type !== 'pruefung' || !e.classId || !S.data.classes[e.classId] || S.data.classes[e.classId].deleted || e.date > t) continue;
      const id = 'pnoten-' + e.id, td = S.data.todos[id], a = examAssessment(e);
      const done = !!a && live(S.data.results).some(r => r.assessmentId === a.id && r.value != null);
      if (!td) {
        if (done || e.date < ab) continue;
        const c = S.data.classes[e.classId];
        commit(d => { d.todos[id] = { id, auto: 'pruefnoten', eid: e.id, cat: 'korrektur', text: `Noten eintragen: ${e.kind || 'Prüfung'}${c.subject ? ' ' + c.subject : ''}`, classId: e.classId, date: e.date, done: false, createdAt: now(), updatedAt: now() }; }, { sync: true });
        continue;
      }
      if (td.deleted) continue;
      if (done && !td.done) commit(d => { d.todos[id] = Object.assign({}, td, { done: true, autoDone: true, doneAt: now(), updatedAt: now() }); });
      else if (!done && td.done && td.autoDone) commit(d => { d.todos[id] = Object.assign({}, td, { done: false, autoDone: false, doneAt: null, updatedAt: now() }); });
    }
  }
  /* ---------- Ausfall: ganzer Tag, einzelne Stunden, ab einer Uhrzeit oder in einem Zeitfenster ---------- */
  function periodsInTime(iso, t1, t2) { // alle Rasterstunden, die das Zeitfenster berühren (auch angeschnittene)
    const hit = [];
    periods(iso).forEach((p, i) => { if (p.start && overlapMin(t1, t2, p.start, p.end || p.start) > 0) hit.push(i + 1); });
    return hit.length ? [hit[0], hit[hit.length - 1]] : null;
  }
  const ausScopeText = e => e.scope === 'ab' && e.ab ? `ab ${e.ab} Uhr` : e.scope === 'fenster' && e.fv ? `${e.fv}–${e.fb} Uhr` : '';
  const ausRangeText = e => e.from == null ? '' : [ausScopeText(e), pLabel(e.from, e.to ?? e.from)].filter(Boolean).join(' · ');

  /* ---------- Erinnerungen an eigene Termine und Prüfungen (wie am iPhone: zwei Erinnerungen wählbar) ----------
     Code „m15“ = 15 Minuten vorher, „d1“ = einen Tag vorher (gleiche Uhrzeit, bei ganztägigen 7:15 Uhr). */
  const REM_MORGENS = '07:15';
  const REM_TIMED = [['', 'Keine'], ['m0', 'Zum Zeitpunkt des Termins'], ['m5', '5 Minuten vorher'], ['m10', '10 Minuten vorher'], ['m15', '15 Minuten vorher'], ['m30', '30 Minuten vorher'],
    ['m60', '1 Stunde vorher'], ['m120', '2 Stunden vorher'], ['d1', '1 Tag vorher'], ['d2', '2 Tage vorher'], ['d7', '1 Woche vorher']];
  const REM_DAY = [['', 'Keine'], ['d0', 'Am Tag des Termins (7:15 Uhr)'], ['d1', '1 Tag vorher (7:15 Uhr)'], ['d2', '2 Tage vorher (7:15 Uhr)'], ['d7', '1 Woche vorher (7:15 Uhr)']];
  function remAt(e, code) { // Zeitpunkt „YYYY-MM-DDTHH:MM“ (Ortszeit) oder null
    const m = /^([md])(\d+)$/.exec(code || '');
    if (!m || !e?.date) return null;
    const n = +m[2];
    if (!e.time) return `${m[1] === 'd' ? addDaysISO(e.date, -n) : e.date}T${REM_MORGENS}`;
    const dt = new Date(`${e.date}T${e.time}:00`);
    if (m[1] === 'd') dt.setDate(dt.getDate() - n); else dt.setMinutes(dt.getMinutes() - n);
    return `${toISO(dt)}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  }
  const remLabel = (code, timed) => (timed ? REM_TIMED : REM_DAY).find(x => x[0] === code)?.[1] || (REM_TIMED.find(x => x[0] === code)?.[1] ?? '');
  const relDayText = (from, to) => { const n = diffDays(from, to); return n === 0 ? 'heute' : n === 1 ? 'morgen' : n > 1 ? `in ${n} Tagen` : `war am ${fmtISO(to)}`; };
  function terminReminders() {
    const t = todayISO(), out = [];
    for (const e of live(S.data.events)) {
      if (!Array.isArray(e.erinnerung) || !e.erinnerung.length || e.type === 'ausfall' || e.type === 'tausch') continue;
      if (e.date < addDaysISO(t, -1) || e.date > addDaysISO(t, 60)) continue;
      const c = e.classId ? S.data.classes[e.classId] : null;
      for (const code of e.erinnerung) {
        const zeit = remAt(e, code);
        if (!zeit) continue;
        const n = diffDays(zeit.slice(0, 10), e.date);
        const wann = n === 0 ? 'heute' : n === 1 ? 'morgen' : `am ${WD[wdOf(e.date)]}, ${fmtISO(e.date)}`;
        out.push({ id: `${e.id}|r${code}`, zeit, text: `${evTitle(e)}${c ? ` (${clsLabel(c)})` : ''} ${wann}${e.time ? ` um ${e.time} Uhr` : ''}` });
      }
    }
    return out;
  }

  /* ---------- Erinnerungen an Kalendertermine (Schulkalender, Privat, Gemeinsam) ----------
     d.calrem['cr-' + Termin-ID] = { id, cal, tid, codes: ['m15', 'd1'] } – Zeitpunkt immer aus dem aktuellen Kalenderstand. */
  const calRemOf = tid => { const x = S.data.calrem['cr-' + tid]; return x && !x.deleted && Array.isArray(x.codes) && x.codes.length ? x : null; };
  const calTermin = (calId, tid) => { const c = S.data.calendars[calId]; return c && !c.deleted ? (c.termine || []).find(x => x.id === tid) || null : null; };
  const calAsEvent = t => ({ date: t.start.slice(0, 10), time: t.ganztags ? '' : t.start.slice(11, 16) });
  function calReminders() {
    const t = todayISO(), out = [];
    for (const x of live(S.data.calrem)) {
      const k = calTermin(x.cal, x.tid);
      if (!k || !Array.isArray(x.codes)) continue;
      const e = calAsEvent(k);
      if (e.date < addDaysISO(t, -1) || e.date > addDaysISO(t, 60)) continue;
      for (const code of x.codes) {
        const zeit = remAt(e, code);
        if (!zeit) continue;
        const n = diffDays(zeit.slice(0, 10), e.date);
        const wann = n === 0 ? 'heute' : n === 1 ? 'morgen' : `am ${WD[wdOf(e.date)]}, ${fmtISO(e.date)}`;
        out.push({ id: `${x.id}|${code}`, zeit, text: `${k.titel || 'Termin'} ${wann}${e.time ? ` um ${e.time} Uhr` : ''}` });
      }
    }
    return out;
  }
  async function calRemDialog(calId, tid) {
    const k = calTermin(calId, tid);
    if (!k) return toast('Den Termin gibt es nicht mehr.', { error: true });
    const timed = !k.ganztags, list = timed ? REM_TIMED : REM_DAY, cur = calRemOf(tid)?.codes || [];
    const sel = (id, v) => `<select id="${id}">${list.map(([c, l]) => `<option value="${c}" ${c === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const res = await openModal({ title: 'Erinnerung',
      body: `<p class="hint-box">${icon('cal')}<span><b>${esc(k.titel || 'Termin')}</b><br>${fmtLong(k.start.slice(0, 10))}${timed ? `, ${k.start.slice(11, 16)} Uhr` : ' · ganztägig'}</span></p>
        <div class="two-col"><label class="field"><span>Erinnerung</span>${sel('c-r1', cur[0] || '')}</label><label class="field"><span>2. Erinnerung</span>${sel('c-r2', cur[1] || '')}</label></div>
        <p class="muted small">Als Push-Nachricht, wenn Push-Erinnerungen unter Mehr eingeschaltet sind. Verschiebt sich der Termin im Kalender, wandert die Erinnerung mit.</p>`,
      actions: [{ label: 'Abbrechen', value: null }, { label: 'Speichern', cls: 'primary', run: root => [...new Set([root.querySelector('#c-r1').value, root.querySelector('#c-r2').value].filter(Boolean))] }] });
    if (!res) return;
    const id = 'cr-' + tid;
    commit(d => { d.calrem[id] = res.length ? { id, cal: calId, tid, codes: res, updatedAt: now() } : { id, deleted: true, updatedAt: now() }; });
    toast(res.length ? `Erinnerung: ${res.map(c => remLabel(c, timed)).join(', ')}` : 'Erinnerung entfernt');
  }

  /* ---------- Wiedervorlage: an etwas erinnern lassen und die Erinnerung bei Bedarf weiterschieben ----------
     d.wiedervorlagen[id] = { id, am (Tag der nächsten Erinnerung), erledigt, note, ev (eigener Termin) oder titel/datum/zeit }
     Erinnert wird in der App (Cockpit, Heute) und per Push um 7:15 Uhr am Tag „am“. */
  const wvAll = () => live(S.data.wiedervorlagen);
  const wvOpen = () => wvAll().filter(w => !w.erledigt && w.am);
  function wvInfo(w) { // Titel und Bezugsdatum – bei eigenen Terminen immer aktuell aus dem Termin
    const e = w.ev ? S.data.events[w.ev] : null;
    if (e && !e.deleted) { const c = e.classId ? S.data.classes[e.classId] : null; return { titel: `${evTitle(e)}${c ? ' · ' + clsLabel(c) : ''}`, datum: e.date, zeit: e.time || '' }; }
    return { titel: w.titel || 'Wiedervorlage', datum: w.datum || '', zeit: w.zeit || '' };
  }
  const wvDue = (t = todayISO()) => wvOpen().filter(w => w.am <= t).sort((a, b) => a.am.localeCompare(b.am));
  function wvReminders() {
    const t = todayISO();
    return wvOpen().filter(w => w.am >= addDaysISO(t, -1) && w.am <= addDaysISO(t, 60)).map(w => {
      const i = wvInfo(w);
      return { id: w.id, zeit: `${w.am}T${REM_MORGENS}`, text: `Wiedervorlage: ${i.titel}${i.datum ? ` – ${relDayText(w.am, i.datum)}${i.datum > w.am ? ` (${fmtISO(i.datum)})` : ''}` : ''}` };
    });
  }
  function wvCards() {
    return wvDue().map(w => {
      const i = wvInfo(w);
      const sub = [i.datum ? `${fmtLong(i.datum)}${i.zeit ? `, ${esc(i.zeit)} Uhr` : ''} · ${esc(relDayText(todayISO(), i.datum))}` : '', w.note ? esc(w.note) : ''].filter(Boolean).join(' · ');
      return `<div class="remind wv"><div class="remind-ic">${icon('bell')}</div><div class="remind-body">
        <strong>Wiedervorlage: ${esc(i.titel)}</strong>${sub ? `<span>${sub}</span>` : ''}
        <div class="remind-btns"><button type="button" class="btn small ghost" data-action="wvSnooze" data-id="${esc(w.id)}" data-n="1">Morgen</button>
          <button type="button" class="btn small ghost" data-action="wvSnooze" data-id="${esc(w.id)}" data-n="3">In 3 Tagen</button>
          <button type="button" class="btn small ghost" data-action="wvSnooze" data-id="${esc(w.id)}" data-n="7">In 1 Woche</button>
          <button type="button" class="btn small ghost" data-action="wvEdit" data-id="${esc(w.id)}">Anderes Datum …</button>
          <button type="button" class="btn small primary" data-action="wvDone" data-id="${esc(w.id)}">Erledigt</button></div></div></div>`;
    }).join('');
  }
  function wvRow(w) { // Liste unter Planer → Termine → „Wiedervorlage“
    const i = wvInfo(w);
    return `<button type="button" class="ev-row ${w.erledigt ? 'past' : ''}" data-action="wvEdit" data-id="${esc(w.id)}">${picto('termin')}
      <span class="ev-date"><b>${WD[wdOf(w.am)]}</b>${fmtISO(w.am)}</span>
      <span class="ev-main"><strong>${esc(i.titel)}</strong><small>${w.erledigt ? 'erledigt' : `erinnert ${relDays(diffDays(todayISO(), w.am))}`}${i.datum ? ` · Termin ${fmtISO(i.datum, true)}` : ''}${w.note ? ' · ' + esc(w.note) : ''}</small></span></button>`;
  }
  // Vorlauf-Auswahl: wie viele Tage vor dem Bezugsdatum erinnern
  const WV_VOR = [['1', '1 Tag vorher'], ['3', '3 Tage vorher'], ['7', '1 Woche vorher'], ['14', '2 Wochen vorher'], ['x', 'an einem bestimmten Tag']];
  const wvAmFor = (datum, vor) => { const t = todayISO(); if (!datum || vor === 'x') return null; const d = addDaysISO(datum, -Number(vor)); return d < t ? t : d; };
  const wvVorOf = (datum, am) => { const v = WV_VOR.find(([k]) => k !== 'x' && datum && addDaysISO(datum, -Number(k)) === am); return v ? v[0] : 'x'; };
  function wvSnooze(id, n) {
    const w = S.data.wiedervorlagen[id];
    if (!w || w.deleted) return;
    const copy = Object.assign({}, w), am = addDaysISO(todayISO(), n);
    commit(d => { d.wiedervorlagen[id] = Object.assign({}, w, { am, erledigt: false, updatedAt: now() }); });
    toast(`Erinnert wieder ${relDays(n)} (${fmtISO(am)})`, { undo: () => commit(d => { d.wiedervorlagen[id] = Object.assign(copy, { updatedAt: now() }); }) });
  }
  function wvDone(id) {
    const w = S.data.wiedervorlagen[id];
    if (!w || w.deleted) return;
    const copy = Object.assign({}, w);
    commit(d => { d.wiedervorlagen[id] = Object.assign({}, w, { erledigt: true, updatedAt: now() }); });
    toast('Wiedervorlage erledigt', { undo: () => commit(d => { d.wiedervorlagen[id] = Object.assign(copy, { updatedAt: now() }); }) });
  }
  async function wvDialog(w, preset = {}) { // anlegen (eigenständig oder zu einem Kalendertermin), Datum ändern, löschen
    const isNew = !w || w.deleted;
    const base = isNew ? Object.assign({ id: preset.id || 'wv-' + uid() }, preset) : w;
    const i = wvInfo(base), fest = !!base.ev || !!base.cal;
    const vor0 = isNew ? (i.datum ? '7' : 'x') : wvVorOf(i.datum, base.am);
    const am0 = isNew ? (wvAmFor(i.datum, vor0) || addDaysISO(todayISO(), 1)) : base.am;
    const body = `${fest ? `<p class="hint-box">${icon('cal')}<span><b>${esc(i.titel)}</b><br>${i.datum ? fmtLong(i.datum) + (i.zeit ? `, ${esc(i.zeit)} Uhr` : '') : ''}</span></p>`
      : `<label class="field"><span>Worum geht es?</span><input id="w-t" maxlength="80" value="${esc(base.titel || '')}" placeholder="z. B. Notenschluss, Zeugnisnoten eintragen"></label>
      <label class="field"><span>Datum (Frist, Termin – optional)</span><input type="date" id="w-d" value="${esc(base.datum || '')}"></label>`}
      <div class="two-col"><label class="field"><span>Erinnern</span><select id="w-v">${WV_VOR.map(([k, l]) => `<option value="${k}" ${k === vor0 ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field"><span>am</span><input type="date" id="w-am" value="${am0}"></label></div>
      <div class="chips wv-quick">${[[1, 'Morgen'], [3, 'In 3 Tagen'], [7, 'In 1 Woche'], [14, 'In 2 Wochen']].map(([n, l]) => `<button type="button" class="chip" data-n="${n}">${l}</button>`).join('')}</div>
      <label class="field"><span>Notiz (optional)</span><input id="w-n" maxlength="200" value="${esc(base.note || '')}"></label>
      <p class="muted small">Die Wiedervorlage erscheint ab dem Tag im Cockpit und unter „Heute“ – mit Push-Nachricht um 7:15 Uhr, wenn Erinnerungen unter Mehr eingeschaltet sind. Dort kannst du sie weiterschieben oder abhaken.</p>
      <p class="err" hidden></p>`;
    const res = await openModal({
      title: isNew ? 'Auf Wiedervorlage legen' : 'Wiedervorlage', body,
      mount: root => {
        const $ = q => root.querySelector(q);
        const datum = () => fest ? i.datum : $('#w-d').value;
        const sync = () => { const am = wvAmFor(datum(), $('#w-v').value); if (am) $('#w-am').value = am; };
        $('#w-v').addEventListener('change', sync);
        $('#w-d')?.addEventListener('change', sync);
        $('#w-am').addEventListener('change', () => { $('#w-v').value = wvVorOf(datum(), $('#w-am').value); });
        root.querySelectorAll('.wv-quick [data-n]').forEach(b => b.addEventListener('click', () => { $('#w-am').value = addDaysISO(todayISO(), +b.dataset.n); $('#w-v').value = wvVorOf(datum(), $('#w-am').value); }));
      },
      actions: [
        ...(isNew ? [] : [{ label: 'Löschen', cls: 'danger', value: 'delete' }]),
        ...(!isNew && !w.erledigt ? [{ label: 'Erledigt', value: 'done' }] : []),
        { label: 'Abbrechen', value: null },
        { label: 'Speichern', cls: 'primary', run: root => {
          const am = root.querySelector('#w-am').value;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(am)) { shake(root.querySelector('#w-am')); return false; }
          const out = { am, note: root.querySelector('#w-n').value.trim() };
          if (!fest) {
            out.titel = root.querySelector('#w-t').value.trim();
            if (!out.titel) { shake(root.querySelector('#w-t')); return false; }
            const dd = root.querySelector('#w-d').value; out.datum = /^\d{4}-\d{2}-\d{2}$/.test(dd) ? dd : '';
          }
          return out;
        } }
      ]
    });
    if (!res) return;
    if (res === 'done') return wvDone(w.id);
    if (res === 'delete') {
      const copy = Object.assign({}, w);
      commit(d => { d.wiedervorlagen[w.id] = { id: w.id, deleted: true, updatedAt: now() }; });
      return toast('Wiedervorlage gelöscht', { undo: () => commit(d => { d.wiedervorlagen[w.id] = Object.assign(copy, { updatedAt: now() }); }) });
    }
    commit(d => { d.wiedervorlagen[base.id] = Object.assign({}, isNew ? base : w, res, { id: base.id, erledigt: false, updatedAt: now() }, isNew ? { createdAt: now() } : {}); });
    toast(`Wiedervorlage am ${fmtLong(res.am)}`);
  }
  function wvCal(calId, tid) { // Wiedervorlage zu einem Termin aus Outlook/Google
    const cal = S.data.calendars[calId], t = cal && (cal.termine || []).find(x => x.id === tid);
    if (!t) return toast('Den Termin gibt es nicht mehr.', { error: true });
    const id = 'wv-c-' + tid, w = S.data.wiedervorlagen[id];
    return wvDialog(w && !w.deleted ? w : null, { id, cal: calId, titel: t.titel || 'Termin', datum: t.start.slice(0, 10), zeit: t.ganztags ? '' : t.start.slice(11, 16) });
  }

  async function editEvent(ev, preset = {}) {
    if (ev?.type === 'tausch' || preset.type === 'tausch') return swapDialog(ev, preset);
    if (ev && !preset.edit) return eventInfo(ev);
    const isNew = !ev;
    const canSwap = isNew && classesSorted().length > 1;
    let type = ev?.type || preset.type || 'pruefung';
    const cs = classesSorted();
    const date = ev?.date || preset.date || todayISO();
    const cid = ev ? (ev.classId || '') : (preset.cid || (S.view === 'kurse' ? S.courseId : '') || '');
    let scope = ev?.type === 'ausfall' ? (ev.scope || (ev.from != null ? 'stunden' : 'ganz')) : 'ganz';
    const rem0 = Array.isArray(ev?.erinnerung) ? ev.erinnerung : [];
    const wvId = ev ? 'wv-' + ev.id : null, wv0 = wvId && S.data.wiedervorlagen[wvId] && !S.data.wiedervorlagen[wvId].deleted && !S.data.wiedervorlagen[wvId].erledigt ? S.data.wiedervorlagen[wvId] : null;
    const body = `<div class="seg full" id="m-type">${[['pruefung', 'Prüfung'], ['ausfall', 'Ausfall'], ['termin', 'Termin'], ...(canSwap ? [['tausch', 'Tausch']] : [])].map(([k, l]) => `<button type="button" data-t="${k}" class="${k === type ? 'on' : ''}">${l}</button>`).join('')}</div>
      <label class="field" id="m-kind-f"><span>Art</span><select id="m-kind">${EXAM_KINDS.map(k => `<option ${k === (ev?.kind || 'Klassenarbeit') ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <label class="field" id="m-tkind-f"><span>Bezeichnung</span><input id="m-tkind" maxlength="60" value="${esc(ev?.type === 'termin' ? ev.kind || '' : '')}" placeholder="z. B. Elternsprechtag, Konferenz"></label>
      <label class="field"><span>Kurs</span><select id="m-cls"><option value="" id="m-all">–</option>${cs.map(c => `<option value="${c.id}" ${c.id === cid ? 'selected' : ''}>${esc(clsLabel(c))}</option>`).join('')}</select></label>
      <label class="field"><span>Datum</span><input type="date" id="m-date" value="${date}"></label>
      <div class="two-col" id="m-time-f"><label class="field"><span>von (optional)</span><input type="time" id="m-time" value="${esc(ev?.time || '')}"></label>
        <label class="field"><span>bis (optional)</span><input type="time" id="m-time2" value="${esc(ev?.timeEnd || '')}"></label></div>
      <div class="field" id="m-scope-f"><span>Was fällt aus?</span>
        <div class="seg full" id="m-scope">${[['ganz', 'Ganzer Tag'], ['stunden', 'Stunden'], ['ab', 'Ab Uhrzeit'], ['fenster', 'Zeitfenster']].map(([k, l]) => `<button type="button" data-s="${k}" class="${k === scope ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="two-col" id="m-sc-std"><label class="field"><span>von Stunde</span><select id="m-pf"></select></label><label class="field"><span>bis Stunde</span><select id="m-pt"></select></label></div>
        <div class="chips" id="m-sc-quick"></div>
        <label class="field" id="m-sc-ab"><span>Ab wann ist kein Unterricht mehr?</span><input type="time" id="m-ab" value="${esc(ev?.ab || '')}"></label>
        <div class="two-col" id="m-sc-fe"><label class="field"><span>kein Unterricht von</span><input type="time" id="m-fv" value="${esc(ev?.fv || '')}"></label><label class="field"><span>bis</span><input type="time" id="m-fb" value="${esc(ev?.fb || '')}"></label></div></div>
      <label class="field"><span id="m-note-l">Bemerkung</span><input type="text" id="m-note" maxlength="200" value="${esc(ev?.note || '')}"></label>
      <div class="field" id="m-aus-f"><span>Durch den Termin fallen Stunden aus</span><div id="m-aus" class="aus-pick"></div>
        <button type="button" class="btn small ghost" id="m-aus-zeit" hidden>${icon('clock')} Stunden passend zur Uhrzeit des Termins markieren</button></div>
      <div class="two-col" id="m-rem-f"><label class="field"><span>Erinnerung</span><select id="m-rem1"></select></label><label class="field"><span>2. Erinnerung</span><select id="m-rem2"></select></label></div>
      <div class="field" id="m-wv-f"><label class="check"><input type="checkbox" id="m-wv" ${wv0 ? 'checked' : ''}><span>Auf Wiedervorlage legen (z. B. eine Woche vorher erinnern, dann weiterschieben)</span></label>
        <div class="two-col" id="m-wv-x"><label class="field"><span>Erinnern</span><select id="m-wv-v">${WV_VOR.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
          <label class="field"><span>am</span><input type="date" id="m-wv-d"></label></div></div>
      <p class="muted small" id="m-info"></p>
      <p class="err" hidden></p>`;
    const linked = ev ? live(S.data.events).filter(x => x.type === 'ausfall' && x.terminId === ev.id) : [];
    // Auswahl je Unterrichtsblock: Schlüssel „Kurs|erste Stunde des Blocks“ → „von-bis“
    const ausSel = new Map();
    const blocksOf = d => /^\d{4}-\d{2}-\d{2}$/.test(d) ? planLessonsOn(d).filter(l => !l.away && !(l.ausfall && !l.ausfall.terminId))
      .reduce((acc, l) => { const p = acc[acc.length - 1]; if (p && p.cls.id === l.cls.id && p.to + 1 === l.from) { p.to = l.to; p.hours += l.hours; p.end = l.end; } else acc.push({ ...l }); return acc; }, []) : [];
    if (ev) for (const b of blocksOf(ev.date)) {
      for (const x of linked.filter(y => y.classId === b.cls.id)) {
        if (x.from == null) ausSel.set(`${b.cls.id}|${b.from}`, `${b.from}-${b.to}`);
        else if (x.from >= b.from && x.from <= b.to) ausSel.set(`${b.cls.id}|${b.from}`, `${x.from}-${Math.min(x.to ?? x.from, b.to)}`);
      }
    }
    let ausDate = null;
    const res = await openModal({
      title: isNew ? 'Neuer Eintrag' : `${evTitle(ev)} bearbeiten`, body,
      mount: (root, close) => {
        const $ = q => root.querySelector(q);
        const rangeOpts = b => { const o = [[`${b.from}-${b.to}`, b.hours > 1 ? `${pLabel(b.from, b.to)} (ganzer Block)` : pLabel(b.from, b.to)]];
          if (b.hours > 1) for (let p = b.from; p <= b.to; p++) o.push([`${p}-${p}`, `nur ${p}. Std.`]);
          if (b.hours > 2) for (let p = b.from + 1; p < b.to; p++) o.push([`${p}-${b.to}`, `ab ${p}. Std.`]);
          return o; };
        const ausPick = () => {
          const d = $('#m-date').value;
          $('#m-aus-f').classList.toggle('hidden', type !== 'termin');
          if (d === ausDate) return;
          ausDate = d;
          const bl = blocksOf(d);
          $('#m-aus').innerHTML = bl.length ? bl.map(b => { const k = `${b.cls.id}|${b.from}`, v = ausSel.get(k), opts = rangeOpts(b);
            if (v && !opts.some(o => o[0] === v)) opts.push([v, pLabel(...v.split('-').map(Number))]);
            return `<div class="aus-blk"><label class="check"><input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}><span>${esc(clsLabel(b.cls))} <small class="muted">${pLabel(b.from, b.to)} · ${esc(b.start)}–${esc(b.end)}</small></span></label>
              ${opts.length > 1 ? `<select data-k="${k}" ${v ? '' : 'hidden'}>${opts.map(([ov, ol]) => `<option value="${ov}" ${ov === (v || opts[0][0]) ? 'selected' : ''}>${ol}</option>`).join('')}</select>` : ''}</div>`; }).join('')
            : '<p class="muted small">An diesem Tag hast du laut Stundenplan keinen Unterricht.</p>';
          root.querySelectorAll('#m-aus input[data-k]').forEach(i => i.addEventListener('change', () => {
            const sel = root.querySelector(`#m-aus select[data-k="${i.dataset.k}"]`), b = bl.find(x => `${x.cls.id}|${x.from}` === i.dataset.k);
            if (i.checked) ausSel.set(i.dataset.k, sel ? sel.value : `${b.from}-${b.to}`); else ausSel.delete(i.dataset.k);
            if (sel) sel.hidden = !i.checked;
          }));
          root.querySelectorAll('#m-aus select[data-k]').forEach(s => s.addEventListener('change', () => ausSel.set(s.dataset.k, s.value)));
        };
        // Termin mit Uhrzeit: betroffene Stunden automatisch ankreuzen (ohne „bis“: bis Schulschluss)
        $('#m-aus-zeit').addEventListener('click', () => {
          const d = $('#m-date').value, t1 = $('#m-time').value, t2 = $('#m-time2').value || '23:59';
          if (!t1) { shake($('#m-time')); return; }
          const pr = periodsInTime(d, t1, t2);
          ausSel.clear();
          if (pr) for (const b of blocksOf(d)) { const a = Math.max(b.from, pr[0]), z = Math.min(b.to, pr[1]); if (a <= z) ausSel.set(`${b.cls.id}|${b.from}`, `${a}-${z}`); }
          ausDate = null; ausPick();
          toast(ausSel.size ? 'Betroffene Stunden markiert – bei Bedarf anpassen' : 'In dieser Zeit hast du keinen Unterricht.');
        });
        const scopeRange = () => { // gewählter Umfang als Stunden [von, bis] oder null (= ganzer Tag)
          const d = $('#m-date').value;
          if (scope === 'stunden') { const f = +$('#m-pf').value, t = +$('#m-pt').value; return f && t ? [Math.min(f, t), Math.max(f, t)] : null; }
          if (scope === 'ab') return $('#m-ab').value ? periodsInTime(d, $('#m-ab').value, '23:59') || [] : null;
          if (scope === 'fenster') return $('#m-fv').value && $('#m-fb').value > $('#m-fv').value ? periodsInTime(d, $('#m-fv').value, $('#m-fb').value) || [] : null;
          return null;
        };
        root._scopeRange = scopeRange;
        let stdDate = null;
        const scopeUi = () => {
          const on = type === 'ausfall';
          $('#m-scope-f').classList.toggle('hidden', !on);
          root.querySelectorAll('#m-scope button').forEach(x => x.classList.toggle('on', x.dataset.s === scope));
          $('#m-sc-std').classList.toggle('hidden', scope !== 'stunden');
          $('#m-sc-quick').classList.toggle('hidden', scope !== 'stunden');
          $('#m-sc-ab').classList.toggle('hidden', scope !== 'ab');
          $('#m-sc-fe').classList.toggle('hidden', scope !== 'fenster');
          const d = $('#m-date').value, c = $('#m-cls').value, key = d + '|' + c;
          if (!on || stdDate === key) return;
          stdDate = key;
          const P = periods(/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null), ls = /^\d{4}-\d{2}-\d{2}$/.test(d) ? planLessonsOn(d, c || null).filter(l => !l.away) : [];
          const who = p => ls.filter(l => l.from <= p && p <= l.to).map(l => l.cls.name);
          const opt = (p, sel) => `<option value="${p}" ${p === sel ? 'selected' : ''}>${p}. Std.${P[p - 1]?.start ? ` · ${P[p - 1].start}` : ''}${who(p).length ? ` – ${esc(who(p).join(', '))}` : ''}</option>`;
          const pf0 = +$('#m-pf').value || ev?.from || ls[0]?.from || 1, pt0 = +$('#m-pt').value || ev?.to || ev?.from || ls[0]?.to || pf0;
          $('#m-pf').innerHTML = P.map((_, i) => opt(i + 1, pf0)).join('');
          $('#m-pt').innerHTML = P.map((_, i) => opt(i + 1, pt0)).join('');
          // Doppelstunden: „nur 3. Std.“ / „nur 4. Std.“ mit einem Tipp
          const q = [];
          for (const l of ls.filter(x => x.to > x.from)) for (let p = l.from; p <= l.to; p++) q.push(`<button type="button" class="chip" data-p="${p}">${c ? '' : esc(l.cls.name) + ': '}nur ${p}. Std.</button>`);
          $('#m-sc-quick').innerHTML = q.join('');
          root.querySelectorAll('#m-sc-quick [data-p]').forEach(b => b.addEventListener('click', () => { $('#m-pf').value = $('#m-pt').value = b.dataset.p; upd(); }));
        };
        const remUi = () => {
          const on = type !== 'ausfall';
          $('#m-rem-f').classList.toggle('hidden', !on);
          $('#m-wv-f').classList.toggle('hidden', !on);
          $('#m-wv-x').classList.toggle('hidden', !$('#m-wv').checked);
          const timed = type === 'termin' && !!$('#m-time').value, list = timed ? REM_TIMED : REM_DAY;
          for (const [sid, i] of [['#m-rem1', 0], ['#m-rem2', 1]]) {
            const s = $(sid), cur = s.dataset.init ? s.value : (rem0[i] || '');
            s.dataset.init = '1';
            let v = cur; if (!list.some(x => x[0] === v)) v = /^d\d+$/.test(v) ? v : v ? 'd0' : '';
            if (!list.some(x => x[0] === v)) v = '';
            s.innerHTML = list.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
          }
        };
        const wvSync = () => { const am = wvAmFor($('#m-date').value, $('#m-wv-v').value); if (am) $('#m-wv-d').value = am; };
        $('#m-wv-v').value = wv0 ? wvVorOf(date, wv0.am) : '7';
        $('#m-wv-d').value = wv0 ? wv0.am : (wvAmFor(date, '7') || todayISO());
        $('#m-wv').addEventListener('change', () => { if ($('#m-wv').checked) wvSync(); remUi(); });
        $('#m-wv-v').addEventListener('change', wvSync);
        $('#m-wv-d').addEventListener('change', () => { $('#m-wv-v').value = wvVorOf($('#m-date').value, $('#m-wv-d').value); });
        const upd = () => {
          ausPick(); scopeUi(); remUi();
          $('#m-aus-zeit').hidden = type !== 'termin' || !$('#m-time').value;
          root.querySelectorAll('#m-type button').forEach(x => x.classList.toggle('on', x.dataset.t === type));
          $('#m-kind-f').classList.toggle('hidden', type !== 'pruefung');
          $('#m-tkind-f').classList.toggle('hidden', type !== 'termin');
          $('#m-time-f').classList.toggle('hidden', type !== 'termin');
          $('#m-all').textContent = type === 'ausfall' ? 'alle Kurse' : type === 'termin' ? 'ohne Kurs' : 'Kurs wählen …';
          $('#m-note-l').textContent = type === 'ausfall' ? 'Grund' : type === 'pruefung' ? 'Themen / Bemerkung' : 'Notiz';
          const d = $('#m-date').value, c = $('#m-cls').value;
          let info = '';
          if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
            const fr = freeReason(d);
            if (fr) info = `Achtung: ${fr} – kein Unterricht.`;
            else if (type === 'pruefung' && c) {
              const aus = ausfallFor(d, c);
              if (aus) info = `Achtung: An diesem Tag fällt der Unterricht aus (${aus.note || 'Ausfall'}).`;
              else if (!lessonsOn(d, c).length) info = 'Hinweis: Laut Stundenplan hat der Kurs an diesem Tag keinen Unterricht.';
              else { const inf = examInfo({ classId: c, date: d }); info = `${fmtLong(d)} · ${relDays(inf.days)} · noch ${plural(inf.lessons ?? 0, 'Unterrichtsstunde', 'Unterrichtsstunden')} bis dahin.`; }
            } else if (type === 'ausfall') {
              const pr = scopeRange(), ls = planLessonsOn(d, c || null).filter(l => !l.away);
              const hit = scope === 'ganz' ? ls.map(l => [l, l.from, l.to]) : (pr && pr.length ? ls.map(l => [l, Math.max(l.from, pr[0]), Math.min(l.to, pr[1])]).filter(x => x[1] <= x[2]) : []);
              info = scope !== 'ganz' && !pr ? (scope === 'stunden' ? '' : 'Bitte die Uhrzeit eintragen.')
                : hit.length ? `Betroffen: ${hit.map(([l, a, z]) => `${l.cls.name} ${l.cls.subject || ''} (${a === l.from && z === l.to ? pLabel(a, z) : `nur ${pLabel(a, z)}`})`).join(', ')}`
                : 'Laut Stundenplan ist dadurch kein Unterricht betroffen.';
            }
          }
          $('#m-info').textContent = info;
        };
        $('#m-type').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; if (b.dataset.t === 'tausch') { close({ toSwap: true, date: $('#m-date').value, cid: $('#m-cls').value }); return; } type = b.dataset.t; upd(); });
        $('#m-scope').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; scope = b.dataset.s; upd(); });
        $('#m-date').addEventListener('change', () => { if ($('#m-wv').checked) wvSync(); upd(); });
        $('#m-cls').addEventListener('change', upd);
        for (const q of ['#m-time', '#m-time2', '#m-pf', '#m-pt', '#m-ab', '#m-fv', '#m-fb']) $(q).addEventListener('change', upd);
        upd();
      },
      actions: [
        ...(isNew ? [] : [{ label: 'Löschen', cls: 'danger', value: 'delete' }]),
        { label: 'Abbrechen', value: null },
        {
          label: 'Speichern', cls: 'primary', run: root => {
            const $ = q => root.querySelector(q);
            const d = $('#m-date').value;
            const c = $('#m-cls').value || null;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { shake($('#m-date')); return false; }
            if (type === 'pruefung' && !c) { modalErr(root, 'Bitte einen Kurs wählen.'); return false; }
            const kind = type === 'pruefung' ? $('#m-kind').value : type === 'termin' ? ($('#m-tkind').value.trim() || 'Termin') : null;
            const ausBl = type === 'termin' ? [...ausSel.entries()] : [];
            const tm = type === 'termin' ? $('#m-time').value || null : null, tm2 = tm ? $('#m-time2').value || null : null;
            if (tm && tm2 && tm2 <= tm) { modalErr(root, '„bis“ muss nach „von“ liegen.'); return false; }
            const out = { type, kind, classId: c, date: d, time: tm, timeEnd: tm2, note: $('#m-note').value.trim(), ausBl };
            if (type === 'ausfall') {
              Object.assign(out, { scope: null, from: null, to: null, ab: null, fv: null, fb: null });
              if (scope === 'ab' && !$('#m-ab').value) { shake($('#m-ab')); return false; }
              if (scope === 'fenster' && !($('#m-fv').value && $('#m-fb').value > $('#m-fv').value)) { modalErr(root, 'Bitte ein Zeitfenster eintragen („bis“ nach „von“).'); return false; }
              const pr = root._scopeRange();
              if (scope !== 'ganz') {
                if (!pr || !pr.length) { modalErr(root, 'In dieser Zeit liegt laut Stundenraster keine Unterrichtsstunde.'); return false; }
                Object.assign(out, { scope, from: pr[0], to: pr[1] });
                if (scope === 'ab') out.ab = $('#m-ab').value;
                if (scope === 'fenster') { out.fv = $('#m-fv').value; out.fb = $('#m-fb').value; }
              }
            }
            out.erinnerung = type === 'ausfall' ? [] : [...new Set([$('#m-rem1').value, $('#m-rem2').value].filter(Boolean))];
            out.wv = type !== 'ausfall' && $('#m-wv').checked ? ($('#m-wv-d').value || null) : null;
            if (type !== 'ausfall' && $('#m-wv').checked && !/^\d{4}-\d{2}-\d{2}$/.test(out.wv || '')) { shake($('#m-wv-d')); return false; }
            return out;
          }
        }
      ]
    });
    if (!res) return;
    if (res.toSwap) return swapDialog(null, { date: res.date, cid: res.cid });
    if (res === 'delete') {
      const copy = Object.assign({}, S.data.events[ev.id]);
      const lk = linked.map(x => Object.assign({}, x));
      const wvc = wvId && S.data.wiedervorlagen[wvId] && !S.data.wiedervorlagen[wvId].deleted ? Object.assign({}, S.data.wiedervorlagen[wvId]) : null;
      commit(d => { d.events[ev.id] = { id: ev.id, deleted: true, updatedAt: now() }; for (const x of lk) d.events[x.id] = { id: x.id, deleted: true, updatedAt: now() }; if (wvc) d.wiedervorlagen[wvId] = { id: wvId, deleted: true, updatedAt: now() }; });
      toast('Eintrag gelöscht', { undo: () => commit(d => { d.events[ev.id] = Object.assign(copy, { updatedAt: now() }); for (const x of lk) d.events[x.id] = Object.assign(x, { updatedAt: now() }); if (wvc) d.wiedervorlagen[wvId] = Object.assign(wvc, { updatedAt: now() }); }) });
      return;
    }
    const id = ev?.id || uid();
    const ausBl = res.ausBl || [], wvAm = res.wv;
    delete res.ausBl; delete res.wv;
    // Ausfälle am Termin: ganzer Kurs (alle Blöcke vollständig) → ein Eintrag ohne Stunden wie bisher, sonst je Block mit Stunden
    const neu = [];
    if (res.type === 'termin') {
      const bl = planLessonsOn(res.date).filter(l => !l.away && !(l.ausfall && !l.ausfall.terminId));
      const byCls = groupBy(ausBl.map(([k, v]) => { const [cid, f0] = k.split('|'); const [a, z] = v.split('-').map(Number); return { cid, f0: +f0, a, z }; }), x => x.cid);
      for (const [cid, xs] of byCls) {
        const own = bl.filter(l => l.cls.id === cid), min = Math.min(...own.map(l => l.from)), max = Math.max(...own.map(l => l.to));
        const hrs = sum(own.map(l => l.hours)), sel = sum(xs.map(x => x.z - x.a + 1));
        if (own.length && sel >= hrs && xs.every(x => x.a >= min && x.z <= max)) neu.push({ aid: id + '-a-' + cid, cid });
        else for (const x of xs) neu.push({ aid: `${id}-a-${cid}-${x.a}`, cid, from: x.a, to: x.z });
      }
    }
    commit(d => {
      d.events[id] = Object.assign({}, ev || {}, res, { id, updatedAt: now() });
      // Ausfälle, die an diesem Termin hängen: anlegen, verschieben, entfernen
      const keep = new Set(neu.map(x => x.aid));
      for (const x of live(d.events).filter(y => y.type === 'ausfall' && y.terminId === id)) if (!keep.has(x.id)) d.events[x.id] = { id: x.id, deleted: true, updatedAt: now() };
      for (const x of neu) d.events[x.aid] = Object.assign({ id: x.aid, type: 'ausfall', kind: null, classId: x.cid, date: res.date, note: res.kind || 'Termin', terminId: id, updatedAt: now() }, x.from != null ? { from: x.from, to: x.to } : {});
      // Wiedervorlage am Termin
      const wid = 'wv-' + id, old = d.wiedervorlagen[wid];
      if (wvAm) { if (!old || old.deleted || old.erledigt || old.am !== wvAm) d.wiedervorlagen[wid] = Object.assign({}, old && !old.deleted ? old : { createdAt: now() }, { id: wid, ev: id, am: wvAm, erledigt: false, updatedAt: now() }); }
      else if (old && !old.deleted && !old.erledigt) d.wiedervorlagen[wid] = { id: wid, deleted: true, updatedAt: now() };
    });
    toast(isNew ? 'Gespeichert' : 'Geändert');
  }

  /* ---------- Stundentausch ---------- */
  async function swapDialog(ev, preset = {}) {
    const all = classesSorted();
    if (all.length < 2) { await openModal({ title: 'Stundentausch', body: '<p>Für einen Tausch brauchst du mindestens zwei Kurse.</p>' }); return; }
    const isNew = !ev;
    let cid = ev?.classId || preset.cid;
    // Normalfall: nur Fächer derselben Klasse. „Erweitert“ schaltet alle Kurse frei (selten nötig).
    let wide = ev ? !partnersOf(S.data.classes[ev.classId]).some(o => o.id === ev.toClassId) : false;
    if (!all.some(c => partnersOf(c).length)) wide = true;
    if (!wide && cid && !partnersOf(S.data.classes[cid]).length) wide = true;
    const srcList = () => wide ? all : all.filter(c => partnersOf(c).length);
    if (!srcList().some(c => c.id === cid)) cid = srcList()[0].id;
    const date0 = ev?.date || preset.date || todayISO();
    const sel0 = ev ? `${ev.from}-${ev.to || (lessonsOn(ev.date, ev.classId).find(x => x.away && x.away.id === ev.id)?.to ?? ev.from)}` : preset.from ? (() => { const l = lessonsOn(preset.date || todayISO(), preset.cid).find(x => x.from === preset.from); return l ? `${l.from}-${l.to}` : null; })() : null;
    const rangesOf = l => l.hours > 1 ? [[l.from, l.to, `${pLabel(l.from, l.to)} (Doppelstunde)`], ...Array.from({ length: l.hours }, (_, i) => [l.from + i, l.from + i, `nur ${l.from + i}. Std.`])] : [[l.from, l.to, pLabel(l.from, l.to)]];
    const lessonOpts = (d, c, sel, ownId) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return [];
      return lessonsOn(d, c).filter(l => !l.swapIn && !l.ausfall && (!l.away || l.away.id === ownId))
        .flatMap(l => rangesOf(l).map(([f, t, lab]) => { const v = `${f}-${t}`; const tt = periodTimes(f, t, d);
          return `<option value="${v}" ${v === sel ? 'selected' : ''}>${lab} · ${esc(tt.start)}–${esc(tt.end)}${l.away && l.away.id !== ownId ? ' – schon getauscht' : ''}</option>`; }));
    };
    const pair = ev?.pairId ? S.data.events[ev.pairId] : null;
    const body = `<p class="muted small">Statt des einen Fachs unterrichtest du in derselben Klasse das andere – z. B. statt Deutsch Englisch. Die Stunde zählt dann für das andere Fach (auch bei „Stunden bis zur Klassenarbeit“). Ein Rücktausch gibt sie wieder zurück.</p>
      <label class="field"><span>Kurs, der die Stunde abgibt</span><select id="s-cls"></select></label>
      <div class="two-col"><label class="field"><span>Datum</span><input type="date" id="s-date" value="${date0}"></label>
        <label class="field"><span>Stunde</span><select id="s-les"></select></label></div>
      <label class="field"><span>Stattdessen unterrichtest du</span><select id="s-to"></select></label>
      ${isNew ? `<label class="check"><input type="checkbox" id="s-back"><span>Rücktausch eintragen – an einem anderen Tag gibt das andere Fach dafür eine Stunde ab</span></label>
      <label class="field hidden" id="s-back-f"><span>Welche Stunde gibt das andere Fach ab?</span><select id="s-bles"></select></label>` : pair && !pair.deleted ? `<p class="hint-box">${icon('swap')}<span>Dazugehöriger Rücktausch: ${fmtLong(pair.date)}, ${swapText(pair)}</span></p>` : ''}
      <label class="check small-check"><input type="checkbox" id="s-wide" ${wide ? 'checked' : ''}><span>Erweitert: auch mit Kursen anderer Klassen tauschen (selten)</span></label>
      <label class="field"><span>Bemerkung (optional)</span><input id="s-note" maxlength="120" value="${esc(ev?.note || '')}" placeholder="z. B. wegen Klassenarbeit Englisch"></label>
      <p class="muted small" id="s-info"></p><p class="err" hidden></p>`;
    const res = await openModal({
      title: isNew ? 'Stundentausch eintragen' : 'Stundentausch bearbeiten', body,
      mount: root => {
        const $ = q => root.querySelector(q);
        const upd = () => {
          wide = $('#s-wide').checked;
          const prevC = $('#s-cls').value || cid;
          let src = srcList();
          if (!src.length) { $('#s-wide').checked = wide = true; src = srcList(); }
          $('#s-cls').innerHTML = src.map(o => `<option value="${o.id}" ${o.id === prevC ? 'selected' : ''}>${esc(clsLabel(o))}</option>`).join('');
          const c = $('#s-cls').value, d = $('#s-date').value, cc = S.data.classes[c];
          const prevTo = $('#s-to').value || ev?.toClassId;
          const targets = wide ? [...partnersOf(cc), ...all.filter(o => o.id !== c && !partnersOf(cc).includes(o))] : partnersOf(cc);
          $('#s-to').innerHTML = targets.map(o => `<option value="${o.id}" ${o.id === prevTo ? 'selected' : ''}>${esc(clsLabel(o))}</option>`).join('');
          const prevL = $('#s-les').value || sel0;
          const opts = lessonOpts(d, c, prevL, ev?.id);
          $('#s-les').innerHTML = opts.join('') || '<option value="">keine Stunde</option>';
          const fr = /^\d{4}-\d{2}-\d{2}$/.test(d) ? freeReason(d) : null;
          $('#s-info').textContent = fr ? `Achtung: ${fr} – kein Unterricht.` : !opts.length ? `An diesem Tag hat ${clsLabel(S.data.classes[c])} laut Stundenplan keinen Unterricht.` : '';
          if ($('#s-back')) {
            $('#s-back-f').classList.toggle('hidden', !$('#s-back').checked);
            const tc = $('#s-to').value, out = [];
            const [mf, mt] = ($('#s-les').value || '0-0').split('-').map(Number), want = mt - mf + 1;
            let prevB = $('#s-bles').value;
            let dd = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : todayISO();
            for (let i = 0; i < 100 && out.length < 40; i++, dd = addDaysISO(dd, 1))
              for (const l of lessonsOn(dd, tc)) if (!l.swapIn && !l.away && !l.ausfall && (dd > d || l.to < mf || l.from > mt))
                for (const [f, t, lab] of rangesOf(l)) out.push({ v: `${l.date}|${f}|${t}`, h: t - f + 1, lab: `${WD[wdOf(l.date)]} ${fmtISO(l.date)} · ${lab}` });
            if (!out.some(o => o.v === prevB)) prevB = (out.find(o => o.h === want) || out[0])?.v; // gleiche Stundenzahl vorschlagen
            $('#s-bles').innerHTML = out.map(o => `<option value="${o.v}" ${o.v === prevB ? 'selected' : ''}>${o.lab}</option>`).join('') || '<option value="">keine Stunde gefunden</option>';
          }
        };
        ['#s-cls', '#s-date', '#s-to', '#s-back', '#s-les', '#s-wide'].forEach(q => $(q)?.addEventListener('change', upd));
        upd();
      },
      actions: [
        ...(isNew ? [] : [{ label: 'Löschen', cls: 'danger', value: 'delete' }]),
        { label: 'Abbrechen', value: null },
        {
          label: 'Speichern', cls: 'primary', run: root => {
            const $ = q => root.querySelector(q);
            const c = $('#s-cls').value, d = $('#s-date').value, to = $('#s-to').value;
            const [f, t] = ($('#s-les').value || '').split('-').map(Number);
            if (!f) { modalErr(root, 'Bitte einen Tag mit Unterricht in diesem Fach wählen.'); return false; }
            if (!to) { modalErr(root, 'Bitte den Kurs wählen, den du stattdessen unterrichtest.'); return false; }
            const out = { main: { type: 'tausch', kind: null, classId: c, toClassId: to, date: d, from: f, to: t, note: $('#s-note').value.trim() } };
            if ($('#s-back')?.checked) {
              const [bd, bf, bt] = ($('#s-bles').value || '').split('|');
              if (!bf) { modalErr(root, 'Für den Rücktausch bitte eine Stunde des anderen Fachs wählen.'); return false; }
              out.back = { type: 'tausch', kind: null, classId: to, toClassId: c, date: bd, from: +bf, to: +bt, note: 'Rücktausch' };
            }
            return out;
          }
        }
      ]
    });
    if (!res) return;
    if (res === 'delete') {
      const copy = Object.assign({}, S.data.events[ev.id]);
      commit(d => { d.events[ev.id] = { id: ev.id, deleted: true, updatedAt: now() }; });
      toast('Tausch gelöscht', { undo: () => commit(d => { d.events[ev.id] = Object.assign(copy, { updatedAt: now() }); }) });
      return;
    }
    const id = ev?.id || uid(), bid = res.back ? uid() : null;
    commit(d => {
      d.events[id] = Object.assign({}, ev || {}, res.main, { id, updatedAt: now() }, bid ? { pairId: bid } : {});
      if (bid) d.events[bid] = Object.assign({}, res.back, { id: bid, pairId: id, updatedAt: now() });
    });
    toast(bid ? 'Tausch und Rücktausch gespeichert' : isNew ? 'Tausch gespeichert' : 'Geändert');
  }

  async function lessonSheet(cid, date, from) {
    const c0 = S.data.classes[cid];
    const l = lessonsOn(date, cid).find(x => x.from === from) || { cls: c0, date, from, to: from, hours: 1, cancelled: null, ...periodTimes(from, from, date), room: c0?.room };
    const c = l.cls;
    const exams = eventsOn(date).filter(e => e.type === 'pruefung' && e.classId === cid);
    const aus = l.ausfall;
    const sw = l.away || l.swapIn;
    const lTodos = openTodos().filter(x => x.classId === cid && (x.date ? x.date <= date : todoDue(x) === date || todoDue(x) === null)).sort(todoSort);
    const canSwap = !sw && !aus && partnersOf(c).length;
    const r = await openModal({
      title: clsLabel(c),
      body: `<div class="sheet-head" ${ccStyle(c)}><div class="sheet-bar"></div><div>
          <strong>${fmtLong(date)}</strong>
          <span>${pLabel(l.from, l.to)} · ${esc(l.start)}–${esc(l.end)}${l.room ? ' · ' + esc(l.room) : ''}</span></div></div>
        ${l.roomOld && !l.cancelled ? `<div class="room-change"><span>Raumänderung laut WebUntis</span><b>${esc(l.room)}</b><small>statt ${esc(l.roomOld)}${l.roomDetail ? ' · ' + esc(l.roomDetail.join(' · ')) : ''}</small></div>` : ''}
        ${l.away ? `<div class="lesson-note swap">${icon('swap')} Getauscht: stattdessen ${esc(clsLabel(S.data.classes[l.away.toClassId]))}</div>`
          : l.swapIn ? `<div class="lesson-note swap">${icon('swap')} Tausch: diese Stunde statt ${esc(clsLabel(l.swapFrom))}</div>`
          : l.cancelled ? `<div class="lesson-note cancel">${icon('ban')} Fällt aus: ${esc(l.cancelled)}${aus && !aus.classId ? ' (ganzer Tag)' : ''}</div>`
          : l.untis ? `<div class="lesson-note swap">${icon('info')} Zusätzliche Stunde laut WebUntis${l.ber ? ' (in deiner Bereitschaft)' : ''} – steht unter Mehrarbeit.</div>` : ''}
        ${exams.map(e => `<div class="lesson-note exam">${icon('flag')} ${esc(e.kind || 'Prüfung')}${e.note ? ' – ' + esc(e.note) : ''}</div>`).join('')}
        ${lTodos.length ? `<div class="sheet-todos"><h4>${icon('todo')} Vor dieser Stunde erledigen</h4>${todoList(lTodos, { course: false })}</div>` : ''}
        <div class="sheet-actions">
          ${l.untis ? `<button type="button" class="sheet-btn" data-sa="mehrarbeit">${icon('clock')}<span>Mehrarbeit: Kürzel eintragen / bearbeiten …</span></button>` : ''}
          <button type="button" class="sheet-btn" data-sa="todo">${icon('todo')}<span>To-do für diese Stunde …</span></button>
          <button type="button" class="sheet-btn" data-sa="noten">${icon('edit')}<span>Mündliche Noten eintragen</span></button>
          ${sw ? `<button type="button" class="sheet-btn" data-sa="tausch-edit">${icon('swap')}<span>Tausch bearbeiten / aufheben</span></button>` : ''}
          ${canSwap ? `<button type="button" class="sheet-btn" data-sa="tausch">${icon('swap')}<span>Stundentausch: stattdessen ${esc(partnersOf(c).map(o => o.subject || o.name).join(' / '))} …</span></button>` : ''}
          ${sw ? '' : aus ? `<button type="button" class="sheet-btn" data-sa="ausfall-edit">${icon('ban')}<span>${aus.classId ? 'Ausfall aufheben / bearbeiten' : 'Ganztägigen Ausfall bearbeiten'}</span></button>`
            : `<button type="button" class="sheet-btn" data-sa="ausfall">${icon('ban')}<span>Stunde fällt aus …</span></button>`}
          <button type="button" class="sheet-btn" data-sa="pruefung">${icon('flag')}<span>Prüfung an diesem Tag eintragen</span></button>
          <button type="button" class="sheet-btn" data-sa="kurs">${icon('book')}<span>Kurs öffnen</span></button>
        </div>`,
      actions: [{ label: 'Schließen', value: null }],
      mount: (root, close) => {
        root.querySelectorAll('[data-sa]').forEach(b => b.addEventListener('click', () => close(b.dataset.sa)));
        root.addEventListener('click', e => {
          const b = e.target.closest('[data-action="todoToggle"], [data-action="todoEdit"]'); if (!b) return;
          if (b.dataset.action === 'todoToggle') { todoToggle(b.dataset.id); b.closest('.todo')?.classList.toggle('done'); }
          else { close(null); A.todoEdit(b.dataset); }
        });
      }
    });
    if (r === 'noten') openNoten(cid, date);
    else if (r === 'mehrarbeit') maOpenUntis(l.untisId, date);
    else if (r === 'ausfall') {
      const reason = await openModal({
        title: 'Stunde fällt aus', autofocus: canHover(),
        body: `<p class="muted small">${esc(clsLabel(c))} · ${fmtLong(date)}</p><label class="field"><span>Grund (optional)</span><input id="m-r" maxlength="120" placeholder="z. B. Exkursion, krank, Klausuraufsicht"></label>`,
        actions: [{ label: 'Abbrechen', value: null }, { label: 'Als Ausfall speichern', cls: 'primary', run: root => root.querySelector('#m-r').value.trim() || 'Ausfall' }]
      });
      if (reason) {
        const id = uid();
        commit(d => { d.events[id] = { id, type: 'ausfall', kind: null, classId: cid, date, from: l.from, to: l.to, note: reason, updatedAt: now() }; });
        toast('Ausfall eingetragen', { undo: () => commit(d => { d.events[id] = { id, deleted: true, updatedAt: now() }; }) });
      }
    } else if (r === 'ausfall-edit') editEvent(aus, { edit: true });
    else if (r === 'tausch') swapDialog(null, { cid, date, from: l.from });
    else if (r === 'todo') todoDialog(null, { cid, date });
    else if (r === 'tausch-edit') swapDialog(sw);
    else if (r === 'pruefung') editEvent(null, { type: 'pruefung', cid, date });
    else if (r === 'kurs') { S.view = 'kurse'; S.courseId = cid; S.courseTab = 'ueberblick'; render(); window.scrollTo(0, 0); }
  }
  function openNoten(cid, date) {
    S.view = 'kurse'; S.courseId = cid; S.courseTab = 'muendlich'; S.classId = cid; S.detailStudent = null; S.assessId = null;
    if (date) { S.weekStart = weekKey(date); S.day = wdOf(date) < 5 ? date : null; }
    if (!weekHasLessons(cid, S.weekStart)) { S.weekStart = lessonWeek(cid, S.weekStart, -1); S.day = null; }
    S.cardIdx = 0; saveUI(); render(); window.scrollTo(0, 0);
  }

  async function newClassDialog() {
    let color = nextColor();
    const res = await openModal({
      title: 'Neuer Kurs', autofocus: canHover(),
      body: `<div class="two-col"><label class="field"><span>Kurs / Klasse</span><input id="m-name" maxlength="40" placeholder="z. B. 7b oder Q1"></label>
        <label class="field"><span>Fach</span><input id="m-subj" maxlength="40" placeholder="z. B. Deutsch"></label></div>
        <div class="field"><span>Farbe</span><div class="swatches" id="m-sw">${COLORS.map(c => `<button type="button" class="swatch ${c === color ? 'on' : ''}" style="--sw:${c}" data-c="${c}" aria-label="Farbe"></button>`).join('')}</div></div>
        <label class="field"><span>Kinder – ein Name pro Zeile (aus Excel einfügbar)</span><textarea id="m-names" rows="6" placeholder="Anna M.&#10;Ben K.&#10;…"></textarea></label>
        <p class="muted small">Die Unterrichtsstunden trägst du danach im Kurs unter „Stunden“ ein – oder importierst sie aus der Ganzjahresplanung.</p>`,
      mount: root => root.querySelector('#m-sw').addEventListener('click', e => {
        const b = e.target.closest('[data-c]'); if (!b) return;
        color = b.dataset.c;
        root.querySelectorAll('#m-sw .swatch').forEach(x => x.classList.toggle('on', x === b));
      }),
      actions: [{ label: 'Abbrechen' }, {
        label: 'Anlegen', cls: 'primary', run: root => {
          const name = root.querySelector('#m-name').value.trim();
          if (!name) { shake(root.querySelector('#m-name')); return false; }
          return { name, subject: root.querySelector('#m-subj').value.trim(), names: root.querySelector('#m-names').value };
        }
      }]
    });
    if (!res) return;
    const id = uid();
    S.classId = id; S.cardIdx = 0; S.view = 'kurse'; S.courseId = id; S.courseTab = res.names.trim() ? 'stundenplan' : 'schueler'; saveUI();
    let n = 0;
    commit(d => { d.classes[id] = { id, name: res.name, subject: res.subject, color, room: '', slots: [], updatedAt: now() }; n = addStudentsTo(d, id, res.names); });
    toast(`Kurs ${res.name} angelegt${n ? ` – ${plural(n, 'Kind', 'Kinder')}` : ''}`);
  }
  const parseNames = text => (text || '').split(/\r?\n/).map(s => s.replace(/\t+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean).map(s => s.slice(0, 80));
  function addStudentsTo(d, cid, text) {
    const names = parseNames(text);
    const used = usedCodes(d), nm = S.device.names || (S.device.names = {});
    for (const name of names) { const id = uid(); nm[id] = name; d.students[id] = { id, classId: cid, code: newCode(used), updatedAt: now() }; }
    return names.length;
  }
  function tombstoneStudent(d, sid) {
    for (const e of Object.values(d.entries)) if (!e.deleted && e.studentId === sid) d.entries[e.id] = { id: e.id, deleted: true, updatedAt: now() };
    const weg = (map, keys) => { for (const k of keys) if (!map[k].deleted) map[k] = { id: k, deleted: true, updatedAt: now() }; };
    weg(d.results, Object.keys(d.results).filter(k => k.endsWith('|' + sid)));
    weg(d.overrides, Object.keys(d.overrides).filter(k => k.split('|')[1] === sid));
    weg(d.warnings, Object.keys(d.warnings).filter(k => k.split('|')[1] === sid));
    weg(d.obs, Object.keys(d.obs).filter(k => d.obs[k].studentId === sid));
    d.students[sid] = { id: sid, deleted: true, updatedAt: now() };
    if (S.device.names) delete S.device.names[sid];
  }
  function updateClass(id, patch) { commit(d => { d.classes[id] = Object.assign({}, d.classes[id], patch, { updatedAt: now() }); }); }

  /* =====================================================================
     Aktionen: Passwort, Passkey, Einrichtungscode, Export, Sicherung
     ===================================================================== */
  async function askPassword(title, text) {
    return openModal({
      title, autofocus: true,
      body: `<p>${text}</p><input class="sr" type="text" autocomplete="username" value="Notenheft" tabindex="-1" aria-hidden="true"><label class="field"><span>Passwort</span><input type="password" id="m-pw" autocomplete="current-password"></label>`,
      actions: [{ label: 'Abbrechen', value: null }, { label: 'OK', cls: 'primary', run: root => root.querySelector('#m-pw').value || false }]
    });
  }
  async function askRemotePassword() {
    const pw = await openModal({
      title: 'Passwort geändert?', autofocus: true,
      body: `<p>Die Daten im GitHub-Speicher lassen sich mit dem Passwort dieses Geräts nicht entschlüsseln. Wurde das Passwort auf einem anderen Gerät geändert? Dann gib hier das <strong>neue</strong> Passwort ein.</p>
        <input class="sr" type="text" autocomplete="username" value="Notenheft" tabindex="-1" aria-hidden="true">
        <label class="field"><span>Neues Passwort</span><input type="password" id="m-pw" autocomplete="current-password"></label><p class="err" hidden></p>`,
      actions: [{ label: 'Abbrechen', value: null }, {
        label: 'Übernehmen', cls: 'primary', run: async root => {
          const p = root.querySelector('#m-pw').value;
          if (!p) return false;
          try { const r = await GH.get(S.device.gh); if (r) await Vault.decrypt(r.blob, p); return p; }
          catch (e) { modalErr(root, e.code === 'WRONG_PW' ? 'Auch dieses Passwort passt nicht.' : e.message); return false; }
        }
      }]
    });
    if (!pw) return;
    Vault.password = pw; Vault.salt = Vault.newSalt(); Vault.keys.clear();
    await persistLocal();
    const hadPk = !!Passkey.rec();
    Passkey.remove();
    S.sync.state = 'idle';
    toast(hadPk ? `Neues Passwort übernommen – bitte ${Passkey.label()} neu einrichten.` : 'Neues Passwort übernommen');
    syncNow({ force: true });
  }
  async function changePassword() {
    const res = await openModal({
      title: 'Passwort ändern', autofocus: true,
      body: `<input class="sr" type="text" autocomplete="username" value="Notenheft" tabindex="-1" aria-hidden="true">
        <label class="field"><span>Aktuelles Passwort</span><input type="password" id="m-cur" autocomplete="current-password"></label>
        <label class="field"><span>Neues Passwort (mind. 10 Zeichen)</span><input type="password" id="m-new" autocomplete="new-password"></label>
        <label class="field"><span>Neues Passwort wiederholen</span><input type="password" id="m-new2" autocomplete="new-password"></label>
        <p class="err" hidden></p>`,
      actions: [{ label: 'Abbrechen', value: null }, {
        label: 'Ändern', cls: 'primary', run: root => {
          const cur = root.querySelector('#m-cur').value, nw = root.querySelector('#m-new').value, nw2 = root.querySelector('#m-new2').value;
          if (cur !== Vault.password) { modalErr(root, 'Das aktuelle Passwort stimmt nicht.'); return false; }
          if (nw.length < 10) { modalErr(root, 'Das neue Passwort braucht mindestens 10 Zeichen.'); return false; }
          if (nw !== nw2) { modalErr(root, 'Die neuen Passwörter stimmen nicht überein.'); return false; }
          return nw;
        }
      }]
    });
    if (!res) return;
    if (ghReady() && !S.device.oldPw) S.device.oldPw = Vault.password;
    Vault.password = res; Vault.salt = Vault.newSalt(); Vault.keys.clear();
    await persistLocal();
    const hadPk = !!Passkey.rec();
    Passkey.remove();
    render();
    if (ghReady()) syncNow({ force: true });
    openModal({
      title: 'Passwort geändert',
      body: `<p>${ghReady() ? 'Auf deinen anderen Geräten fragt Notenheft beim nächsten Abgleich nach dem neuen Passwort (oben auf „Passwort?“ tippen).' : 'Das neue Passwort gilt ab sofort.'}</p>
        ${hadPk ? `<p>${Passkey.label()} wurde deaktiviert – richte es unter „Mehr“ einfach neu ein.</p>` : ''}`
    });
  }
  async function passkeyEnroll() {
    try {
      await Passkey.enroll(Vault.password);
      render();
      toast(`${Passkey.label()} ist eingerichtet`);
    } catch (e) {
      console.warn(e);
      if (e.name === 'NotAllowedError' || e.name === 'AbortError') return toast('Abgebrochen');
      openModal({ title: `${Passkey.label()} nicht verfügbar`, body: `<p>${esc(e.message || String(e))}</p><p class="muted small">Alternative: Beim Entsperren das Passwort im Schlüsselbund (iCloud bzw. Browser) speichern lassen – dann füllt ${isIOS() ? 'Face ID' : 'der Browser'} es automatisch aus.</p>` });
    }
  }
  async function passkeyUnlock() {
    const err = $('#pk-err');
    try {
      const pw = await Passkey.unlock();
      await unlockWith(pw);
    } catch (e) {
      console.warn(e);
      if (e.code === 'WRONG_PW') { Passkey.remove(); render(); toast(`${Passkey.label()} passt nicht mehr zum Passwort – bitte Passwort eingeben und neu einrichten.`, { error: true }); return; }
      if (err && e.name !== 'NotAllowedError' && e.name !== 'AbortError') { err.textContent = e.message; err.hidden = false; }
    }
  }
  async function unlockWith(pw) {
    let blob;
    try { blob = JSON.parse(localStorage.getItem(LS_VAULT)); } catch { throw new Error('Gespeicherte Daten sind beschädigt.'); }
    const obj = await Vault.decrypt(blob, pw);
    Vault.password = pw; Vault.salt = blob.salt;
    await Vault.key(blob.salt, blob.iter, pw);
    S.data = normalizeData(obj.data);
    S.device = Object.assign(defaultDevice(), obj.device || {});
    const migrated = adoptData();
    if (migrated) { persistLocal(); scheduleSync(1000); }
    S.lastActivity = now();
    S.heuteDate = null; S.ckDate = null; S.planWeek = toISO(mondayOf(new Date())); S.weekStart = S.planWeek;
    if (S.startMenu !== false) S.view = 'start'; // beim Öffnen: Startmenü
    render();
    const nd = dedupeEntries();
    if (nd) toast(`${plural(nd, 'doppelte Note', 'doppelte Noten')} am selben Tag bereinigt – jeweils die zuletzt eingetragene zählt.`, { ms: 6000 });
    syncNow();
    kzAutoLesen(true);
  }
  async function makeSetupCode() {
    const blob = await Vault.encrypt({ gh: S.device.gh });
    const code = 'NH1.' + b64url(utf8(JSON.stringify(blob)));
    await openModal({
      title: 'Einrichtungscode',
      body: `<p>Auf dem anderen Gerät Notenheft öffnen → <strong>Gerät verbinden</strong> → Code einfügen → Passwort eingeben.</p>
        <p class="muted small">Der Code enthält deinen GitHub-Zugang, ist aber mit deinem Passwort verschlüsselt. Du kannst ihn dir also z. B. per Mail oder über OneDrive schicken – ohne Passwort ist er wertlos.</p>
        <textarea class="code" readonly rows="6">${code}</textarea>`,
      actions: [{ label: 'Schließen', value: null }, {
        label: 'Kopieren', cls: 'primary', run: async root => {
          try { await navigator.clipboard.writeText(code); toast('Code kopiert'); }
          catch { root.querySelector('textarea').select(); toast('Bitte markierten Code kopieren', { error: true }); }
          return false;
        }
      }]
    });
  }
  async function makeNameList() {
    const list = {};
    for (const st of live(S.data.students)) { const n = (S.device.names || {})[st.id]; if (n && st.code) list[st.code] = n; }
    const blob = await Vault.encrypt({ names: list });
    const json = JSON.stringify(blob);
    const code = 'NN1.' + b64url(utf8(json));
    await openModal({
      title: 'Namensliste für ein anderes Gerät',
      body: `<p>Auf dem anderen Gerät: <strong>Mehr → Namensliste importieren</strong> → Code einfügen.</p>
        <p class="muted small">Der Code enthält die Klarnamen (${Object.keys(list).length}), ist aber mit deinem Passwort verschlüsselt. Er gehört nicht in GitHub, sondern z. B. in eine Mail an dich selbst oder in OneDrive. Danach löschen.</p>
        <textarea class="code" readonly rows="6">${code}</textarea>`,
      actions: [{ label: 'Schließen', value: null }, {
        label: 'Kopieren', cls: 'primary', run: async root => {
          try { await navigator.clipboard.writeText(code); toast('Code kopiert'); }
          catch { root.querySelector('textarea').select(); toast('Bitte markierten Code kopieren', { error: true }); }
          return false;
        }
      }]
    });
  }
  async function importNameList() {
    const code = await openModal({
      title: 'Namensliste importieren', autofocus: true,
      body: `<p class="muted small">Code vom anderen Gerät einfügen (beginnt mit NN1.). Vorhandene Namen werden überschrieben, wenn sie im Code stehen.</p>
        <textarea id="m-code" class="code" rows="6" placeholder="NN1.…" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea><p class="err" hidden></p>`,
      actions: [{ label: 'Abbrechen', value: null }, { label: 'Importieren', cls: 'primary', run: root => root.querySelector('#m-code').value.replace(/\s+/g, '') || false }]
    });
    if (!code) return;
    try {
      if (!code.startsWith('NN1.')) throw new Error('Das ist keine Namensliste.');
      let blob; try { blob = JSON.parse(unutf8(fromB64url(code.slice(4)))); } catch { throw new Error('Der Code ist unvollständig oder beschädigt.'); }
      let obj; try { obj = await Vault.decrypt(blob); } catch (e) { if (e.code === 'WRONG_PW') throw new Error('Der Code wurde mit einem anderen Passwort erstellt.'); throw e; }
      const nm = S.device.names || (S.device.names = {});
      let n = 0;
      for (const st of live(S.data.students)) { const v = obj.names?.[st.code]; if (v) { nm[st.id] = v; n++; } }
      hydrateNames(); render(); persistLocal();
      toast(`${plural(n, 'Name', 'Namen')} übernommen${missingNames() ? `, ${missingNames()} fehlen noch` : ''}`);
    } catch (e) { toast(e.message, { error: true }); }
  }
  async function decodeSetupCode(code, pw) {
    code = code.replace(/\s+/g, '');
    if (!code.startsWith('NH1.')) throw new Error('Das ist kein gültiger Einrichtungscode.');
    let blob;
    try { blob = JSON.parse(unutf8(fromB64url(code.slice(4)))); } catch { throw new Error('Der Einrichtungscode ist unvollständig oder beschädigt.'); }
    try { return (await Vault.decrypt(blob, pw)).gh; }
    catch (e) { if (e.code === 'WRONG_PW') throw new Error('Das Passwort passt nicht zum Einrichtungscode.'); throw e; }
  }

  function csvCell(v) {
    if (v == null) return '';
    const s = String(v);
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  const safeName = s => String(s).replace(/[^\wäöüÄÖÜß.-]+/g, '_');
  async function saveFile(name, blob) {
    if (isIOS() && navigator.canShare) {
      const file = new File([blob], name, { type: blob.type });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; }
        catch (e) { if (e.name === 'AbortError') return; }
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  async function downloadCSV(name, rows) {
    const ok = await confirmDialog('CSV exportieren', 'Die CSV-Datei ist <strong>nicht verschlüsselt</strong>. Bitte nur auf einem dafür genehmigten Gerät speichern und nach Gebrauch löschen.', 'Exportieren');
    if (!ok) return;
    const text = '﻿' + rows.map(r => r.map(csvCell).join(';')).join('\r\n');
    saveFile(name, new Blob([text], { type: 'text/csv;charset=utf-8' }));
  }
  function exportOverview() {
    const cls = ensureClass(); if (!cls) return;
    const [from, to] = rangeFor(S.ovRange);
    const rows = overviewRows(cls, from, to);
    const { weeks, cells } = matrixCells(entriesOf(cls.id, from, to));
    const out = [['Kurs', 'Fach', 'Name', 'Durchschnitt', 'Anzahl Noten', 'fehlte', 'ohne Note', ...weeks.map(w => `KW ${isoWeek(parseISO(w))} (${fmtISO(w, true)})`)]];
    for (const { s, st } of rows) {
      out.push([cls.name, cls.subject || '', s.name, st.avg == null ? '' : avgNum(st.avg, 2, cls), st.count, st.absent, st.nb,
        ...weeks.map(w => { const c = weekCell(cells.get(s.id + '|' + w)); return c.avg != null ? avgNum(c.avg, 2, cls) : c.txt === '–' ? 'ohne Note' : c.txt; })]);
    }
    downloadCSV(`Notenheft_${safeName(cls.name)}_${safeName(cls.subject || '')}_Uebersicht_${todayISO()}.csv`, out);
  }
  function exportEntries() {
    const cls = ensureClass(); if (!cls) return;
    const [from, to] = rangeFor(S.ovRange);
    const out = [['Datum', 'KW', 'Kurs', 'Fach', 'Name', 'Art', 'Note', 'Notiz']];
    for (const e of entriesOf(cls.id, from, to).sort(byDate)) {
      const s = S.data.students[e.studentId];
      if (!s || s.deleted) continue;
      out.push([fmtISO(e.date, true), isoWeek(parseISO(e.date)), cls.name, cls.subject || '', s.name,
        e.kind === 'note' ? 'Note' : e.kind === 'fehlte' ? 'fehlte' : 'ohne Note', e.grade ?? '', e.note || '']);
    }
    downloadCSV(`Notenheft_${safeName(cls.name)}_${safeName(cls.subject || '')}_Eintraege_${todayISO()}.csv`, out);
  }
  /* ---------- Notenexport als Excel (nur auf dem Gerät; Namen verlassen es nicht) ---------- */
  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  function zipStore(files) { // [{ name, data: Uint8Array }] → ZIP ohne Kompression (reicht für Excel)
    const enc = new TextEncoder(), parts = [], central = []; let off = 0;
    for (const f of files) {
      const nm = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, nm.length, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint32(16, crc, true); ch.setUint32(20, sz, true); ch.setUint32(24, sz, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
      central.push(new Uint8Array(ch.buffer), nm);
      off += 30 + nm.length + sz;
    }
    const cs = central.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function xlsxBlob(sheets) { // [{ name, rows: [[Wert | { v, s }]], cols: [Breite] }]; s: 1 = fett, 2 = Zahl 0,00, 3 = Titel
    const enc = new TextEncoder(), x = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const colL = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
    const used = new Set();
    const nameOf = n => { let b = String(n).replace(/[\[\]:*?/\\]/g, '-').slice(0, 31) || 'Blatt', k = b, i = 2; while (used.has(k.toLowerCase())) k = b.slice(0, 28) + ' ' + i++; used.add(k.toLowerCase()); return k; };
    const names = sheets.map(sh => nameOf(sh.name));
    const sheetXml = sh => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">${sh.freeze ? `<pane xSplit="1" ySplit="${sh.freeze}" topLeftCell="B${sh.freeze + 1}" activePane="bottomRight" state="frozen"/>` : ''}</sheetView></sheetViews>`
      + (sh.cols ? `<cols>${sh.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '')
      + `<sheetData>${sh.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c0, ci) => { if (c0 == null || c0 === '') return ''; const c = typeof c0 === 'object' ? c0 : { v: c0 }; const ref = colL(ci) + (ri + 1), st = c.s ? ` s="${c.s}"` : '';
        return typeof c.v === 'number' && isFinite(c.v) ? `<c r="${ref}"${st || ' s="2"'}><v>${c.v}</v></c>` : `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${x(c.v)}</t></is></c>`; }).join('')}</row>`).join('')}</sheetData></worksheet>`;
    const files = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.00"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf fontId="2" applyFont="1"/></cellXfs></styleSheet>`],
      ...sheets.map((sh, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sh)])
    ];
    return zipStore(files.map(([name, t]) => ({ name, data: enc.encode(t) })));
  }
  const TREND_T = { up: '↑ besser', down: '↓ schlechter', flat: '→ gleich' };
  function notenExportSheets(pseudo = false) { // pseudo: statt Namen nur Kürzel (für den PC, der die Namen selbst einsetzt)
    const tc = termCfg(), t = todayISO(), cs = classesSorted().filter(c => studentsOf(c.id).length);
    const H = v => ({ v, s: 1 }), N = v => v == null ? '' : Math.round(v * 100) / 100;
    const over = [[{ v: `Notenheft – Notenübersicht Schuljahr ${tc.sy}/${String(tc.sy + 1).slice(2)} · Stand ${fmtISO(t, true)}`, s: 3 }], [],
      [H('Kurs'), H('Fach'), H('Kinder'), H('Ø mündlich (Halbjahr)'), H('Ø Zeugnis 1. HJ'), H('Ø Zeugnis 2. HJ / Jahr'), H('Arbeiten/Klausuren'), H('Tests')]];
    const sheets = [];
    for (const c of cs) {
      const sts = studentsOf(c.id), zt = termsFor(levelOf(c)).filter(x => x.zeugnis);
      const [hf, ht] = rangeFor('hj');
      const schr = assessmentsOf(c.id, 'schriftlich'), vok = assessmentsOf(c.id, 'vokabel'), praes = assessmentsOf(c.id, 'praesentation');
      const ents = entriesOf(c.id, tc.start, tc.end);
      const weeks = [...new Set(ents.map(e => weekKey(e.date)))].sort();
      const tk = takeoverOf(c);
      const head = [H('Name'), H('Ø mündlich'), H('Tendenz'), ...(tk ? [H('SoMi Vorgänger')] : []), ...zt.flatMap(z => [H(`SoMi ${z.short}`), H(`schriftl. ${z.short}`), H(`Vorschlag ${z.short}`), H(`Zeugnis ${z.short}`), H(`Begründung ${z.short}`)]),
        ...schr.map(a => H(`${a.title} (${fmtISO(a.date)})`)), ...vok.map(a => H(`${a.title} (${fmtISO(a.date)})`)), ...praes.map(a => H(`${a.title} (${fmtISO(a.date)})`)), ...weeks.map(w => H(`KW ${isoWeek(parseISO(w))}`))];
      const rows = [[{ v: `${clsLabel(c)} – ${levelLabel(c)} · ${plural(sts.length, 'Kind', 'Kinder')}${tk ? ` · übernommen am ${fmtISO(tk, true)}` : ''}`, s: 3 }], [], head];
      const zAvg = zt.map(() => []), mAvg = [];
      for (const st of sts) {
        const se = ents.filter(e => e.studentId === st.id), m = stats(se.filter(e => e.date >= hf && e.date <= ht));
        if (m.avg != null) mAvg.push(m.avg);
        const row = [pseudo ? { v: st.km || st.code || '?', kz: st.km || null } : st.name, N(m.avg), TREND_T[m.trend] || ''];
        if (tk) { const p = priorSomiOf(c, st); row.push(p ? gradeText(c, p.value) : ''); }
        zt.forEach((z, i) => { const r = calc(st, z, c); if (r.final != null) zAvg[i].push(r.final);
          row.push(N(r.somi), N(r.schr), r.suggest != null ? gradeText(c, r.suggest) : '', r.final != null ? gradeText(c, r.final) : '', r.override?.reason || ''); });
        for (const a of [...schr, ...vok, ...praes]) { const r = resultOf(a.id, st.id); row.push(!r ? '' : r.value == null ? 'fehlte' : gradeText(c, r.value)); }
        for (const w of weeks) { const es = se.filter(e => weekKey(e.date) === w); row.push(es.map(e => e.kind === 'note' ? e.grade : e.kind === 'fehlte' ? 'f' : '–').join(' ')); }
        rows.push(row);
      }
      rows.push([], [H('Kursschnitt'), N(mAvg.length ? mean(mAvg) : null), '', ...(tk ? [''] : []), ...zt.flatMap((z, i) => ['', '', '', zAvg[i].length ? gradeText(c, mean(zAvg[i])) : '', ''])]);
      sheets.push({ name: `${c.name} ${c.subject || ''}`.trim(), rows, cols: [26, 11, 13, ...(tk ? [14] : []), ...zt.flatMap(() => [10, 11, 12, 11, 24]), ...schr.map(() => 16), ...vok.map(() => 14), ...praes.map(() => 14), ...weeks.map(() => 8)], freeze: 3 });
      over.push([c.name, c.subject || '', sts.length, N(mAvg.length ? mean(mAvg) : null), ...zt.slice(0, 2).map((z, i) => zAvg[i].length ? gradeText(c, mean(zAvg[i])) : ''), schr.length, vok.length]);
    }
    return [{ name: 'Übersicht', rows: over, cols: [14, 16, 8, 20, 16, 16, 18, 8] }, ...sheets];
  }
  async function notenExcel() {
    if (missingNames()) toast(`Auf diesem Gerät fehlen ${missingNames()} Namen – dort stehen nur Kürzel.`, { ms: 6000 });
    await saveFile(`Notenheft_Noten_${todayISO()}.xlsx`, xlsxBlob(notenExportSheets()));
  }
  async function sicherungKomplett(todoId) { // Zeugnis-To-do: Excel + verschlüsselte Sicherung
    await notenExcel();
    await backupDownload();
    if (todoId && S.data.todos[todoId]) commit(d => { d.todos[todoId] = Object.assign({}, d.todos[todoId], { done: true, doneAt: now(), updatedAt: now() }); });
  }
  function zeugnisSicherungTodo() { // alle Kurse mit Zeugnisnoten → To-do „Alle Noten sichern“
    if (!S.data) return;
    const t = todayISO(), cs = classesSorted().filter(c => studentsOf(c.id).length);
    if (!cs.length) return;
    for (const key of ['HJ1', 'HJ2']) {
      const id = `sichern-${termCfg().sy}-${key}`;
      if (S.data.todos[id]) continue;
      const fertig = cs.every(c => { const z = termsFor(levelOf(c)).find(x => x.key === key); return z && t >= addDaysISO(z.to, -28) && t <= addDaysISO(z.to, 21) && studentsOf(c.id).every(st => calc(st, z, c).final != null); });
      if (!fertig) continue;
      commit(d => { d.todos[id] = { id, auto: 'sichern', cat: 'sonst', text: `Alle Noten sichern (Zeugnis ${key === 'HJ1' ? '1.' : '2.'} Halbjahr)`, note: 'Antippen: Excel-Übersicht und verschlüsselte Sicherung speichern', classId: null, date: t, done: false, createdAt: now(), updatedAt: now() }; }, { sync: true });
    }
  }
  async function pcSichLaden() { // Rückmeldung des PCs: wann und wohin zuletzt gesichert wurde
    if (!ghReady()) return;
    try { const f = await GH.getText(S.device.gh, 'pc/sicherung.json'); if (f) { S.pcSich = JSON.parse(f.text); if (S.view === 'kurse' && S.kurseTab === 'sicherung') render(); } }
    catch (e) { console.warn('Sicherungsstand:', e); }
  }
  async function backupDownload() {
    const blob = await Vault.encrypt({ data: S.data, names: S.device.names || {} });
    saveFile(`Notenheft_Sicherung_${todayISO()}.json`, new Blob([JSON.stringify(blob)], { type: 'application/json' }));
  }
  async function importBackup(file) {
    if (!file) return;
    let blob;
    try { blob = JSON.parse(await file.text()); } catch { return toast('Datei nicht lesbar', { error: true }); }
    let obj;
    try { obj = await Vault.decrypt(blob); }
    catch (e) {
      if (e.code !== 'WRONG_PW') return toast('Keine gültige Notenheft-Sicherung', { error: true });
      const pw = await askPassword('Sicherung entschlüsseln', 'Diese Sicherung wurde mit einem anderen Passwort erstellt.');
      if (!pw) return;
      try { obj = await Vault.decrypt(blob, pw); } catch { return toast('Passwort falsch', { error: true }); }
    }
    const ok = await confirmDialog('Sicherung einspielen', 'Die Sicherung wird mit den vorhandenen Daten zusammengeführt. Bei Unterschieden gewinnt die jeweils neuere Änderung.', 'Einspielen');
    if (!ok) return;
    const nm = S.device.names || (S.device.names = {});
    for (const [k, v] of Object.entries(obj.names || {})) if (!nm[k]) nm[k] = v;
    const merged = mergeData(S.data, normalizeData(obj.data));
    migrateNames(merged);
    commit(d => { Object.assign(d, merged); });
    toast('Sicherung eingespielt');
  }

  async function lock() {
    if (!S.data) return;
    if (S.sync.timer || S.sync.running) { try { await Promise.race([syncNow(), sleep(8000)]); } catch { /* egal */ } }
    await persistChain;
    closeModal();
    S.data = null; S.device = null; Vault.clear();
    S.detailStudent = null; S.courseId = null;
    S.sync = freshSync();
    render();
  }

  function formBusy(form, on) {
    const b = form.querySelector('[type=submit]');
    if (!b) return;
    if (on) { b.dataset.label = b.innerHTML; b.textContent = 'Bitte warten …'; b.disabled = true; }
    else { b.innerHTML = b.dataset.label || b.innerHTML; b.disabled = false; }
  }
  function formErr(form, msg) {
    const p = form.querySelector('.err');
    if (p) { p.textContent = msg; p.hidden = false; }
    shake(p);
  }
  async function runForm(form, fn) {
    formBusy(form, true);
    try { await fn(); }
    catch (e) { console.warn(e); if (document.body.contains(form)) formErr(form, e.message || String(e)); }
    finally { if (document.body.contains(form)) formBusy(form, false); }
  }

  /* =====================================================================
     Formulare, Auswahlfelder, Klick-Aktionen
     ===================================================================== */
  const F = {
    setupNew(f) {
      const el = f.elements;
      if (el.pw.value.length < 10) return formErr(f, 'Bitte mindestens 10 Zeichen.');
      if (el.pw.value !== el.pw2.value) return formErr(f, 'Die Passwörter stimmen nicht überein.');
      if (!el.ok.checked) return formErr(f, 'Bitte den Hinweis zum Passwort bestätigen.');
      return runForm(f, async () => {
        Vault.password = el.pw.value; Vault.salt = Vault.newSalt();
        S.data = emptyData(); S.device = defaultDevice();
        await persistLocal();
        requestPersist();
        S.view = 'start'; S.lastActivity = now(); saveUI();
        render();
        toast('Notenheft angelegt – importiere jetzt deine Planung oder lege Kurse an.');
      });
    },
    setupConnect(f) {
      const el = f.elements;
      const pw = el.pw.value;
      if (!pw) return formErr(f, 'Bitte das Passwort eingeben.');
      return runForm(f, async () => {
        const code = el.code.value.trim();
        let gh;
        if (code) gh = await decodeSetupCode(code, pw);
        else {
          gh = parseGh(el.owner.value, el.repo.value, el.path.value, el.token.value);
          if (!gh.owner || !gh.repo || !gh.token) throw new Error('Bitte den Einrichtungscode einfügen oder alle GitHub-Felder ausfüllen.');
        }
        await GH.checkRepo(gh);
        const remote = await GH.get(gh);
        let data;
        if (remote) {
          try { data = (await Vault.decrypt(remote.blob, pw)).data; }
          catch (e) { if (e.code === 'WRONG_PW') throw new Error('Das Passwort passt nicht zu den gespeicherten Daten.'); throw e; }
        } else {
          const ok = await confirmDialog('Noch keine Daten', 'Im Repository liegen noch keine Notenheft-Daten. Mit einem leeren Notenheft beginnen?', 'Leer beginnen');
          if (!ok) return;
          if (pw.length < 10) throw new Error('Für ein neues Notenheft bitte ein Passwort mit mindestens 10 Zeichen wählen.');
          data = emptyData();
        }
        Vault.password = pw;
        Vault.salt = remote?.blob?.salt || Vault.newSalt();
        S.data = normalizeData(data);
        S.device = Object.assign(defaultDevice(), { gh });
        adoptData();
        S.sync.repoOk = true;
        await persistLocal();
        requestPersist();
        S.view = 'start'; S.lastActivity = now(); saveUI();
        render();
        toast(missingNames() ? `Verbunden. Es fehlen noch ${missingNames()} Namen – Mehr → Einstellungen → „Namen aus Kürzel-Tabelle“.` : 'Verbunden – Daten geladen.', { ms: missingNames() ? 7000 : 3200 });
        syncNow();
      });
    },
    unlock(f) {
      const pw = f.elements.pw.value;
      if (!pw) return formErr(f, 'Bitte das Passwort eingeben.');
      return runForm(f, async () => {
        try { await unlockWith(pw); }
        catch (e) { if (e.code === 'WRONG_PW') { f.elements.pw.select(); throw new Error('Falsches Passwort.'); } throw e; }
      });
    },
    ghSave(f) {
      const el = f.elements;
      const old = S.device.gh || {};
      const gh = parseGh(el.owner.value, el.repo.value, el.path.value, el.token.value || old.token);
      if (!gh.owner || !gh.repo || !gh.token) return formErr(f, 'Bitte Benutzername, Repository und Token ausfüllen.');
      return runForm(f, async () => {
        await GH.checkRepo(gh);
        S.device.gh = gh;
        S.sync.repoOk = true; S.sync.state = 'idle';
        await persistLocal();
        render();
        toast('Verbindung klappt – synchronisiere …');
        syncNow({ force: true });
      });
    },
    addStudents(f) {
      const cid = S.courseId;
      let n = 0;
      commit(d => { n = addStudentsTo(d, cid, f.elements.names.value); });
      if (n) toast(`${plural(n, 'Kind', 'Kinder')} hinzugefügt`);
    },
    addSlot(f) {
      const el = f.elements;
      const c = S.data.classes[S.courseId];
      const wd = +el.wd.value, from = +el.from.value, to = Math.max(from, +el.to.value);
      const slots = (c.slots || []).filter(s => !(s.wd === wd && s.from === from));
      slots.push({ wd, from, to, room: el.room.value.trim() });
      updateClass(c.id, { slots });
      toast(`${WD_LONG[wd - 1]}, ${pLabel(from, to)} hinzugefügt`);
    },
    addObs(f) {
      const text = f.elements.text.value.trim();
      if (!text) return shake(f.elements.text);
      const s = S.data.students[f.elements.sid.value];
      const id = uid();
      commit(d => { d.obs[id] = { id, classId: s.classId, studentId: s.id, date: f.elements.date.value || todayISO(), text, updatedAt: now() }; });
      toast('Beobachtung gespeichert');
    },
    addHoliday(f) {
      const el = f.elements;
      const name = el.name.value.trim(), from = el.from.value, to = el.to.value || el.from.value;
      if (!name || !from) return shake(f);
      const id = uid();
      commit(d => { d.holidays[id] = { id, name, from: from <= to ? from : to, to: from <= to ? to : from, updatedAt: now() }; });
      toast('Gespeichert');
    }
  };

  const C = {
    startMenu(v, el) { S.startMenu = el.checked; saveUI(); toast(el.checked ? 'Startmenü beim Öffnen: an' : 'Startmenü beim Öffnen: aus'); },
    setClass(v) { S.classId = v; S.cardIdx = 0; S.detailStudent = null; saveUI(); render(); },
    setRange(v) {
      S.ovRange = v;
      if (v === 'custom' && !S.ovFrom) { const [a, b] = rangeFor('hj'); S.ovFrom = a; S.ovTo = b; }
      render();
    },
    setFrom(v) { S.ovFrom = v || null; render(); },
    setTo(v) { S.ovTo = v || null; render(); },
    setWeighting(v) { commit(d => { d.settings = Object.assign({}, d.settings, { weighting: v, updatedAt: now() }); }); },
    setLock(v) { S.device.lockMinutes = +v; persistLocal(); toast('Gespeichert'); },
    className(v) { const c = S.data.classes[S.courseId]; if (!c || !v.trim()) return render(); updateClass(c.id, { name: v.trim() }); },
    classSubject(v) { const c = S.data.classes[S.courseId]; if (c) updateClass(c.id, { subject: v.trim() }); },
    classRoom(v) { const c = S.data.classes[S.courseId]; if (c) updateClass(c.id, { room: v.trim() }); },
    copyStudents(v) {
      if (!v) return;
      const mine = new Map(studentsOf(S.courseId).map(s => [s.name.toLowerCase(), s]));
      const src = studentsOf(v);
      let n = 0;
      commit(d => {
        const used = usedCodes(d), nm = S.device.names || (S.device.names = {});
        for (const s of src) {
          const have = mine.get(s.name.toLowerCase());
          if (have) { if (s.km && !have.km) d.students[have.id] = Object.assign({}, d.students[have.id], { km: s.km, updatedAt: now() }); continue; }
          const id = uid(); nm[id] = s.name;
          d.students[id] = Object.assign({ id, classId: S.courseId, code: newCode(used), updatedAt: now() }, s.km ? { km: s.km } : {});
          n++;
        }
      });
      toast(n ? `${plural(n, 'Kind', 'Kinder')} übernommen` : 'Alle Namen sind schon vorhanden');
      kmRetryPending();
    },
    periodTime(v, el) {
      const i = +el.dataset.i, k = el.dataset.k;
      commit(d => {
        const P = d.settings.periods.map(p => ({ ...p }));
        P[i] = Object.assign({}, P[i], { [k]: v });
        d.settings = Object.assign({}, d.settings, { periods: P, updatedAt: now() });
      });
    },
    importXlsx(v, el) { const file = el.files && el.files[0]; el.value = ''; importPlanning(file); },
    tPast(v, el) { S.tPast = el.checked; render(); },
    maZaehlt(v, el) { const id = el.dataset.id; commit(d => { const m = d.mehrarbeit[id]; if (m) d.mehrarbeit[id] = Object.assign({}, m, { zaehlt: el.checked, updatedAt: now() }); }); },
    maGrund(v, el) { const id = el.dataset.eid; commit(d => { const e = d.events[id]; if (e) d.events[id] = Object.assign({}, e, { grund: v, ersatzlos: v === 'ersatzlos', updatedAt: now() }); }); },
    maErsatzlos(v, el) { const id = el.dataset.eid; commit(d => { const e = d.events[id]; if (e) d.events[id] = Object.assign({}, e, { ersatzlos: el.checked, updatedAt: now() }); }); },
    importKA(v, el) { const file = el.files && el.files[0]; el.value = ''; importKA(file); },
    importKuerzel(v, el) { const file = el.files && el.files[0]; el.value = ''; importKuerzel(file); },
    namesFromKuerzel(v, el) { const file = el.files && el.files[0]; el.value = ''; namesFromKuerzel(file); },
    importKm(v, el) { const file = el.files && el.files[0]; el.value = ''; kmImportFile(file); },
    setZTerm(v) { S.zTerm = v; render(); },
    setSQTerm(v) { S.sqTerm = v; render(); },
    toggleWarn(v, el) {
      const key = el.dataset.key;
      commit(d => { d.warnings[key] = el.checked ? { id: key, classId: el.dataset.cid, studentId: el.dataset.sid, warned: true, date: todayISO(), updatedAt: now() } : { id: key, deleted: true, updatedAt: now() }; });
    },
    warnDeadline(v) { C.termDate(v, { dataset: { k: 'warnDeadline' } }); },
    termDate(v, el) {
      const sy = termCfg().sy, k = el.dataset.k;
      commit(d => {
        const terms = Object.assign({}, d.settings.terms || {});
        terms[sy] = Object.assign({}, terms[sy] || {}, { [k]: v || null });
        if (!v) delete terms[sy][k];
        d.settings = Object.assign({}, d.settings, { terms, updatedAt: now() });
      });
    },
    classLevel(v) { if (S.courseId) updateClass(S.courseId, { level: v }); },
    gewSomi(v, el) {
      const c = curCls(); if (!c) return;
      const k = el.dataset.k;
      updateClass(c.id, { gew: Object.assign(gewNur(c), { [k]: gewMax(c, k, +v) }) });
      document.querySelector(`#app [data-change="gewSomi"][data-k="${k}"]`)?.focus({ preventScroll: true });
    },
    gewArbeit(v, el) {
      const aid = el.dataset.aid;
      commit(d => { d.assessments[aid] = Object.assign({}, d.assessments[aid], { weight: +v, updatedAt: now() }); });
      document.querySelector(`#app [data-change="gewArbeit"][data-aid="${aid}"]`)?.focus({ preventScroll: true });
    },
    classVocab(v, el) { if (S.courseId) updateClass(S.courseId, { vocab: el.checked }); },
    fehlPick(v, el) {
      const set = new Set(S.fehlPick || []);
      if (el.checked) set.add(el.dataset.key); else set.delete(el.dataset.key);
      S.fehlPick = [...set]; render();
    },
    myName(v) { commit(d => { d.prefs.profil = { id: 'profil', name: v.trim().slice(0, 30), updatedAt: now() }; }); },
    classNoOral(v, el) { if (S.courseId) updateClass(S.courseId, { noOral: el.checked }); },
    classGradeMode(v) { if (S.courseId) updateClass(S.courseId, { gradeMode: v === 'stunde' ? 'stunde' : 'woche' }); },
    classExams(v) { if (S.courseId) updateClass(S.courseId, { examsPerHj: v ? +v : null }); },
    classTakeover(v) { if (S.courseId) { updateClass(S.courseId, { takeover: /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null }); render(); } },
    backupImport(v, el) { const file = el.files && el.files[0]; el.value = ''; importBackup(file); }
  };

  const A = {
    back() { goBack(); },
    togglePast() { S.showPast = !S.showPast; render(); },
    scrollTo(d) { document.getElementById(d.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
    startNoten() { startNoten(); },
    startTodos() { S.view = 'heute'; S.heuteDate = null; render(); setTimeout(() => document.getElementById('h-todos')?.scrollIntoView({ block: 'start' }), 30); },
    async startExam(d) {
      const e = S.data.events[d.eid]; if (!e) return;
      openCourseTab(e.classId, 'tests');
      editAssessment(null, { cid: e.classId, type: 'schriftlich', title: e.kind || 'Klassenarbeit', date: e.date });
    },
    async startVocab() {
      const cid = await pickCourse('Vokabeltest – welcher Kurs?', classesSorted().filter(c => c.vocab && studentsOf(c.id).length));
      if (!cid) return;
      openCourseTab(cid, 'tests');
      editAssessment(null, { cid, type: 'vokabel' });
    },
    async startGram() {
      const cid = await pickCourse('Test – irregular verbs: welcher Kurs?', classesSorted().filter(c => c.vocab && studentsOf(c.id).length));
      if (!cid) return;
      openCourseTab(cid, 'tests');
      const id = await editAssessment(null, { cid, type: 'vokabel', scale: 'gram30' });
      if (id) { S.assessId = id; S.vIdx = 0; S.vMode = 'karte'; render(); }
    },
    async startZeugnis() {
      const cid = await pickCourse('Zeugnisnoten – welcher Kurs?', classesSorted().filter(c => studentsOf(c.id).length), false);
      if (cid) { S.zTab = 'noten'; S.zTerm = null; openCourseTab(cid, 'zeugnis'); }
    },
    todoToggle(d) { todoToggle(d.id); },
    todoEdit(d) { const x = S.data.todos[d.id], e = x?.eid && S.data.events[x.eid];
      if (x && x.auto === 'sichern') sicherungKomplett(x.id); else if (x && x.auto === 'mehrarbeit') maAntrag(x.ym); else if (x && x.auto === 'pruefnoten' && e && !e.deleted) examNoten(e); else if (x) todoDialog(x); },
    maAntrag(d) { maAntrag(d.ym); },
    maGrundSet(d) { const id = d.eid; commit(x => { const e = x.events[id]; if (e) x.events[id] = Object.assign({}, e, { grund: d.g, ersatzlos: d.g === 'ersatzlos', updatedAt: now() }); }); },
    newTodo(d) { todoDialog(null, { cid: d.cid || '', ...(d.date !== undefined ? { date: d.date } : {}) }); },
    todoFilter(d) { S.todoFilter = d.f || ''; render(); },
    todoFilterGo(d) { S.todoFilter = d.f || ''; S.view = 'todos'; saveUI(); render(); window.scrollTo(0, 0); },
    todoShowDone() { S.todoDone = !S.todoDone; render(); },
    async todoClean() {
      const f = S.todoFilter || '';
      const xs = live(S.data.todos).filter(x => x.done && (!f || (f === '-' ? !x.classId : x.classId === f)));
      if (!xs.length || !await confirmDialog('Erledigte entfernen?', `${plural(xs.length, 'erledigtes To-do wird', 'erledigte To-dos werden')} gelöscht.`, 'Entfernen', true)) return;
      commit(d => { for (const x of xs) d.todos[x.id] = { id: x.id, deleted: true, updatedAt: now() }; });
      toast('Aufgeräumt');
    },
    maOpen(d) { if (d.mid) { const m = S.data.mehrarbeit?.[d.mid]; if (m && !m.deleted) maEdit(m); } else maOpenUntis(d.uid, d.date); },
    maNew() { maEdit({}, { neu: true }); },
    async maKrank() { // Krankheitstage: alle eigenen Stunden fallen aus, Grund „krank“ (nie verrechnet)
      const t = todayISO();
      const r = await openModal({ title: 'Krank', body: `<p class="muted small">Alle deine Stunden an diesen Tagen werden als ausgefallen eingetragen (Grund: krank). Sie werden nicht mit Mehrarbeit verrechnet.</p>
        <div class="two-col"><label class="field"><span>von</span><input type="date" id="k-von" value="${t}"></label><label class="field"><span>bis</span><input type="date" id="k-bis" value="${t}"></label></div>`,
        actions: [{ label: 'Abbrechen', value: null }, { label: 'Eintragen', cls: 'primary', run: root => { const a = root.querySelector('#k-von').value, b = root.querySelector('#k-bis').value || a; return a && b >= a ? [a, b] : (toast('Bitte die Tage prüfen.'), false); } }] });
      if (!r) return;
      let n = 0;
      commit(d => {
        for (let x = r[0]; x <= r[1]; x = addDaysISO(x, 1)) {
          for (const e of Object.values(d.events)) if (!e.deleted && e.type === 'ausfall' && e.date === x) { d.events[e.id] = Object.assign({}, e, { grund: 'krank', ersatzlos: false, updatedAt: now() }); }
          for (const l of lessonsOn(x)) {
            if (l.away || l.ausfall) continue;
            const id = `krank-${x}-${l.cls.id}`;
            d.events[id] = { id, type: 'ausfall', kind: null, classId: l.cls.id, date: x, note: 'krank', grund: 'krank', updatedAt: now() };
            n += l.hours;
          }
        }
      });
      toast(n ? `${plural(n, 'Stunde', 'Stunden')} als ausgefallen (krank) eingetragen` : 'Gespeichert: Grund „krank“');
    },
    maMonth(d) {
      const ym = S.maMonth || todayISO().slice(0, 7), step = +d.step;
      S.maMonth = step ? toISO(new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + step, 1)).slice(0, 7) : null;
      render();
    },
    async maCopy(d) {
      const txt = maText(d.ym);
      try { await navigator.clipboard.writeText(txt); toast('Liste kopiert – z. B. in eine Mail oder Excel einfügen'); }
      catch { openModal({ title: 'Liste', body: `<textarea class="ma-text" rows="12" readonly>${esc(txt)}</textarea>`, actions: [{ label: 'Schließen' }] }); }
    },
    async maAltLoeschen() {
      const alt = maAlt();
      if (!alt.length || !await confirmDialog('Mehrarbeit des letzten Schuljahres löschen', `${plural(alt.length, 'Vertretung', 'Vertretungen')} vor dem ${fmtISO(termCfg().start, true)} werden gelöscht. Hast du alle Anträge gestellt?`, 'Löschen', true)) return;
      commit(d => { for (const m of alt) d.mehrarbeit[m.id] = { id: m.id, deleted: true, updatedAt: now() }; });
      toast('Gelöscht');
    },
    goto(d) {
      if (d.view === 'kurse' && S.view === 'kurse') S.courseId = null;
      if (d.view === 'start' && S.view === 'start') S.ckDate = null;
      S.view = d.view; S.detailStudent = null; saveUI(); render(); window.scrollTo(0, 0);
    },
    setupMode(d) { S.setupMode = d.m; render(); },
    lock() { lock(); },
    passkeyUnlock() { passkeyUnlock(); },
    passkeyEnroll() { passkeyEnroll(); },
    async passkeyRemove() {
      if (!await confirmDialog(`${Passkey.label()} deaktivieren`, 'Danach entsperrst du wieder mit dem Passwort. Den Passkey selbst kannst du zusätzlich in den Geräte-Einstellungen (Passwörter) löschen.', 'Deaktivieren')) return;
      Passkey.remove(); render(); toast('Deaktiviert');
    },
    sync() {
      if (!ghReady()) return A.goto({ view: 'mehr' });
      if (S.sync.state === 'pwchanged') return askRemotePassword();
      if (S.sync.state === 'error') {
        return openModal({ title: 'Synchronisierung', body: `<p>${esc(S.sync.msg)}</p>`, actions: [{ label: 'Schließen', value: null }, { label: 'Erneut versuchen', cls: 'primary', value: 'retry' }] })
          .then(v => { if (v === 'retry') syncNow({ force: true }); });
      }
      syncNow({ force: true });
    },
    syncNow() { syncNow({ force: true }); },
    dayPrev() { S.heuteDate = addDaysISO(S.heuteDate || todayISO(), -1); render(); },
    dayNext() { S.heuteDate = addDaysISO(S.heuteDate || todayISO(), 1); render(); },
    dayToday() { S.heuteDate = null; render(); },
    ckPrev() { S.ckDate = ckStep(S.ckDate || todayISO(), -1); if (S.ckDate === todayISO()) S.ckDate = null; render(); },
    ckNext() { S.ckDate = ckStep(S.ckDate || todayISO(), 1); if (S.ckDate === todayISO()) S.ckDate = null; render(); },
    ckToday() { S.ckDate = null; render(); },
    ckWoche(d) { S.planWeek = d.ws; S.view = 'woche'; render(); window.scrollTo(0, 0); },
    dayGo(d) { S.heuteDate = d.date; S.view = 'heute'; render(); window.scrollTo(0, 0); },
    planPrev() { S.planWeek = addDaysISO(S.planWeek, -7); render(); },
    planNext() { S.planWeek = addDaysISO(S.planWeek, 7); render(); },
    planToday() { S.planWeek = toISO(mondayOf(new Date())); render(); },
    lessonSheet(d) { lessonSheet(d.cid, d.date, +d.from); },
    newEvent(d) { editEvent(null, { cid: d.cid, type: d.type, date: d.date }); },
    newWv() { wvDialog(null); },
    wvSnooze(d) { wvSnooze(d.id, +d.n || 1); },
    wvDone(d) { wvDone(d.id); },
    wvEdit(d) { const w = S.data.wiedervorlagen[d.id]; if (w && !w.deleted) wvDialog(w); },
    wvCal(d) { wvCal(d.cal, d.tid); },
    calRem(d) { calRemDialog(d.cal, d.tid); },
    editEvent(d) { const e = S.data.events[d.eid]; if (e && !e.deleted) editEvent(e); },
    openNoten(d) { openNoten(d.cid, d.date); },
    notenTab(d) { S.notenTab = d.tab; S.detailStudent = null; S.assessId = null; render(); },
    openAssess(d) { S.assessId = d.aid; S.vIdx = 0; S.vHalf = false; S.vMode = 'karte'; render(); window.scrollTo(0, 0); },
    closeAssess() { S.assessId = null; render(); },
    async newAssess(d) { const id = await editAssessment(null, { type: d.type, art: d.art, scale: d.scale, prior: d.prior === '1', cid: S.classId }); if (id) { S.assessId = id; S.vIdx = 0; S.vMode = 'karte'; render(); } },
    async assessFromEvent(d) {
      const e = S.data.events[d.eid];
      const n = assessmentsOf(e.classId, 'schriftlich').length + 1;
      const id = await editAssessment(null, { type: e.kind === 'Vokabeltest' ? 'vokabel' : 'schriftlich', cid: e.classId, eventId: e.id, date: e.date, title: `${e.kind || 'Arbeit'} ${n}` });
      if (id) { S.assessId = id; render(); }
    },
    editAssess(d) { editAssessment(S.data.assessments[d.aid]); },
    gewReset() { updateClass(S.classId, { gew: { ...GEW_STD } }); toast(`SoMi-Gewichtung: Tests ${GEW_STD.vok} %, Präsentation ${GEW_STD.praes} %`); },
    enableVocab() { updateClass(S.classId, { vocab: true }); toast('Vokabeltests eingeschaltet'); },
    vMode(d) { S.vMode = d.m; render(); },
    vocabGo(d) { S.vMode = 'karte'; S.vIdx = Math.max(0, +d.i || 0); S.vHalf = false; render(); },
    resAbsent(d) { // Liste: „fehlte“ direkt; nochmal tippen nimmt es zurück
      const a = S.data.assessments[d.aid], r = resultOf(d.aid, d.sid); if (!a) return;
      if (r && r.value == null) commit(dd => { dd.results[a.id + '|' + d.sid] = { id: a.id + '|' + d.sid, deleted: true, updatedAt: now() }; nsTodoSync(dd, dd.assessments[a.id]); });
      else { setAbsent(a, d.sid); toast(`${S.data.students[d.sid]?.name || ''}: ${a.type === 'vokabel' ? 'fehlte' : absentWord(a)}`); }
      afterListEntry(d.sid);
    },
    cardRes(d) { cardResSave(d.l); },
    kaMode(d) { S.kaMode = d.m === 'karte' ? 'karte' : 'liste'; S.kidQ = ''; saveUI(); render(); },
    kaGo(d) { const a = S.data.assessments[S.assessId]; if (!a) return; S.vIdx = Math.max(0, Math.min(+d.i || 0, assessStudents(a).length)); render(); },
    cardResAbsent() { cardResSave(null); },
    vocabPts(d) { S.vHalf = false; vocabSave(+d.p); },
    gramPts(d) { vocabSave(+d.p); },
    vocabHalf() { S.vHalf = !S.vHalf; render(); },
    vocabAbsent() {
      const a = S.data.assessments[S.assessId]; const s = assessStudents(a)[S.vIdx || 0]; if (!s) return;
      setResult(a, s.id, { points: null, label: 'fehlte', value: null }); S.vHalf = false; afterKidEntry(true);
    },
    vocabClear() {
      const a = S.data.assessments[S.assessId]; const s = assessStudents(a)[S.vIdx || 0]; if (!s) return;
      commit(dd => { dd.results[a.id + '|' + s.id] = { id: a.id + '|' + s.id, deleted: true, updatedAt: now() }; });
    },
    pickGrade(d) { pickGrade(S.data.assessments[d.aid], S.data.students[d.sid]); },
    zTab(d) { S.zTab = d.tab; render(); },
    async zSomiQ(d) { const c = ensureClass(); await somiQDialog(c, S.data.students[d.sid], termsFor(levelOf(c)).find(x => x.key === S.sqTerm)); afterKidEntry(); },
    somiQAll() { somiQAll(); },
    exportSomiQ() { exportSomiQ(); },
    async zPriorSomi(d) { const c = ensureClass(); await priorSomiDialog(c, S.data.students[d.sid]); afterKidEntry(); },
    async zOverride(d) { const c = ensureClass(); await overrideDialog(c, S.data.students[d.sid], termsFor(levelOf(c)).find(x => x.key === S.zTerm)); afterKidEntry(); },
    printConference() { printConference(); },
    exportZeugnis() { exportZeugnis(); },
    printWarned() { printWarned(); },
    printSheet(d) { printSheet(d.sid); },
    chartRange(d) { S.chartRange = d.r; render(); },
    async deleteObs(d) {
      const o = S.data.obs[d.oid];
      commit(dd => { dd.obs[d.oid] = { id: d.oid, deleted: true, updatedAt: now() }; });
      toast('Beobachtung gelöscht', { undo: () => commit(dd => { dd.obs[d.oid] = Object.assign({}, o, { updatedAt: now() }); }) });
    },
    snooze(d) {
      const t = new Date(); const until = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1, 7, 0).getTime();
      commit(dd => { const r = dd.reminders[d.ws] || {}; dd.reminders[d.ws] = { id: d.ws, snoozeUntil: until, snoozeCount: (r.snoozeCount || 0) + 1, updatedAt: now() }; });
      toast('Ich erinnere dich morgen wieder.');
    },
    remindDone(d) { commit(dd => { dd.reminders[d.ws] = { id: d.ws, done: true, updatedAt: now() }; }); },
    openWarn() {
      const c = classesSorted().find(cc => warnInfo(cc).some(w => w.drift && !w.warned && (w.was4 || !w.was56))) || classesSorted().find(cc => warnInfo(cc).some(w => w.was4)) || classesSorted()[0];
      S.view = 'kurse'; S.courseId = c?.id || null; S.classId = S.courseId; S.courseTab = 'zeugnis'; S.zTab = 'warn'; S.assessId = null; S.detailStudent = null; render(); window.scrollTo(0, 0);
    },
    weekMode(d) { S.weekMode = d.m; render(); if (d.m === 'list') setTimeout(() => document.getElementById('ag-heute')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); },
    tFilter(d) { S.tFilter = d.f; render(); },
    jRange(d) { S.jRange = d.r; render(); },
    jCourse(d) { S.jCourse = d.cid; render(); },
    openNotenWeek(d) { openNoten(d.cid, d.ws); },
    async fehlSkip() {
      const keys = (S.fehlPick || []).map(k => k.split('|')).filter(([cid]) => S.data.classes[cid]);
      if (!keys.length) return;
      const cids = [...new Set(keys.map(k => k[0]))];
      const list = keys.map(([cid, ws]) => `<li>${esc(clsLabel(S.data.classes[cid]))} · KW ${isoWeek(parseISO(ws))}</li>`).join('');
      const v = await openModal({
        title: 'Keine mündlichen Noten eintragen',
        body: `<p>Für diese Kurswochen werden keine mündlichen Noten eingetragen. Sie verschwinden aus den fehlenden Noten und aus den Erinnerungen:</p><ul class="fehl-list">${list}</ul>
          <label class="check"><input type="checkbox" id="m-ganz"><span>Für ${cids.length === 1 ? 'diesen Kurs' : 'diese Kurse'} <strong>überhaupt keine</strong> mündlichen Noten mehr eintragen</span></label>`,
        actions: [{ label: 'Abbrechen', value: null }, { label: 'Bestätigen', cls: 'primary', run: root => ({ ganz: root.querySelector('#m-ganz').checked }) }]
      });
      if (!v) return;
      commit(d => {
        for (const cid of cids) {
          const c = d.classes[cid];
          const weeks = keys.filter(k => k[0] === cid).map(k => k[1]);
          d.classes[cid] = Object.assign({}, c, { skipWeeks: [...new Set([...(c.skipWeeks || []), ...weeks])].sort() }, v.ganz ? { noOral: true } : {}, { updatedAt: now() });
        }
      });
      S.fehlPick = [];
      render();
      toast(v.ganz ? 'Diese Kurse: keine mündlichen Noten mehr' : 'Ausgenommen – keine Erinnerung mehr für diese Wochen');
    },
    async notHeld() {
      const c = S.data.classes[S.classId];
      if (!c) return;
      const dates = weeklyMode(c) ? [...new Set(lessonsBetween(c.id, S.weekStart, addDaysISO(S.weekStart, 4)).filter(l => !l.cancelled && !l.away).map(l => l.date))] : [currentDay()].filter(x => lessonsOn(x, c.id).some(l => !l.cancelled));
      if (!dates.length) return toast('In diesem Zeitraum steht kein Unterricht an.');
      if (!await confirmDialog('Nicht stattgefunden', `${esc(clsLabel(c))}: ${dates.map(x => `${WD[wdOf(x)]} ${fmtISO(x)}`).join(', ')} als ausgefallen eintragen? Dann fehlen für diese Stunden keine Noten.`, 'Eintragen')) return;
      const ids = dates.map(x => 'nh-' + c.id + '-' + x);
      commit(dd => { dates.forEach((x, i) => { dd.events[ids[i]] = { id: ids[i], type: 'ausfall', kind: null, classId: c.id, date: x, note: 'Kurs hat nicht stattgefunden', updatedAt: now() }; }); });
      toast('Als ausgefallen eingetragen', { undo: () => commit(dd => { for (const id of ids) dd.events[id] = { id, deleted: true, updatedAt: now() }; }) });
    },
    monthStep(d) { S[d.k] = (S[d.k] || 0) + (+d.d); render(); },
    dayInfo(d) { dayInfo(d.date); },
    weekPrev() { S.weekStart = S.classId ? lessonWeek(S.classId, S.weekStart, -1) : addDaysISO(S.weekStart, -7); S.day = null; S.cardIdx = 0; render(); },
    weekNext() { S.weekStart = S.classId ? lessonWeek(S.classId, S.weekStart, 1) : addDaysISO(S.weekStart, 7); S.day = null; S.cardIdx = 0; render(); },
    weekGo(d) { S.weekStart = d.ws; S.day = null; S.cardIdx = 0; render(); },
    weekToday() { S.weekStart = toISO(mondayOf(new Date())); S.day = null; S.cardIdx = 0; render(); },
    setDay(d) { S.day = d.day; render(); },
    gradeModeWeek(d) { // nur diese Woche umstellen; gleich wie Standard → Ausnahme entfernen
      const c = S.data.classes[S.classId]; if (!c) return;
      const mw = Object.assign({}, c.modeWeeks || {});
      if ((d.m === 'woche') === weeklyDefault(c)) delete mw[S.weekStart]; else mw[S.weekStart] = d.m;
      S.day = null; updateClass(c.id, { modeWeeks: mw });
    },
    gradeModeDefault() {
      const c = S.data.classes[S.classId]; if (!c) return;
      const m = weeklyMode(c) ? 'woche' : 'stunde', mw = Object.assign({}, c.modeWeeks || {});
      delete mw[S.weekStart];
      for (const k of Object.keys(mw)) if (mw[k] === m) delete mw[k];
      updateClass(c.id, { gradeMode: m, modeWeeks: mw }); toast(`${c.name}: ${m === 'woche' ? 'Wochennote' : 'Einzelstunden'} als Standard`);
    },
    setMode(d) { S.mode = d.mode; S.cardIdx = 0; S.cardStay = null; saveUI(); render(); },
    toggleMissing() { S.onlyMissing = !S.onlyMissing; S.cardIdx = 0; render(); },
    addAbsent(d) { C_addKind(d.sid, 'fehlte'); },
    addGrade(d) {
      const hadQ = !!(S.kidQ || '').trim();
      S.kidQ = ''; // nach dem Eintragen aus der Suche wieder die ganze Liste
      quickAdd(d.sid, 'note', +d.g);
      if (hadQ) { render(); requestAnimationFrame(() => document.getElementById('st-' + d.sid)?.scrollIntoView({ block: 'center' })); }
    },
    nameSort(d) {
      // Kind behalten, das gerade dran ist
      const keepA = S.assessId && S.data.assessments[S.assessId], keepV = keepA && !keepA.deleted ? assessStudents(keepA)[S.vIdx || 0] : null;
      const keepC = cardList()[S.cardIdx];
      S.nameSort = d.k; saveUI();
      if (keepV) S.vIdx = Math.max(0, assessStudents(keepA).findIndex(s => s.id === keepV.id));
      if (keepC) S.cardIdx = Math.max(0, cardList().findIndex(s => s.id === keepC.id));
      render();
    },
    toggleAutoNext() { S.autoNext = S.autoNext === false; S.cardStay = null; saveUI(); render(); toast(S.autoNext ? 'Nach dem Eintragen geht es zum nächsten Kind' : 'Das Kind bleibt nach dem Eintragen stehen'); },
    kidPick(d) {
      const ctx = kidCtx();
      if (ctx && ctx.a) { S.vIdx = Math.max(0, ctx.students.findIndex(s => s.id === d.sid)); S.vHalf = false; S.kidQ = ''; render(); return; }
      if (S.onlyMissing && !cardList().some(s => s.id === d.sid)) S.onlyMissing = false;
      S.cardStay = d.sid;
      S.cardIdx = Math.max(0, cardList().findIndex(s => s.id === d.sid));
      S.kidQ = '';
      render();
    },
    more(d) { editEntry(null, d.sid); },
    editEntry(d) { const e = S.data.entries[d.eid]; if (e && !e.deleted) editEntry(e); },
    cardGrade(d) { cardAdd('note', +d.g); },
    rasterSel(d) { S.rSel = { sid: d.sid, date: d.date || null }; if (d.date) S.day = d.date; render(); },
    rasterKey(d) { rasterAdd(d.k); },
    rasterUndo() { const e = S.rLast; if (!e) return; undoEntry(e); S.rLast = null; S.rSel = { sid: e.studentId, date: S.rSel?.date ?? null }; render(); },
    async rasterNote() { const x = S.rSel; if (!x) return; if (x.date) S.day = x.date; await editEntry(null, x.sid); render(); },
    cardAbsent() { cardAdd('fehlte'); },
    cardNb() { cardAdd('nb'); },
    async cardNote() {
      const s = cardList()[S.cardIdx];
      if (!s) return;
      const r = await editEntry(null, s.id);
      if (r === 'saved' && !S.onlyMissing) { S.cardIdx++; render(); }
    },
    cardPrev() { S.cardStay = null; if (S.cardIdx > 0) { S.cardIdx--; render(); } },
    cardNext() { S.cardStay = null; if (S.cardIdx < cardList().length) { S.cardIdx++; render(); } },
    cardRestart() { S.cardStay = null; S.cardIdx = 0; render(); },
    ovTab(d) { S.ovTab = d.tab; render(); },
    ovAllWk() { S.ovAllWk = !S.ovAllWk; render(); },
    ovOpen(d) { if (d.k === 'somi') S.ovOpenSomi = !S.ovOpenSomi; else S.ovOpenSchr = !S.ovOpenSchr; render(); },
    ovSort(d) { S.ovSort = d.k; render(); },
    studentDetail(d) { S.detailFrom = S.notenTab === 'uebersicht' ? null : S.notenTab; S.notenTab = 'uebersicht'; S.detailStudent = d.sid; render(); window.scrollTo(0, 0); },
    closeDetail() { S.detailStudent = null; if (S.detailFrom) { S.notenTab = S.detailFrom; S.detailFrom = null; } render(); },
    addEntryFor(d) { editEntry(null, d.sid, { date: todayISO() }); },
    newClass() { newClassDialog(); },
    openCourse(d) { S.view = 'kurse'; S.courseId = d.cid || null; if (d.cid) S.classId = d.cid; S.courseTab = d.tab || (S.courseTab && S.courseTab !== 'bearbeiten' ? S.courseTab : 'ueberblick'); S.detailStudent = null; S.assessId = null; saveUI(); render(); },
    closeCourse() { S.courseId = null; render(); },
    courseTab(d) { S.courseTab = d.tab; S.detailStudent = null; S.assessId = null; render(); },
    setColor(d) { updateClass(S.courseId, { color: d.color }); },
    deleteSlot(d) {
      const c = S.data.classes[S.courseId];
      updateClass(c.id, { slots: (c.slots || []).filter(s => !(s.wd === +d.wd && s.from === +d.from && (s.validFrom || '') === (d.vf || ''))) });
    },
    deleteHoliday(d) {
      const h = S.data.holidays[d.hid];
      commit(dd => { dd.holidays[d.hid] = { id: d.hid, deleted: true, updatedAt: now() }; });
      toast(`${h.name} gelöscht`, { undo: () => commit(dd => { dd.holidays[d.hid] = Object.assign({}, h, { updatedAt: now() }); }) });
    },
    addPeriod() {
      commit(d => {
        const P = d.settings.periods.map(p => ({ ...p }));
        const last = P[P.length - 1];
        const s = last?.end ? timeToMin(last.end) : 8 * 60;
        P.push({ start: minToTime(s), end: minToTime(s + 45) });
        d.settings = Object.assign({}, d.settings, { periods: P, updatedAt: now() });
      });
    },
    removePeriod() {
      commit(d => { d.settings = Object.assign({}, d.settings, { periods: d.settings.periods.slice(0, -1), updatedAt: now() }); });
    },
    async renameStudent(d) {
      const s = S.data.students[d.sid];
      const name = await openModal({
        title: 'Namen ändern', autofocus: true,
        body: `<label class="field"><span>Name</span><input id="m-name" maxlength="80" value="${esc(s.name)}"></label>`,
        actions: [{ label: 'Abbrechen', value: null }, { label: 'Speichern', cls: 'primary', run: root => root.querySelector('#m-name').value.trim() || false }]
      });
      if (name) { (S.device.names || (S.device.names = {}))[s.id] = name; commit(dd => { dd.students[s.id] = Object.assign({}, dd.students[s.id], { updatedAt: now() }); }); }
    },
    async deleteStudent(d) {
      const s = S.data.students[d.sid];
      const n = liveEntries().filter(e => e.studentId === s.id).length;
      if (await confirmDialog('Kind entfernen', `<strong>${esc(s.name)}</strong> und ${plural(n, 'Eintrag', 'Einträge')} endgültig löschen?`, 'Löschen', true)) {
        commit(dd => tombstoneStudent(dd, s.id));
        toast(`${s.name} entfernt`);
      }
    },
    async deleteAssess(d) { const a = S.data.assessments[d.aid]; if (a && !a.deleted) await deleteAssessment(a); },
    async deleteClass(d) {
      const c = S.data.classes[d.cid];
      const sts = studentsOf(c.id);
      const n = liveEntries().filter(e => e.classId === c.id).length;
      if (!await confirmDialog(`Kurs ${esc(clsLabel(c))} löschen?`, 'Der Kurs wird mit allen Kindern, Noten, Arbeiten und To-dos gelöscht.', 'Weiter', true)) return;
      if (!await confirmDialog('Kurs löschen', `Kurs <strong>${esc(clsLabel(c))}</strong> mit ${plural(sts.length, 'Kind', 'Kindern')}, ${plural(n, 'Noteneintrag', 'Noteneinträgen')} sowie allen Arbeiten und To-dos des Kurses endgültig löschen?`, 'Endgültig löschen', true)) return;
      S.courseId = null;
      commit(dd => {
        for (const s of sts) tombstoneStudent(dd, s.id);
        const tomb = (map, pred) => { for (const [k, x] of Object.entries(map)) if (!x.deleted && pred(x, k)) map[k] = { id: k, deleted: true, updatedAt: now() }; };
        tomb(dd.events, e => e.classId === c.id || e.toClassId === c.id);
        const arbeiten = new Set(Object.entries(dd.assessments).filter(([, a]) => !a.deleted && a.classId === c.id).map(([k]) => k));
        tomb(dd.results, (r, k) => arbeiten.has(k.split('|')[0]));
        tomb(dd.assessments, a => a.classId === c.id);
        tomb(dd.todos, t => t.classId === c.id);
        tomb(dd.obs, o => o.classId === c.id);
        tomb(dd.overrides, (o, k) => k.split('|')[0] === c.id);
        tomb(dd.warnings, (o, k) => k.split('|')[0] === c.id);
        dd.classes[c.id] = { id: c.id, deleted: true, updatedAt: now() };
      });
      toast(`Kurs ${clsLabel(c)} gelöscht`);
    },
    exportOverview() { exportOverview(); },
    exportEntries() { exportEntries(); },
    makeSetupCode() { makeSetupCode(); },
    kmCode() { kmShowCode().catch(e => toast(e.message, { error: true })); },
    kmPaste() { kmPasteDialog(); },
    planZuordnen() { kmPlanAsk(S.device.planLast); },
    pushOn() { pushEnable(); },
    kmAsk(d) { kmAskDialog(d.eid); },
    kmAbgl(d) { kmAbglDialog(d.id); },
    kzWaehlen() { kzWaehlen(); },
    kmKzOk() { commit(d => { for (const s of kmKzOffen()) { const n = Object.assign({}, s, { updatedAt: now() }); delete n.kmNeu; d.students[s.id] = n; } }); },
    calHide(d) {
      const list = S.data.prefs?.calhide?.titles || CAL_HIDE_DEFAULT;
      if (!d.t) return;
      commit(dd => { dd.prefs.calhide = { id: 'calhide', titles: [...new Set([...list, d.t])], updatedAt: now() }; });
      toast(`„${d.t}“ wird nicht mehr angezeigt`, { undo: () => commit(dd => { dd.prefs.calhide = { id: 'calhide', titles: list, updatedAt: now() }; }) });
    },
    pushOff() { pushDisable(); },
    pushTest() { pushTest(); },
    async kmFetch() {
      try { await kmInbox({ force: true }); toast(kmPendingList().length ? 'Abgeholt – bitte unter Kurs → Arbeiten/Klausuren zuordnen' : 'Abgeholt'); }
      catch (e) { toast(e.message, { error: true }); }
    },
    kmAssign(d) {
      const p = (S.device.kmPending || {})[d.key], c = S.data.classes[d.cid];
      if (!p || !c) return;
      delete S.device.kmPending[d.key];
      kmReport(kmApply(p, c), p);
      persistLocal(); render();
    },
    async kmDismiss(d) {
      if (!await confirmDialog('Verwerfen', 'Diese Noten nicht übernehmen? Eine neue Auswertung im Klausurmanager schickt sie erneut.', 'Verwerfen')) return;
      delete (S.device.kmPending || {})[d.key];
      persistLocal(); render();
    },
    makeNameList() { makeNameList(); },
    importNameList() { importNameList(); },
    changePassword() { changePassword(); },
    backupDownload() { backupDownload(); },
    notenExcel() { notenExcel(); },
    kurseTab(d) { S.kurseTab = d.t; render(); if (d.t === 'sicherung') pcSichLaden(); },
    async onedriveSichern() {
      if (!ghReady()) return;
      try {
        S.device.pcNotenLast = null; await pcExport(); // aktuelle Noten für die Excel-Datei
        await GH.putText(S.device.gh, 'ausgang/sicherung-anfrage.json', JSON.stringify({ stand: new Date().toISOString() }), 'Notenheft: Sicherung im OneDrive angefordert');
        S.device.sichAnfrage = now(); persistLocal(); render();
        toast('Angefordert – der PC sichert beim nächsten stündlichen Lauf in OneDrive.', { ms: 6000 });
      } catch (e) { toast('Anfordern hat nicht geklappt: ' + e.message, { error: true, ms: 7000 }); }
    },
    async removeGh() {
      if (!await confirmDialog('Verbindung trennen', 'Dieses Gerät synchronisiert dann nicht mehr. Die Daten in GitHub bleiben erhalten. Tipp: Das Token auf github.com widerrufen, wenn du es nicht mehr brauchst.', 'Trennen')) return;
      S.device.gh = null; S.sync.state = 'idle'; S.sync.repoOk = false;
      await persistLocal(); render();
    },
    async resetDevice() {
      const extra = ghReady() ? ' Die verschlüsselten Daten in GitHub bleiben erhalten.' : ' <strong>Achtung: Es gibt keine GitHub-Kopie – die Daten sind danach weg.</strong>';
      if (!await confirmDialog('Daten von diesem Gerät entfernen', 'Alle Notenheft-Daten werden von diesem Gerät gelöscht.' + extra, 'Entfernen', true)) return;
      if (ghReady()) { try { await syncNow({ force: true }); } catch { /* egal */ } }
      try { localStorage.removeItem(LS_VAULT); localStorage.removeItem(LS_UI); } catch { /* egal */ }
      Passkey.remove();
      S.data = null; S.device = null; Vault.clear(); S.setupMode = 'connect';
      render();
    },
    async forgot() {
      const r = await openModal({
        title: 'Passwort vergessen',
        body: `<p>Das Passwort lässt sich nicht wiederherstellen – genau das schützt die Daten. Es gibt keinen Generalschlüssel.</p>
          <p>Falls du das Passwort im iCloud- oder Browser-Schlüsselbund gespeichert hast, schau dort nach. Andernfalls kannst du dieses Gerät zurücksetzen und neu beginnen.</p>`,
        actions: [{ label: 'Schließen', value: null }, { label: 'Gerät zurücksetzen', cls: 'danger-fill', value: 'reset' }]
      });
      if (r !== 'reset') return;
      if (!await confirmDialog('Wirklich zurücksetzen?', 'Alle Notenheft-Daten auf diesem Gerät werden gelöscht.', 'Zurücksetzen', true)) return;
      try { localStorage.removeItem(LS_VAULT); } catch { /* egal */ }
      Passkey.remove();
      render();
    }
  };

  /* =====================================================================
     Ereignisse
     ===================================================================== */
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled || !$('#app').contains(el)) return;
    const fn = A[el.dataset.action];
    if (fn) { e.preventDefault(); fn(el.dataset, el, e); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('tr[data-action]')) { e.target.click(); return; }
    if (!S.data || $('#modal-root').children.length) return;
    if (e.target.matches('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (S.view === 'kurse' && S.courseTab === 'muendlich' && S.mode === 'raster') {
      if (/^[1-6]$/.test(e.key)) { e.preventDefault(); rasterAdd(e.key); }
      else if (e.key === 'f' || e.key === 'F') rasterAdd('F');
      else if (e.key === 'n' || e.key === 'N') rasterAdd('N');
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && S.rSel) {
        e.preventDefault();
        const list = entryStudents(S.classId), i = list.findIndex(x => x.id === S.rSel.sid), nx = list[i + (e.key === 'ArrowDown' ? 1 : -1)];
        if (nx) { S.rSel = { sid: nx.id, date: S.rSel.date }; render(); }
      }
    } else if (S.view === 'kurse' && S.assessId && S.kaMode === 'karte' && ['schriftlich', 'praesentation'].includes(S.data.assessments[S.assessId]?.type)) {
      const n = assessStudents(S.data.assessments[S.assessId]).length;
      if (e.key === 'ArrowRight' && (S.vIdx || 0) < n) { S.vIdx = (S.vIdx || 0) + 1; render(); }
      else if (e.key === 'ArrowLeft' && (S.vIdx || 0) > 0) { S.vIdx = (S.vIdx || 0) - 1; render(); }
      else if (e.key === 'f' || e.key === 'F') cardResSave(null);
    } else if (S.view === 'kurse' && S.courseTab === 'muendlich' && S.mode === 'karte') {
      if (/^[1-6]$/.test(e.key)) { e.preventDefault(); cardAdd('note', +e.key); }
      else if (e.key === 'f' || e.key === 'F') cardAdd('fehlte');
      else if (e.key === 'n' || e.key === 'N') cardAdd('nb');
      else if (e.key === 'ArrowRight') A.cardNext();
      else if (e.key === 'ArrowLeft') A.cardPrev();
    } else if (S.view === 'start') {
      if (e.key === 'ArrowRight') A.ckNext(); else if (e.key === 'ArrowLeft') A.ckPrev();
    } else if (S.view === 'heute') {
      if (e.key === 'ArrowRight') A.dayNext(); else if (e.key === 'ArrowLeft') A.dayPrev();
    } else if (S.view === 'woche') {
      if (e.key === 'ArrowRight') A.planNext(); else if (e.key === 'ArrowLeft') A.planPrev();
    }
  });
  // Wischen vom linken Bildschirmrand nach rechts = zurück (wie in iOS-Apps).
  // Im Safari-Browser übernimmt das iOS selbst (über den Verlauf) – dort nur als App vom Home-Bildschirm aktiv.
  const SWIPE_BACK = () => !isIOS() || isStandalone();
  let swipe = null;
  document.addEventListener('touchstart', e => {
    if (!S.data || !Nav.stack.length || !SWIPE_BACK() || $('#modal-root').children.length || e.touches.length !== 1) return;
    const t = e.touches[0];
    if (t.clientX > 28) return;
    swipe = { x: t.clientX, y: t.clientY, dx: 0, t: Date.now(), on: false, main: $('main.main') };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!swipe) return;
    const t = e.touches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    if (!swipe.on) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }
      if (dx < 10) return;
      swipe.on = true;
      document.body.classList.add('swiping');
    }
    swipe.dx = Math.max(0, dx);
    if (swipe.main) swipe.main.style.transform = `translateX(${swipe.dx}px)`;
  }, { passive: true });
  const endSwipe = () => {
    if (!swipe) return;
    const sw = swipe; swipe = null;
    if (!sw.on) return;
    const fast = sw.dx > 40 && sw.dx / Math.max(1, Date.now() - sw.t) > 0.5;
    const go = sw.dx > Math.min(120, innerWidth * 0.3) || fast;
    const m = sw.main;
    if (m) { m.style.transition = 'transform .18s ease-out'; m.style.transform = go ? `translateX(${innerWidth}px)` : 'translateX(0)'; }
    setTimeout(() => {
      document.body.classList.remove('swiping');
      if (go) goBack();
      if (m && m.isConnected) { m.style.transition = ''; m.style.transform = ''; }
    }, 180);
  };
  document.addEventListener('touchend', endSwipe, { passive: true });
  document.addEventListener('touchcancel', endSwipe, { passive: true });

  document.addEventListener('change', e => {
    const el = e.target.closest('[data-change]');
    if (!el || !$('#app').contains(el)) return;
    C[el.dataset.change]?.(el.value, el, e);
  });
  // Suche am iPhone: Suchfeld direkt unter den festen Kopf holen, damit die Treffer über der Tastatur stehen
  function pinSearch() {
    const i = document.getElementById('ksq'); if (!i || document.activeElement !== i) return;
    const box = i.closest('.ksearch') || i, cs = getComputedStyle(document.documentElement);
    const top = (parseFloat(cs.getPropertyValue('--toph')) || 0) + (parseFloat(cs.getPropertyValue('--headh')) || 0);
    const y = box.getBoundingClientRect().top + window.scrollY - top - 6;
    window.scrollTo({ top: Math.max(0, y), behavior: 'auto' });
  }
  document.addEventListener('focusin', e => {
    if (e.target.id !== 'ksq') return;
    document.body.classList.add('ksearching'); stickyVars();
    setTimeout(pinSearch, 60); setTimeout(pinSearch, 350);
  });
  document.addEventListener('focusout', e => {
    if (e.target.id !== 'ksq') return;
    setTimeout(() => { if (document.activeElement?.id !== 'ksq') { document.body.classList.remove('ksearching'); stickyVars(); } }, 150);
  });
  window.visualViewport?.addEventListener('resize', () => setTimeout(pinSearch, 30));
  document.addEventListener('input', e => {
    if (e.target.id !== 'ksq' || !$('#app').contains(e.target)) return;
    setTimeout(pinSearch, 0);
    S.kidQ = e.target.value;
    const ctx = kidCtx(); if (!ctx) return;
    const q = S.kidQ.trim();
    if (ctx.card) { $('#ksq-res').innerHTML = kidHits(ctx.students); return; }
    applyKidFilter();
    // „nur ohne Eintrag“ (mündlich) blendet Kinder ganz aus – dann neu aufbauen, damit die Suche alle findet
    const fehlt = q && ctx.students.some(s => kidMatch(s, q) && !document.querySelector(`#app [data-kid="${s.id}"]`));
    if (fehlt || (!q && S.courseTab === 'muendlich' && S.onlyMissing)) { render(); const i = $('#ksq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
  });
  document.addEventListener('keydown', e => {
    if (e.target.id !== 'ksq') return;
    if (e.key === 'Escape') { S.kidQ = ''; render(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const first = $('#ksq-res .ksq-hit');
    if (first) { first.click(); return; }
    const row = [...document.querySelectorAll('#app [data-kid]')].find(r => !r.hidden);
    if (!row) return;
    const open = row.matches('[data-action]') ? row : row.querySelector('.res-chip.big');
    e.target.blur();
    if (open) open.click(); // Notendialog des Kindes öffnen
    else { row.scrollIntoView({ block: 'center' }); row.classList.add('flash'); }
  });
  document.addEventListener('submit', e => {
    const f = e.target.closest('form[data-submit]');
    if (!f) return;
    e.preventDefault();
    F[f.dataset.submit]?.(f, e);
  });

  const lockMs = () => (S.device?.lockMinutes || 10) * 60000;
  ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(ev => document.addEventListener(ev, () => { S.lastActivity = now(); }, { passive: true }));
  let lastMinute = new Date().getMinutes();
  setInterval(() => {
    if (!S.data) return;
    if (now() - S.lastActivity > lockMs()) { lock(); return; }
    if (!document.hidden && ghReady() && !S.sync.running && !S.sync.timer
      && ['ok', 'idle', 'offline'].includes(S.sync.state) && now() - S.sync.last > 90000) syncNow();
    const m = new Date().getMinutes();
    if (m !== lastMinute) { lastMinute = m; if (['heute', 'woche'].includes(S.view) && !$('#modal-root').children.length) softRender(); }
  }, 15000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') kzAutoLesen(false);
    if (!S.data) return;
    if (document.hidden) {
      S.hiddenAt = now();
      if (S.sync.timer) syncNow();
    } else {
      if (S.hiddenAt && now() - S.hiddenAt > lockMs()) { lock(); return; }
      S.lastActivity = now();
      if (ghReady() && now() - S.sync.last > 20000) syncNow();
      softRender();
    }
  });
  window.addEventListener('online', () => { if (S.data) syncNow(); });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) toast('Neue Version verfügbar – App einmal schließen und neu öffnen.', { ms: 6000 });
        });
      });
    }).catch(() => { /* egal */ });
  }

  if (!window.crypto?.subtle) {
    $('#app').innerHTML = '<div class="auth"><div class="auth-card"><h1>Notenheft</h1><p>Dieser Browser unterstützt die nötige Verschlüsselung nicht. Bitte die App über <strong>https://</strong> öffnen.</p></div></div>';
    return;
  }
  loadUI();
  render();

  if (location.hash === '#test') window.__nh = { S, Vault, mergeData, canon, syncNow, lock, lessonsOn, courseStats, examInfo, buildImport, readXlsx, Passkey, calc, termsFor, termCfg, vocabLabel, gridLabel, gridValue, toPoints, warnInfo, render, liveEntries, dedupeEntries,
    kurzeNamen, emptyData, defaultDevice, commit, addStudentsTo, hydrateNames, kmEnsureKey, kmDecrypt, kmCheck, kmProcess, kmApply, kmStandCheck, kmStandMerge, kmAbgl, kmAbglAlle, kmAbglDialog, kmNsVerknuepfen, kmQuittung, setResult, resultOf, kmFindClass, kmInbox, kmPendingList, kmRetryPending, kmShowCode, importKuerzel, namesFromKuerzel, C, A, examsRequired, examsLeft, missingOverview, heuteCounts, todoReminders, kmMissingResults, pcExport, kmEncryptFor, kmImportText, planExport, weeklyGradeTodo, nsTodoSync, weekHasLessons, lessonWeek, rangeFor, rangeOptions, nameKey, studentsOf, kmKzCheck, kmKzApply, kmKzOffen, kmKinder, kmOrderCheck, kmOrderApply, kmCalCheck, kmCalApply, calItemsOn, calDone, terminReminders, calReminders, calRemDialog, wvReminders, wvDue, wvSnooze, wvDialog, remAt, periodsInTime, editEvent, overviewTable, untisDay, untisFremd, pushStatus, pushStatusWrite, GH, printSheet, notenExportSheets, xlsxBlob, zeugnisSicherungTodo, ausOffen, isNebenaufsicht, untisAuswerten, maAntragDaten, maAntragTodo, maSollTag, examTodos, regelAusfall, calcRaw, schoolWeeks, takeoverOf, priorShare, priorSomiOf, priorKey, editAssessment, priorSomiDialog };
})();
