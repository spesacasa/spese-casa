'use strict';

// ───────────────────────── Costanti ─────────────────────────
const GOOGLE_CLIENT_ID = '1043354281348-bb0d087bnj9ef8o822aij0isv2v1foir.apps.googleusercontent.com';
const MESI = ['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno','Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];
const COLORI = ['#4f8ef7','#4caf7d','#f74f6e','#f7c94f','#a855f7','#f97316','#06b6d4','#ec4899','#84cc16','#14b8a6'];
const ICONE = {'Alimentari':'🛒','Ristoranti/Bar':'🍕','Trasporti':'🚌','Carburante':'⛽','Abbigliamento':'👕','Salute/Farmacia':'💊','Svago/Hobby':'🎮','Casa/Manutenzione':'🔧','Vacanze':'✈️','Regali':'🎁','Istruzione':'📚','Sport':'⚽','Tecnologia':'💻','Mutuo':'🏠','Utenze (luce/gas/acqua)':'💡','Internet/Telefono':'📶','Assicurazioni':'🛡️','Abbonamenti':'📺','Palestra':'🏋️'};
const RUOLI = { admin: '👑 Admin', membro: '👤 Membro', readonly: '👁️ Sola lettura' };
const IMPOSTAZIONI_BASE = {
  CategorieFisse: ['Mutuo','Utenze (luce/gas/acqua)','Internet/Telefono','Assicurazioni','Abbonamenti','Rette scolastiche','Palestra','Altro fisso'],
  CategorieVariabili: ['Alimentari','Ristoranti/Bar','Trasporti','Carburante','Abbigliamento','Salute/Farmacia','Svago/Hobby','Casa/Manutenzione','Vacanze','Regali','Istruzione','Sport','Tecnologia','Altro variabile'],
  Metodi: ['Carta di debito','Carta di credito','Contanti','Bonifico','PayPal','Satispay'],
  TipiEntrata: ['Stipendio','Freelance/Consulenza','Bonus','Affitto percepito','Altro'],
  Membri: ['Comune'],
};

// ───────────────────────── Archivio locale ─────────────────────────
const ls = {
  get(k, d = null) {
    try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; }
  },
  set(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch { toast('Memoria del telefono piena: dato non salvato', 'error'); return false; }
  },
  del(k) { localStorage.removeItem(k); },
};

// "dati" = copia del foglio; "outbox" = registrazioni non ancora confermate
const getAuth = () => ls.get('v4_auth');
const getDati = () => ls.get('v4_dati', { spese: [], entrate: [] });
const getOutbox = () => ls.get('v4_outbox', []);
const getImpostazioni = () => ls.get('v4_impostazioni', IMPOSTAZIONI_BASE);
const getBudget = () => ls.get('budget', 1500);

function record(tipo) {
  const dal = tipo === 'SPESA' ? getDati().spese : getDati().entrate;
  const ids = new Set(dal.map(x => x.id));
  const inAttesa = getOutbox().filter(o => o.tipo === tipo && !o.errore && !ids.has(o.id)).map(o => o.dati);
  return dal.concat(inAttesa);
}
const getSpese = () => record('SPESA');
const getEntrate = () => record('ENTRATA');

// ───────────────────────── Utilità ─────────────────────────
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const somma = a => Math.round(a.reduce((t, x) => t + Number(x.importo || 0), 0) * 100) / 100;
const fmt = n => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(n || 0);
const fmtData = s => String(s || '').split('-').reverse().slice(0, 2).join('/');
const due = n => String(n).padStart(2, '0');
// Date locali: toISOString() usa UTC e di notte darebbe il giorno prima
const oggi = (d = new Date()) => `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
const chiaveMese = (anno, mese) => `${anno}-${due(mese + 1)}`;
const nuovoId = () => crypto.randomUUID ? crypto.randomUUID()
  : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

/** Accetta "12,50", "12.50" e "1.234,50". */
function leggiImporto(testo) {
  let s = String(testo).replace(/[€\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
}

let toastTimer;
function toast(msg, tipo = '') {
  const t = $('toast');
  t.textContent = msg;
  t.className = `show ${tipo}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

const vuoto = testo => `<div class="empty">${testo}</div>`;
const rigaSpesa = (s, modificabile) => `<div class="item"${modificabile ? ` data-id="${esc(s.id)}" role="button" tabindex="0"` : ''}><div class="icon">${ICONE[s.categoria] || '🏷️'}</div>
  <div class="info"><div class="title">${esc(s.descrizione || s.categoria)}</div>
  <div class="meta">${fmtData(s.data)} · ${esc(s.chi)} · ${esc(s.categoria)}${s.metodo ? ' · ' + esc(s.metodo) : ''}</div></div>
  <div class="amount">${fmt(s.importo)}</div></div>`;

// ───────────────────────── Stato ─────────────────────────
const ora = new Date();
const S = { anno: ora.getFullYear(), mese: ora.getMonth(), tipo: 'Variabile', membro: '', tab: 'aggiungi', sessioneScaduta: false };
let giorno = oggi();
let erroreSync = '';

// ───────────────────────── Comunicazione ─────────────────────────
async function api(azione, extra = {}) {
  const url = ls.get('scriptUrl', '');
  if (!url) throw Object.assign(new Error('Configura prima l\'URL dello script'), { codice: 'CONFIG' });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    // text/plain evita il preflight CORS, che Apps Script non gestisce
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ azione, sessione: getAuth()?.sessione, ...extra }), signal: ctrl.signal,
    });
    const j = await res.json();
    if (!j.ok) throw Object.assign(new Error(j.errore || 'Errore del server'), { codice: j.codice });
    return j;
  } finally {
    clearTimeout(timer);
  }
}

let syncInCorso = null;
/** Invia le registrazioni in attesa e scarica il foglio. Una sola alla volta. */
function sincronizza() {
  syncInCorso ??= eseguiSync().finally(() => { syncInCorso = null; aggiornaStatoSync(); });
  return syncInCorso;
}

async function eseguiSync() {
  const auth = getAuth();
  if (!auth || S.sessioneScaduta || !navigator.onLine) return false;
  aggiornaStatoSync('Sincronizzazione…');
  erroreSync = '';
  try {
    const invio = getOutbox().filter(o => !o.errore).slice(0, 50);
    const j = await api('SYNC', { operazioni: invio });
    if (getAuth()?.sessione !== auth.sessione) return false; // nel frattempo è cambiato utente

    const esiti = new Map(j.risultati.map(r => [r.id, r]));
    ls.set('v4_dati', { spese: j.spese, entrate: j.entrate });
    // Si toglie dalla coda solo ciò che il server ha confermato
    const outbox = getOutbox().filter(o => !esiti.get(o.id)?.ok).map(o => {
      const r = esiti.get(o.id);
      return r?.definitivo ? { ...o, errore: r.errore } : o;
    });
    ls.set('v4_outbox', outbox);
    ls.set('v4_impostazioni', j.impostazioni);
    ls.set('v4_auth', { ...auth, ...j.utente });
    ls.set('ultimo_sync', Date.now());
    applicaUtente();
    render();
    controllaNotifica();

    const falliti = j.risultati.filter(r => !r.ok);
    if (falliti.length) erroreSync = falliti[0].errore;
    if (falliti.length) toast(`${falliti.length} registrazioni rifiutate: ${falliti[0].errore}`, 'error');
    else if (outbox.some(o => !o.errore)) return eseguiSync();
    return !falliti.length;
  } catch (e) {
    erroreSync = e.name === 'AbortError' ? 'il server non risponde' : e.message;
    gestisciErrore(e);
    return false;
  }
}

function gestisciErrore(e) {
  if (e.codice === 'SESSIONE') {
    S.sessioneScaduta = true;
    $('sessione-banner').classList.remove('hidden');
  } else if (e.codice === 'NEGATO') {
    cancellaDatiUtente();
    mostra('denied-screen');
    $('denied-msg').textContent = e.message;
  } else {
    console.warn('[Sync]', e);
  }
}

// ───────────────────────── Accesso ─────────────────────────
function mostra(id) {
  ['login-screen', 'denied-screen', 'app'].forEach(x => $(x).classList.toggle('hidden', x !== id));
}

function cancellaDatiUtente() {
  ['v4_auth', 'v4_dati', 'v4_outbox', 'v4_impostazioni', 'ultimo_sync', 'notifica_budget', 'emailReport'].forEach(ls.del);
}

let googlePronto = false;
function initGoogle(tentativi = 0) {
  if (!window.google?.accounts) {
    if (tentativi > 20) { $('login-error').textContent = 'Accesso Google non raggiungibile: controlla la connessione e ricarica.'; return; }
    setTimeout(() => initGoogle(tentativi + 1), 500);
    return;
  }
  if (!googlePronto) {
    google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: onGoogleLogin });
    googlePronto = true;
  }
  google.accounts.id.renderButton($('google-btn'), { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', width: 280 });
}

function mostraLogin() {
  mostra('login-screen');
  $('login-url').value = ls.get('scriptUrl', '');
  initGoogle();
}

async function onGoogleLogin({ credential }) {
  $('login-loader').classList.remove('hidden');
  $('login-error').textContent = '';
  try {
    const j = await api('LOGIN', { credential });
    const precedente = ls.get('v4_proprietario');
    if (precedente && precedente !== j.utente.email) cancellaDatiUtente();
    ls.set('v4_proprietario', j.utente.email);
    let foto = '';
    try { foto = JSON.parse(atob(credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).picture || ''; } catch { /* solo estetica */ }
    ls.set('v4_auth', { sessione: j.sessione, foto, ...j.utente });
    avviaApp();
  } catch (e) {
    if (e.codice === 'NEGATO') { mostra('denied-screen'); $('denied-msg').textContent = e.message; }
    else $('login-error').textContent = '❌ ' + e.message;
  } finally {
    $('login-loader').classList.add('hidden');
  }
}

function logout() {
  const n = getOutbox().length;
  if (n && !confirm(`Ci sono ${n} registrazioni non salvate sul foglio: uscendo andranno perse. Uscire lo stesso?`)) return;
  window.google?.accounts.id.disableAutoSelect();
  cancellaDatiUtente();
  mostraLogin();
}

function avviaApp() {
  S.sessioneScaduta = false;
  S.membro = getAuth().nome;
  $('sessione-banner').classList.add('hidden');
  mostra('app');
  const adesso = new Date();
  $('topbar-date').textContent = adesso.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'long' });
  $('data-spesa').value = oggi();
  $('entrata-mese').value = oggi().slice(0, 7);
  $('cfg-url').value = ls.get('scriptUrl', '');
  $('cfg-budget').value = getBudget();
  $('cfg-email').value = ls.get('emailReport', '');
  applicaUtente();
  showTab('aggiungi');
  sincronizza();
}

function applicaUtente() {
  const a = getAuth();
  if (!a) return;
  const iniziali = (a.nome || '?').slice(0, 2).toUpperCase();
  for (const id of ['avatar', 'profilo-avatar']) {
    const el = $(id);
    el.textContent = iniziali;
    if (a.foto && navigator.onLine) {
      const img = new Image();
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.onload = () => el.replaceChildren(img);
      img.src = a.foto;
    }
  }
  for (const id of ['ruolo-badge', 'profilo-ruolo']) {
    $(id).textContent = RUOLI[a.ruolo] || '';
    $(id).className = `badge ruolo-${a.ruolo}`;
  }
  $('profilo-nome').textContent = a.nome;
  $('profilo-email').textContent = a.email;
  document.querySelectorAll('[data-scrivi]').forEach(b => { b.disabled = !a.permessi.scrivi; });
  $('readonly-banner').classList.toggle('hidden', a.permessi.scrivi);
  $('card-esporta').classList.toggle('hidden', !a.permessi.esporta);
  renderImpostazioni();
}

// ───────────────────────── Render ─────────────────────────
function opzioni(select, lista, vuota) {
  const corrente = select.value;
  select.innerHTML = (vuota ? `<option value="">${vuota}</option>` : '') + lista.map(x => `<option>${esc(x)}</option>`).join('');
  if (lista.includes(corrente)) select.value = corrente;
}

function renderImpostazioni() {
  const imp = getImpostazioni();
  const membri = [...new Set([...imp.Membri, 'Comune'])];
  if (!membri.includes(S.membro)) S.membro = membri.includes(getAuth()?.nome) ? getAuth().nome : membri[0];
  $('chips-membri').innerHTML = membri.map(m =>
    `<button type="button" class="chip${m === S.membro ? ' active' : ''}" data-membro="${esc(m)}">${esc(m)}</button>`).join('');
  opzioni($('filtro-membro'), membri, 'Tutti i membri');
  opzioni($('categoria'), S.tipo === 'Fissa' ? imp.CategorieFisse : imp.CategorieVariabili);
  opzioni($('metodo'), imp.Metodi);
  opzioni($('entrata-tipo'), imp.TipiEntrata);
}

const RENDER = {
  aggiungi: renderBudgetAlert,
  riepilogo: renderRiepilogo,
  grafici: renderGrafici,
  spese: renderLista,
  storico: renderStorico,
  profilo: () => { aggiornaStatoSync(); aggiornaStatoNotifiche(); },
};

function render() {
  $('mese-label').textContent = `${MESI[S.mese]} ${S.anno}`;
  $('cfg-count').textContent = `${getSpese().length + getEntrate().length} record`;
  RENDER[S.tab]();
  aggiornaStatoSync();
}

function showTab(nome) {
  S.tab = nome;
  Object.keys(RENDER).forEach(t => $('tab-' + t).classList.toggle('hidden', t !== nome));
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === nome));
  $('mese-nav').classList.toggle('hidden', !['riepilogo', 'grafici', 'spese'].includes(nome));
  render();
  window.scrollTo(0, 0);
}

const spesePer = chiave => getSpese().filter(s => s.data.startsWith(chiave));
const entratePer = chiave => getEntrate().filter(e => e.mese === chiave);

function statoBudget(chiave) {
  const budget = getBudget();
  const speso = somma(spesePer(chiave).filter(s => s.tipo === 'Variabile'));
  return { budget, speso, perc: Math.floor(speso / budget * 100) };
}

function renderBudgetAlert() {
  const { budget, speso, perc } = statoBudget(oggi().slice(0, 7));
  $('budget-alert').classList.toggle('hidden', perc < 80);
  $('budget-alert').textContent = `⚠️ ${speso > budget ? 'Budget superato!' : 'Budget quasi esaurito!'} Variabili: ${fmt(speso)} / ${fmt(budget)}`;
}

function renderRiepilogo() {
  const chiave = chiaveMese(S.anno, S.mese);
  const spese = spesePer(chiave);
  const fisse = somma(spese.filter(s => s.tipo === 'Fissa'));
  const variabili = somma(spese.filter(s => s.tipo === 'Variabile'));
  const totSpese = somma(spese), totEntrate = somma(entratePer(chiave));
  const risparmio = totEntrate - totSpese;

  const { budget, speso, perc } = statoBudget(chiave);
  $('budget-speso').textContent = `${fmt(speso)} spesi (${perc}%)`;
  $('budget-limite').textContent = `limite ${fmt(budget)}`;
  $('budget-fill').style.width = Math.min(100, perc) + '%';
  $('budget-fill').className = speso > budget ? 'red-bg' : perc >= 80 ? 'yellow-bg' : 'green-bg';
  $('budget-resto').textContent = speso > budget ? `${fmt(speso - budget)} oltre il limite` : `${fmt(budget - speso)} rimanenti`;

  $('r-entrate').textContent = fmt(totEntrate);
  $('r-spese').textContent = fmt(totSpese);
  $('r-risparmio').textContent = fmt(risparmio);
  $('r-risparmio').className = risparmio >= 0 ? 'green' : 'red';
  $('r-tasso').textContent = totEntrate ? Math.round(risparmio / totEntrate * 100) + '%' : '–';
  $('r-fisse').textContent = fmt(fisse);
  $('r-var').textContent = fmt(variabili);
  $('r-fisse-bar').style.width = (totSpese ? fisse / totSpese * 100 : 0) + '%';
  $('r-var-bar').style.width = (totSpese ? variabili / totSpese * 100 : 0) + '%';

  $('r-categorie').innerHTML = raggruppa(spese, 'categoria').slice(0, 5).map(([k, v]) =>
    `<div class="item"><div class="icon">${ICONE[k] || '🏷️'}</div><div class="info"><div class="title">${esc(k)}</div></div><div class="amount">${fmt(v)}</div></div>`
  ).join('') || vuoto('Nessuna spesa');

  const aperti = new Set([...document.querySelectorAll('#r-membri details[open]')].map(d => d.dataset.membro));
  $('r-membri').innerHTML = raggruppa(spese, 'chi').map(([k, v]) => {
    const sue = spese.filter(s => s.chi === k).sort((a, b) => b.importo - a.importo);
    return `<details data-membro="${esc(k)}"${aperti.has(k) ? ' open' : ''}><summary><div class="item">
      <div class="icon">${esc(k.slice(0, 2).toUpperCase())}</div>
      <div class="info"><div class="title">${esc(k)}</div><div class="meta">${sue.length} spese · tocca per i dettagli</div></div>
      <div class="amount">${fmt(v)}</div></div></summary><div class="detail">${sue.map(s => rigaSpesa(s)).join('')}</div></details>`;
  }).join('') || vuoto('Nessun dato');

  const ultimo = ls.get('ultimo_sync');
  $('freschezza').textContent = ultimo
    ? `Aggiornato ${new Date(ultimo).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
    : 'Dati mai sincronizzati';
}

function raggruppa(lista, campo) {
  const tot = new Map();
  lista.forEach(x => tot.set(x[campo], (tot.get(x[campo]) || 0) + Number(x.importo)));
  return [...tot].sort((a, b) => b[1] - a[1]);
}

function renderLista() {
  const q = $('cerca').value.trim().toLowerCase();
  const tipo = $('filtro-tipo').value;
  const membro = $('filtro-membro').value;
  const filtrata = q || tipo || membro;
  const lista = (filtrata ? getSpese() : spesePer(chiaveMese(S.anno, S.mese)))
    .filter(s => !q || `${s.descrizione} ${s.categoria} ${s.chi}`.toLowerCase().includes(q))
    .filter(s => (!tipo || s.tipo === tipo) && (!membro || s.chi === membro))
    .sort((a, b) => b.data.localeCompare(a.data));
  $('mese-nav').classList.toggle('hidden', Boolean(filtrata));
  $('lista-titolo').textContent = filtrata ? `${lista.length} risultati, totale ${fmt(somma(lista))}` : 'Spese del mese';
  const admin = getAuth()?.ruolo === 'admin';
  $('hint-modifica').classList.toggle('hidden', !admin || !lista.length);
  $('lista-spese').innerHTML = lista.slice(0, 300).map(s => rigaSpesa(s, admin)).join('') || vuoto('Nessuna spesa trovata');
}

// ───────────────────────── Grafici ─────────────────────────
/** Canvas alla risoluzione reale dello schermo: niente sfocature o torte ovali. */
function tela(id) {
  const c = $(id), dpr = window.devicePixelRatio || 1;
  const W = c.clientWidth, H = c.clientHeight;
  c.width = W * dpr; c.height = H * dpr;
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'center';
  return { c, ctx, W, H };
}

function ultimi6Mesi() {
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(S.anno, S.mese - 5 + i, 1);
    return { chiave: chiaveMese(d.getFullYear(), d.getMonth()), label: MESI[d.getMonth()].slice(0, 3) };
  });
}

function barre(id, gruppi) {
  const { ctx, W, H } = tela(id);
  const max = Math.max(1, ...gruppi.flatMap(g => [g.entrate, g.spese]));
  const passo = W / (gruppi.length || 1), larg = Math.min(32, passo / 3), base = H - 18;
  gruppi.forEach((g, i) => {
    const x = i * passo + passo / 2;
    [[g.entrate, '#4caf7d', x - larg - 1], [g.spese, '#f74f6e', x + 1]].forEach(([v, colore, px]) => {
      const h = v / max * (base - 8);
      ctx.fillStyle = colore;
      ctx.fillRect(px, base - h, larg, h);
    });
    ctx.fillStyle = '#8c99d6';
    ctx.fillText(g.label, x, H - 4);
  });
}

function renderGrafici() {
  const voci = raggruppa(spesePer(chiaveMese(S.anno, S.mese)), 'categoria');
  const totale = voci.reduce((t, [, v]) => t + v, 0);
  $('chart-torta').classList.toggle('hidden', !voci.length);
  if (voci.length) {
    const { ctx, W, H } = tela('chart-torta');
    let a = -Math.PI / 2;
    voci.forEach(([, v], i) => {
      const fetta = v / totale * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(W / 2, H / 2); ctx.arc(W / 2, H / 2, H / 2 - 6, a, a + fetta); ctx.closePath();
      ctx.fillStyle = COLORI[i % COLORI.length]; ctx.fill();
      a += fetta;
    });
  }
  $('legenda').innerHTML = voci.map(([k, v], i) =>
    `<div><i style="background:${COLORI[i % COLORI.length]}"></i><span>${esc(k)}</span><b>${Math.round(v / totale * 100)}%</b></div>`
  ).join('') || '<span>Nessun dato</span>';

  const mesi = ultimi6Mesi().map(m => ({ ...m, entrate: somma(entratePer(m.chiave)), spese: somma(spesePer(m.chiave)) }));
  barre('chart-barre', mesi);

  const { ctx, W, H } = tela('chart-linea');
  const valori = mesi.map(m => m.entrate - m.spese);
  const max = Math.max(1, ...valori.map(Math.abs));
  const zero = (H - 18) / 2;
  const punti = valori.map((v, i) => ({ x: 16 + i * (W - 32) / 5, y: zero - v / max * (zero - 8), v }));
  ctx.strokeStyle = '#283593'; ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(0, zero); ctx.lineTo(W, zero); ctx.stroke(); ctx.setLineDash([]);
  ctx.strokeStyle = '#4f8ef7'; ctx.lineWidth = 2.5;
  ctx.beginPath(); punti.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke();
  punti.forEach((p, i) => {
    ctx.fillStyle = p.v >= 0 ? '#4caf7d' : '#f74f6e';
    ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8c99d6'; ctx.fillText(mesi[i].label, p.x, H - 4);
  });
}

function renderStorico() {
  const spese = getSpese(), entrate = getEntrate();
  const anni = [...new Set([...spese.map(s => s.data.slice(0, 4)), ...entrate.map(e => e.mese.slice(0, 4)), oggi().slice(0, 4)])].sort();
  const righe = anni.map(a => ({
    label: a,
    spese: somma(spese.filter(s => s.data.startsWith(a))),
    entrate: somma(entrate.filter(e => e.mese.startsWith(a))),
  }));
  $('storico-list').innerHTML = [...righe].reverse().map(r => {
    const risp = r.entrate - r.spese;
    return `<div class="item"><b>${esc(r.label)}</b><div class="info" style="text-align:right">
      <div class="meta">Entrate: ${fmt(r.entrate)} · Spese: ${fmt(r.spese)}</div>
      <div class="title ${risp >= 0 ? 'green' : 'red'}">Risparmio: ${fmt(risp)}</div></div></div>`;
  }).join('');
  barre('chart-storico', righe);
}

// ───────────────────────── Registrazione ─────────────────────────
function registra(tipo, dati) {
  const id = nuovoId();
  // Prima si salva sul telefono, poi si invia: nulla va perso se la rete cade
  if (!ls.set('v4_outbox', [...getOutbox(), { id, tipo, dati: { id, ...dati } }])) return false;
  const offline = !navigator.onLine || S.sessioneScaduta;
  toast(offline ? '📱 Salvata sul telefono, verrà inviata più tardi' : '✅ Registrata!', offline ? 'warning' : '');
  render();
  controllaNotifica();
  // Se c'è già un invio in corso, ne parte un altro appena finisce
  (syncInCorso ?? Promise.resolve()).then(sincronizza);
  return true;
}

function salvaSpesa(ev) {
  ev.preventDefault();
  if (!getAuth()?.permessi.scrivi) return toast('Non hai il permesso', 'error');
  const importo = leggiImporto($('importo').value);
  if (!(importo > 0)) return toast('Inserisci un importo valido', 'error');
  if (!$('data-spesa').value) return toast('Inserisci la data', 'error');
  const ok = registra('SPESA', {
    data: $('data-spesa').value, tipo: S.tipo, categoria: $('categoria').value,
    descrizione: $('descrizione').value.trim() || $('categoria').value,
    chi: S.membro, importo, metodo: $('metodo').value,
  });
  if (ok) { $('importo').value = ''; $('descrizione').value = ''; }
}

function salvaEntrata(ev) {
  ev.preventDefault();
  if (!getAuth()?.permessi.scrivi) return toast('Non hai il permesso', 'error');
  const importo = leggiImporto($('entrata-importo').value);
  if (!(importo > 0)) return toast('Inserisci un importo valido', 'error');
  if (!$('entrata-mese').value) return toast('Inserisci il mese', 'error');
  const ok = registra('ENTRATA', {
    mese: $('entrata-mese').value, membro: S.membro, tipo: $('entrata-tipo').value,
    note: $('entrata-note').value.trim(), importo,
  });
  if (ok) { $('entrata-importo').value = ''; $('entrata-note').value = ''; }
}

// ───────────────────────── Modifica (solo admin) ─────────────────────────
let inModifica = null;

function apriModifica(id) {
  const s = getSpese().find(x => x.id === id);
  if (!s || getAuth()?.ruolo !== 'admin') return toast('Premi Aggiorna e riprova', 'warning');
  inModifica = { ...s };
  const imp = getImpostazioni();
  // Il valore attuale resta selezionabile anche se non è più in elenco
  const scelte = (id, lista, valore) => {
    opzioni($(id), [...new Set([...lista, valore].filter(Boolean))]);
    $(id).value = valore;
  };
  $('mod-importo').value = String(s.importo).replace('.', ',');
  $('mod-data').value = s.data;
  $('mod-tipo').value = s.tipo === 'Fissa' ? 'Fissa' : 'Variabile';
  scelte('mod-categoria', [...imp.CategorieFisse, ...imp.CategorieVariabili], s.categoria);
  scelte('mod-chi', [...imp.Membri, 'Comune'], s.chi);
  scelte('mod-metodo', imp.Metodi, s.metodo);
  $('mod-descrizione').value = s.descrizione;
  $('dialogo').showModal();
}

async function inviaCorrezione(tipo, dati) {
  if (!navigator.onLine) return toast('Per modificare serve la connessione', 'error');
  $('dialogo').close();
  // Se la spesa è ancora in coda, prima va inviata
  await sincronizza();
  if (getOutbox().some(o => o.id === dati.id)) return toast('Spesa non ancora inviata: riprova tra poco', 'warning');
  const id = nuovoId();
  if (!ls.set('v4_outbox', [...getOutbox(), { id, tipo, dati }])) return;
  await sincronizza();
  const rimasta = getOutbox().find(o => o.id === id);
  if (!rimasta) toast(tipo === 'ELIMINA' ? '🗑️ Spesa eliminata' : '✅ Spesa modificata');
  else toast(rimasta.errore || 'Non ancora applicata: verrà ritentata', rimasta.errore ? 'error' : 'warning');
}

function salvaModifica() {
  const importo = leggiImporto($('mod-importo').value);
  if (!(importo > 0)) return toast('Inserisci un importo valido', 'error');
  if (!$('mod-data').value) return toast('Inserisci la data', 'error');
  inviaCorrezione('MODIFICA', {
    id: inModifica.id, importo, data: $('mod-data').value, tipo: $('mod-tipo').value,
    categoria: $('mod-categoria').value, chi: $('mod-chi').value, metodo: $('mod-metodo').value,
    descrizione: $('mod-descrizione').value.trim() || $('mod-categoria').value,
  });
}

function eliminaSpesa() {
  const s = inModifica;
  if (confirm(`Eliminare "${s.descrizione}" da ${fmt(s.importo)}? Non si può annullare.`)) {
    inviaCorrezione('ELIMINA', { id: s.id, descrizione: s.descrizione, importo: s.importo });
  }
}

// ───────────────────────── Stato sync e notifiche ─────────────────────────
function aggiornaStatoSync(testo) {
  const outbox = getOutbox();
  const attesa = outbox.filter(o => !o.errore).length;
  let colore = 'green', label = 'Tutto sincronizzato';
  if (!navigator.onLine) { colore = 'red'; label = `Offline: ${attesa} in coda`; }
  else if (S.sessioneScaduta) { colore = 'red'; label = `Accedi di nuovo: ${attesa} in coda`; }
  else if (typeof testo === 'string') { colore = 'yellow'; label = testo; }
  else if (erroreSync) { colore = 'red'; label = `Errore: ${erroreSync} (${attesa} in coda)`; }
  else if (attesa) { colore = 'yellow'; label = `${attesa} registrazioni da inviare`; }
  else if (!ls.get('ultimo_sync')) { colore = 'yellow'; label = 'Non ancora sincronizzato'; }
  $('sync-dot').className = `dot ${colore}-bg`;
  $('sync-label').textContent = label;
  $('offline-badge').classList.toggle('hidden', navigator.onLine);
  $('scartati').innerHTML = outbox.filter(o => o.errore).map(o =>
    `<div class="item"><div class="info"><div class="title">${esc(o.dati.descrizione || o.dati.tipo)} · ${fmt(o.dati.importo)}</div>
     <div class="meta red">Rifiutata: ${esc(o.errore)}</div></div>
     <button type="button" class="btn btn-ghost btn-sm" data-scarta="${esc(o.id)}">Elimina</button></div>`).join('');
}

const notificheAttive = () => ls.get('notifiche') && 'Notification' in window && Notification.permission === 'granted';

async function notifica(titolo, body) {
  const opz = { body, icon: 'icon-192.png', badge: 'icon-192.png' };
  try {
    // Su Android "new Notification" non è permesso: serve il service worker
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(titolo, opz);
    else new Notification(titolo, opz);
  } catch (e) { console.warn('[Notifica]', e); }
}

/** Avvisa una sola volta per soglia (80% e 100%) in ogni mese. */
function controllaNotifica() {
  if (!notificheAttive()) return;
  const mese = oggi().slice(0, 7);
  const { budget, speso, perc } = statoBudget(mese);
  const soglia = speso > budget ? 100 : perc >= 80 ? 80 : 0;
  const ultima = ls.get('notifica_budget', {});
  if (!soglia || (ultima.mese === mese && ultima.soglia >= soglia)) return;
  ls.set('notifica_budget', { mese, soglia });
  notifica('🏠 Spese Casa – Budget', soglia === 100
    ? `⚠️ Budget superato: ${fmt(speso)} su ${fmt(budget)}`
    : `⚡ Hai usato il ${perc}% del budget. Restano ${fmt(budget - speso)}`);
}

function aggiornaStatoNotifiche() {
  const si = notificheAttive();
  $('notifiche-stato').textContent = si ? '✅ Notifiche attive' : '🔕 Notifiche non attive';
  $('btn-notifiche').textContent = si ? 'Disattiva' : 'Attiva';
}

async function toggleNotifiche() {
  if (notificheAttive()) ls.set('notifiche', false);
  else if (!('Notification' in window)) return toast('Non supportate: su iPhone installa prima l\'app sulla Home', 'error');
  else if (await Notification.requestPermission() === 'granted') {
    ls.set('notifiche', true);
    notifica('🏠 Spese Casa', 'Notifiche attivate');
  } else toast('Notifiche negate: abilitale dalle impostazioni', 'error');
  aggiornaStatoNotifiche();
}

// ───────────────────────── Esportazione ─────────────────────────
/** Formato per Excel italiano: separatore ";", virgola decimale, UTF-8 con BOM. */
function scaricaCSV(nome, intestazioni, righe) {
  const cella = v => {
    let s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const testo = '\uFEFF' + [intestazioni, ...righe].map(r => r.map(cella).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([testo], { type: 'text/csv;charset=utf-8' }));
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function esportaSpese() {
  const l = getSpese();
  if (!l.length) return toast('Nessuna spesa', 'error');
  scaricaCSV('spese.csv', ['Data', 'Tipo', 'Categoria', 'Descrizione', 'Chi', 'Importo', 'Metodo'],
    l.map(s => [s.data, s.tipo, s.categoria, s.descrizione, s.chi, Number(s.importo), s.metodo]));
}

function esportaEntrate() {
  const l = getEntrate();
  if (!l.length) return toast('Nessuna entrata', 'error');
  scaricaCSV('entrate.csv', ['Mese', 'Membro', 'Tipo', 'Note', 'Importo'],
    l.map(e => [e.mese, e.membro, e.tipo, e.note, Number(e.importo)]));
}

async function inviaReport(ev) {
  const destinatario = ls.get('emailReport', '');
  if (!destinatario) return toast('Configura prima l\'email nel Profilo', 'error');
  if (!navigator.onLine) return toast('Sei offline', 'error');
  const btn = ev.currentTarget;
  btn.disabled = true;
  try {
    await sincronizza();
    if (getOutbox().some(o => !o.errore)) throw new Error('ci sono registrazioni non ancora inviate');
    await api('REPORT', { destinatario, mese: chiaveMese(S.anno, S.mese), budget: getBudget() });
    toast('✅ Report inviato a ' + destinatario);
  } catch (e) {
    gestisciErrore(e);
    toast('❌ Invio non riuscito: ' + e.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

// ───────────────────────── Eventi ─────────────────────────
function salvaUrl(input) {
  const url = input.value.trim();
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) return toast('URL non valido: deve finire con /exec', 'error');
  ls.set('scriptUrl', url);
  toast('✅ URL salvato');
}

function collegaEventi() {
  const invio = (id, fn) => $(id).addEventListener('submit', e => { e.preventDefault(); fn(e); });
  const click = (id, fn) => $(id).addEventListener('click', fn);

  document.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.tab) showTab(d.tab);
    else if (d.mese) {
      const m = new Date(S.anno, S.mese + Number(d.mese), 1);
      S.anno = m.getFullYear(); S.mese = m.getMonth(); render();
    } else if (d.tipo) {
      S.tipo = d.tipo;
      document.querySelectorAll('[data-tipo]').forEach(x => x.classList.toggle('active', x === b));
      renderImpostazioni();
    } else if ('membro' in d) { S.membro = d.membro; renderImpostazioni(); }
    else if (d.scarta) { ls.set('v4_outbox', getOutbox().filter(o => o.id !== d.scarta)); render(); }
    else if ('sync' in d) sincronizza().then(ok => toast(ok ? '✅ Dati aggiornati' : 'Sincronizzazione non riuscita: ' + (erroreSync || (navigator.onLine ? 'accedi di nuovo' : 'sei offline')), ok ? '' : 'error'));
  });

  invio('form-spesa', salvaSpesa);
  invio('form-entrata', salvaEntrata);
  invio('form-url-login', () => salvaUrl($('login-url')));
  invio('form-url', () => { salvaUrl($('cfg-url')); sincronizza(); });
  invio('form-budget', () => {
    const b = Number($('cfg-budget').value);
    if (!(b > 0)) return toast('Budget non valido', 'error');
    ls.set('budget', b); ls.del('notifica_budget'); toast('✅ Budget aggiornato'); controllaNotifica();
  });
  invio('form-email', () => { ls.set('emailReport', $('cfg-email').value.trim()); toast('✅ Email salvata'); });

  invio('form-modifica', salvaModifica);
  click('btn-elimina', eliminaSpesa);
  click('btn-annulla', () => $('dialogo').close());
  const apri = e => {
    const riga = e.target.closest('[data-id]');
    if (riga && (e.type === 'click' || e.key === 'Enter')) apriModifica(riga.dataset.id);
  };
  $('lista-spese').addEventListener('click', apri);
  $('lista-spese').addEventListener('keydown', apri);
  click('btn-notifiche', toggleNotifiche);
  click('btn-csv-spese', esportaSpese);
  click('btn-csv-entrate', esportaEntrate);
  click('btn-report', inviaReport);
  click('btn-logout', logout);
  click('btn-denied-back', mostraLogin);
  click('sessione-banner', mostraLogin);
  click('cerca-reset', () => { $('cerca').value = $('filtro-tipo').value = $('filtro-membro').value = ''; renderLista(); });
  ['cerca', 'filtro-tipo', 'filtro-membro'].forEach(id => $(id).addEventListener('input', renderLista));

  window.addEventListener('online', () => { aggiornaStatoSync(); sincronizza(); });
  window.addEventListener('offline', () => aggiornaStatoSync());
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (getAuth() && ['grafici', 'storico'].includes(S.tab)) render(); }, 200);
  });
  // Al ritorno sull'app: aggiorna la data se è cambiato giorno, poi sincronizza
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !getAuth()) return;
    if (oggi() !== giorno) {
      if ($('data-spesa').value === giorno) $('data-spesa').value = oggi();
      $('entrata-mese').value = oggi().slice(0, 7);
      giorno = oggi();
    }
    sincronizza();
  });
  setInterval(() => { if (!document.hidden) sincronizza(); }, 5 * 60 * 1000);
}

/** Recupera le registrazioni rimaste in coda nella versione 3 e non ancora inviate. */
function migraVecchiaCoda() {
  const vecchia = ls.get('coda_sync', []);
  if (vecchia.length) {
    const nuove = vecchia.filter(p => p.tipo === 'SPESA' || p.tipo === 'ENTRATA').map(p => {
      const id = nuovoId();
      return { id, tipo: p.tipo, dati: { ...p.dati, id } };
    });
    if (!ls.set('v4_outbox', [...getOutbox(), ...nuove])) return;
  }
  ['coda_sync', 'auth_cache', 'membri', 'impostazioni_cache', 'anni_sincronizzati'].forEach(ls.del);
}

// ───────────────────────── Avvio ─────────────────────────
migraVecchiaCoda();
collegaEventi();
if (getAuth()) avviaApp(); else mostraLogin();

if ('serviceWorker' in navigator) {
  const giaControllata = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (giaControllata) toast('🔄 App aggiornata: chiudila e riaprila');
  });
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('[SW]', e));
}
