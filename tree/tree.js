/* Fandre family tree — fandre.com/tree/
   Data ships encrypted; everything below runs only after it decrypts. */
'use strict';

const $ = sel => document.querySelector(sel);
const SVGNS = 'http://www.w3.org/2000/svg';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const STORE_KEY = 'fandre.tree.pass';

/* ─────────────────────────  starfield  ───────────────────────── */
(function starfield() {
  const canvas = document.createElement('canvas');
  canvas.id = 'starfield';
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  let W, H, CX, CY;
  const fit = () => { W = canvas.width = innerWidth; H = canvas.height = innerHeight; CX = W / 2; CY = H / 2; };
  fit(); addEventListener('resize', fit);

  const stars = Array.from({ length: 200 }, () => ({
    x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2,
    z: Math.random(), gold: Math.random() < 0.18,
  }));
  let mx = 0, my = 0, pmx = 0, pmy = 0;
  addEventListener('mousemove', e => { mx = (e.clientX / W - .5) * 34; my = (e.clientY / H - .5) * 34; });

  (function frame() {
    ctx.clearRect(0, 0, W, H);
    pmx += (mx - pmx) * .04; pmy += (my - pmy) * .04;
    for (const s of stars) {
      if (!reduced) s.z -= 0.0013;
      if (s.z <= .02) { s.x = (Math.random() - .5) * 2; s.y = (Math.random() - .5) * 2; s.z = 1; }
      const k = 0.9 / s.z;
      const px = CX + s.x * k * CX * .8 + pmx * (1 - s.z);
      const py = CY + s.y * k * CY * .8 + pmy * (1 - s.z);
      if (px < -20 || px > W + 20 || py < -20 || py > H + 20) continue;
      const size = Math.max(.3, (1 - s.z) * 2);
      const a = Math.min(1, (1 - s.z) * 1.4) * .7;
      ctx.beginPath(); ctx.arc(px, py, size, 0, Math.PI * 2);
      ctx.fillStyle = s.gold ? `rgba(232,201,122,${a})` : `rgba(255,255,255,${a * .65})`;
      ctx.fill();
    }
    requestAnimationFrame(frame);
  })();
})();

/* ─────────────────────────  decryption gate  ───────────────────────── */
const gate = $('#gate'), gateMsg = $('#gate-msg'), passInput = $('#pass');

async function decrypt(passphrase) {
  const res = await fetch('data.enc.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`could not load the tree data (${res.status})`);
  const blob = await res.json();
  const raw = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  const baseKey = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: raw(blob.salt), iterations: blob.iter, hash: 'SHA-256' },
    baseKey, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  // AES-GCM authenticates: a wrong passphrase throws rather than returning junk.
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: raw(blob.iv) }, key, raw(blob.ct));
  return JSON.parse(new TextDecoder().decode(plain));
}

// Implicit form submission can be swallowed in some embedded browsers.
passInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); $('#gate-form').requestSubmit(); }
});

$('#gate-form').addEventListener('submit', async e => {
  e.preventDefault();
  const pass = passInput.value.trim();
  if (!pass) return;
  gateMsg.className = 'gate-msg busy';
  gateMsg.textContent = 'decrypting…';
  try {
    const data = await decrypt(pass);
    if ($('#remember').checked) { try { localStorage.setItem(STORE_KEY, pass); } catch {} }
    open(data, pass);
  } catch (err) {
    gateMsg.className = 'gate-msg err';
    gateMsg.textContent = /load/.test(err.message) ? err.message : 'that passphrase does not open this file';
    gate.classList.add('shake');
    setTimeout(() => gate.classList.remove('shake'), 420);
    passInput.select();
  }
});

function open(data, passphrase) {
  gate.classList.add('leaving');
  setTimeout(() => {
    gate.hidden = true;
    const app = $('#app');
    app.hidden = false;
    app.classList.add('entering');
    boot(data, passphrase);
  }, reduced ? 0 : 560);
}

// A remembered passphrase opens the page without a prompt.
(async function auto() {
  let saved = null;
  try { saved = localStorage.getItem(STORE_KEY); } catch {}
  if (!saved) return;
  try { open(await decrypt(saved), saved); }
  catch { try { localStorage.removeItem(STORE_KEY); } catch {} }
})();

/* ─────────────────────────  the app  ───────────────────────── */
function boot(DATA, PASSPHRASE) {
  const people = new Map(DATA.people.map(p => [p.i, p]));
  const fams = new Map(DATA.families.map(f => [f.i, f]));

  /* --- derived indexes --- */
  for (const p of people.values()) { p.parents = []; p.kids = []; p.spouses = []; }
  for (const f of fams.values()) {
    const par = [f.h, f.w].filter(v => v !== undefined);
    for (const c of f.c) {
      const kid = people.get(c);
      if (kid) kid.parents.push(...par.filter(x => people.has(x)));
    }
    for (const s of par) {
      const sp = people.get(s);
      if (!sp) continue;
      sp.kids.push(...f.c.filter(c => people.has(c)));
      sp.spouses.push(...par.filter(x => x !== s && people.has(x)));
    }
  }

  /* --- marriages, by couple -------------------------------------------
     The payload has carried a marriage date on every family since the first
     export and nothing ever read it: 103 dates, 23 places and 16 divorces
     that no visitor has ever been shown. Index them by the unordered pair so
     the panel can look one up from two person ids. */
  const marriages = new Map();
  const pairKey = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`;
  for (const f of fams.values()) {
    if (f.h === undefined || f.w === undefined) continue;
    marriages.set(pairKey(f.h, f.w), { ev: f.r || null, divorced: !!f.dv });
  }

  /* --- who is reading ---------------------------------------------------
     The tree opened on whoever happened to be record @I1@ in the GEDCOM,
     so a visiting cousin landed on a stranger. Let the reader say who they
     are once; everything after that is measured from them. Kept on the
     device only, next to the passphrase, and never sent anywhere. */
  const YOU_KEY = 'fandre.tree.you';
  let youId = null;
  try {
    const saved = localStorage.getItem(YOU_KEY);
    if (saved !== null && people.has(+saved)) youId = +saved;
  } catch {}

  function setYou(id) {
    youId = people.has(id) ? id : null;
    try {
      if (youId === null) localStorage.removeItem(YOU_KEY);
      else localStorage.setItem(YOU_KEY, String(youId));
    } catch {}
    updateYouButton();
    if (!panel.hidden && currentPanelId !== null) showPanel(currentPanelId);
  }

  function updateYouButton() {
    const btn = $('#btn-you');
    if (!btn) return;
    btn.textContent = youId !== null && people.has(youId)
      ? shortName(people.get(youId)) : 'Who are you?';
    btn.classList.toggle('is-set', youId !== null);
  }

  /* ───── how am I related to this person? ──────────────────────────────
     The one question every visitor arrives with, and the only one none of
     the views could answer. 903 of the 1,007 people sit in a single
     connected component, so for nine readers in ten there is a real answer.

     Kinship is the shortest pair of paths up from two people to an ancestor
     they share: m generations up from you, n from them. Every English
     kinship word falls out of that pair. */

  // Shortest distance from `id` up to each ancestor, remembering the child we
  // arrived through so the chain can be replayed downward afterwards.
  function ancestorDepths(id, cap = 40) {
    const info = new Map([[id, { d: 0, from: null }]]);
    let frontier = [id];
    for (let g = 1; g <= cap && frontier.length; g++) {
      const next = [];
      for (const x of frontier) {
        for (const q of people.get(x)?.parents || []) {
          if (info.has(q)) continue;          // keep the closest path only
          info.set(q, { d: g, from: x });
          next.push(q);
        }
      }
      frontier = next;
    }
    return info;
  }

  // The common ancestor that makes the two of them closest kin.
  function meetingPoint(aId, bId) {
    if (aId === bId) return { m: 0, n: 0, via: aId, A: null, B: null };
    const A = ancestorDepths(aId), B = ancestorDepths(bId);
    let best = null;
    for (const [id, a] of A) {
      const b = B.get(id);
      if (b === undefined) continue;
      const total = a.d + b.d;
      // Closest total first; on a tie prefer the nearer of the two legs, which
      // is what picks "uncle" over a longer route to the same man.
      if (!best || total < best.total ||
          (total === best.total && Math.min(a.d, b.d) < Math.min(best.m, best.n)))
        best = { m: a.d, n: b.d, via: id, total, A, B };
    }
    return best;
  }

  const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth',
               'seventh', 'eighth', 'ninth', 'tenth'];
  const ordinal = n => ORD[n] || `${n}th`;
  // grandparent, great-grandparent, great-great-grandparent — then stop
  // stacking the word and count it, because five "greats" is unreadable.
  const greats = (n, base) =>
    n <= 2 ? `grand${base}` :
    n <= 4 ? `${'great-'.repeat(n - 2)}grand${base}` :
             `${n - 2}× great-grand${base}`;

  function relationshipLabel(m, n, them) {
    const g = (male, female, neutral) =>
      them.x === 'M' ? male : them.x === 'F' ? female : neutral;

    if (m === 0 && n === 0) return 'you';
    // Straight up: they are your ancestor.
    if (n === 0) return m === 1 ? g('your father', 'your mother', 'your parent')
                               : `your ${greats(m, g('father', 'mother', 'parent'))}`;
    // Straight down: they descend from you.
    if (m === 0) return n === 1 ? g('your son', 'your daughter', 'your child')
                               : `your ${greats(n, g('son', 'daughter', 'child'))}`;
    // Siblings share both a parent-level ancestor and nothing closer.
    if (m === 1 && n === 1) return g('your brother', 'your sister', 'your sibling');
    // Your parent is their n-generations-up ancestor: niece, nephew, and down.
    if (m === 1) {
      const base = g('nephew', 'niece', 'nibling');
      return n === 2 ? `your ${base}`
                     : `your ${'great-'.repeat(Math.max(0, n - 3))}grand-${base}`;
    }
    // Mirror image: their child line reaches your ancestor — aunt or uncle.
    if (n === 1) {
      const base = g('uncle', 'aunt', 'aunt or uncle');
      return m === 2 ? `your ${base}`
                     : `your ${'great-'.repeat(Math.max(0, m - 3))}grand-${base}`;
    }
    const degree = Math.min(m, n) - 1;
    const removed = Math.abs(m - n);
    const cousin = `your ${ordinal(degree)} cousin`;
    if (!removed) return cousin;
    return `${cousin}, ${removed === 1 ? 'once' : removed === 2 ? 'twice' : `${removed}×`} removed`;
  }

  // Replay the walk: you → … → shared ancestor → … → them.
  function kinChain(meet, youId, themId) {
    const up = [];
    for (let x = meet.via; x !== null && x !== undefined; x = meet.A.get(x)?.from) {
      up.push(x);
      if (x === youId) break;
    }
    up.reverse();                                   // you … shared ancestor
    const down = [];
    for (let x = meet.via; x !== null && x !== undefined; x = meet.B.get(x)?.from) {
      down.push(x);
      if (x === themId) break;
    }
    return [...up, ...down.slice(1)];               // drop the repeated ancestor
  }

  /* Blood first; failing that, married to someone you are related to —
     which is how most of the 279 surnames in this file connect at all. */
  function relationshipTo(youId, themId) {
    if (youId === null || youId === undefined || !people.has(youId)) return null;
    if (youId === themId) return { kind: 'self', text: 'this is you', chain: [youId] };

    const direct = marriages.get(pairKey(youId, themId));
    if (direct) {
      const them = people.get(themId);
      const word = direct.divorced
        ? them.x === 'M' ? 'your former husband' : them.x === 'F' ? 'your former wife' : 'your former spouse'
        : them.x === 'M' ? 'your husband' : them.x === 'F' ? 'your wife' : 'your spouse';
      return { kind: 'spouse', text: word, chain: [youId, themId] };
    }

    const meet = meetingPoint(youId, themId);
    if (meet && meet.A && meet.B) {
      return {
        kind: 'blood',
        text: relationshipLabel(meet.m, meet.n, people.get(themId)),
        chain: kinChain(meet, youId, themId),
        via: meet.via,
      };
    }

    /* Married into the family: relate to their spouse instead, and say so.
       Exactly one hop. Recursing here walks straight into a loop, because
       each of a childless couple reaches the other through the other. */
    let best = null;
    for (const s of new Set(people.get(themId)?.spouses || [])) {
      if (s === youId) continue;                 // handled above as a spouse
      const m = meetingPoint(youId, s);
      if (!m || !m.A || !m.B) continue;
      if (!best || m.m + m.n < best.m + best.n) best = { ...m, spouse: s };
    }
    if (best) {
      return {
        kind: 'married-in',
        text: `married to ${relationshipLabel(best.m, best.n, people.get(best.spouse))}`,
        chain: kinChain(best, youId, best.spouse).concat(themId),
      };
    }
    return null;
  }

  /* --- photos ---------------------------------------------------------
     Each photo is its own encrypted file, fetched only when someone who has
     one comes on screen. They share one salt, so the expensive PBKDF2 step
     happens once per session rather than once per face. */
  const PHOTOS = DATA.photos || {};
  const photoCache = new Map();      // person id -> blob URL (or null once failed)
  let photoKey = null;
  // Short fingerprint of this build's photo salt, used to bust stale caches.
  const photoTag = (DATA.photoSalt || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 10);

  function photoKeyOnce() {
    if (!photoKey) {
      const salt = Uint8Array.from(atob(DATA.photoSalt), c => c.charCodeAt(0));
      photoKey = crypto.subtle
        .importKey('raw', new TextEncoder().encode(PASSPHRASE), 'PBKDF2', false, ['deriveKey'])
        .then(base => crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
          base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']));
    }
    return photoKey;
  }

  async function loadPhoto(id) {
    if (photoCache.has(id)) return photoCache.get(id);
    const slot = PHOTOS[id];
    if (slot === undefined || !DATA.photoSalt) return null;
    const pending = (async () => {
      try {
        // Cache hard, but key the URL to this build's salt: re-encrypting the
        // photos changes the salt, and a stale cached blob would no longer
        // decrypt — silently leaving a monogram where a face should be.
        const res = await fetch(`photos/${slot}.enc?v=${photoTag}`, { cache: 'force-cache' });
        if (!res.ok) throw new Error(res.status);
        const blob = await res.json();
        const raw = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
        const bytes = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: raw(blob.iv) }, await photoKeyOnce(), raw(blob.ct));
        const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
        photoCache.set(id, url);
        return url;
      } catch {
        photoCache.set(id, null);      // don't retry a photo that will not load
        return null;
      }
    })();
    photoCache.set(id, pending);
    return pending;
  }

  const hasPhoto = id => PHOTOS[id] !== undefined;

  /* --- colour by family name --- */
  const BRANCH = [
    ['Fandre', '#E8C97A'], ['Cherek', '#7FB2C4'], ['Grassl', '#9BBE84'],
    ['Stiglbauer', '#C98FA8'], ['Stigelbauer', '#C98FA8'], ['Moser', '#D49A6A'],
    ['Meirose', '#8FA8D4'], ['Lange', '#B8A0D0'], ['Kostka', '#6FBFA8'],
    ['Rosemeyer', '#D4B483'], ['Bushman', '#A8BFD4'], ['Frank', '#C4A484'],
    ['Fandrey', '#E8C97A'], ['Fandry', '#E8C97A'],
  ];
  const branchColour = new Map(BRANCH);
  const colourOf = p => branchColour.get(p.s) || '#7d8894';

  const initials = p => {
    const parts = (p.n || '?').replace(/["'()]/g, '').split(/\s+/).filter(Boolean);
    const first = parts[0]?.[0] || '?';
    const last = (p.s || parts[parts.length - 1] || '')[0] || '';
    return (first + last).toUpperCase();
  };
  // Completed years lived. Subtracting the years alone overstates by one for
  // anyone who died before that year's birthday — roughly half of everybody.
  // The full date strings ride along in the payload, so use them when present.
  const MONTHS = { JAN:1, FEB:2, MAR:3, APR:4, MAY:5, JUN:6,
                   JUL:7, AUG:8, SEP:9, OCT:10, NOV:11, DEC:12 };
  const monthDay = ev => {
    const m = /(?:(\d{1,2})\s+)?([A-Z]{3})\s+\d{3,4}/.exec(ev?.d || '');
    return m && MONTHS[m[2]] ? { mo: MONTHS[m[2]], da: m[1] ? +m[1] : null } : null;
  };
  const ageOf = p => {
    if (!(p.b?.y && p.d?.y)) return null;
    let age = p.d.y - p.b.y;
    const b = monthDay(p.b), d = monthDay(p.d);
    if (b && d && (d.mo < b.mo || (d.mo === b.mo && (d.da ?? 31) < (b.da ?? 1)))) age -= 1;
    return age;
  };
  /* Three states, not two. "We know he died" and "we know when he died" are
     different facts, and 59 bare DEAT records mean the difference is real:
     a question mark is the honest character for a death nobody has dated. */
  const yearsOf = p => {
    const b = p.b?.y, d = p.d?.y;
    if (b && d) return `${b}–${d}`;
    if (b) return p.dead ? `${b}–?` : `b. ${b}`;
    if (d) return `d. ${d}`;
    return p.dead ? '—' : '';
  };
  const shortName = p => {
    const clean = (p.n || 'Unknown').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/"[^"]*"/g, '').trim();
    const parts = clean.split(/\s+/);
    if (parts.length <= 2) return clean;
    return `${parts[0]} ${parts[parts.length - 1]}`;
  };

  /* --- layout constants --- */
  const NW = 170, NH = 54, ROW = 146, GAP_X = 16;
  // Three up and two down keeps every card readable without panning; click
  // anyone at the edge to walk further in that direction.
  //
  // On a phone three generations up is eight ancestor slots — about 1,490px
  // of cards into roughly 335px of screen. fitView's floor then pinned the
  // scale at 0.52 and rendered 12.5px names at 6.5px, with both edges running
  // off. Two up still measured 744px and clipped six nodes of eleven; one up
  // and one down is the widest that fits a phone at a legible size. The panel
  // lists every parent, child and sibling as a chip regardless, and tapping
  // anyone at the edge walks the tree further in that direction.
  const narrow = () => innerWidth <= 720;
  const UP = () => narrow() ? 1 : 3;
  const DOWN = () => narrow() ? 1 : 2;

  /* Width a subtree needs, so siblings never collide. */
  function upWidth(id, g, seen) {
    const p = people.get(id);
    if (!p || g >= UP() || seen.has(id)) return NW + GAP_X;
    seen.add(id);
    const par = [...new Set(p.parents)].slice(0, 2);
    if (!par.length) return NW + GAP_X;
    return par.reduce((sum, x) => sum + upWidth(x, g + 1, seen), 0);
  }
  function downWidth(id, g, seen) {
    const p = people.get(id);
    if (!p || g >= DOWN() || seen.has(id)) return NW + GAP_X;
    seen.add(id);
    const kids = [...new Set(p.kids)];
    if (!kids.length) return NW + GAP_X;
    return Math.max(NW + GAP_X, kids.reduce((sum, k) => sum + downWidth(k, g + 1, seen), 0));
  }

  /* Build the hourglass around one person. */
  function layout(rootId) {
    const nodes = new Map(), links = [];
    const root = people.get(rootId);
    if (!root) return { nodes, links };
    nodes.set(rootId, { p: root, x: 0, y: 0, gen: 0 });

    (function up(id, x, g, seen) {
      if (g >= UP()) return;
      const p = people.get(id);
      const par = [...new Set(p.parents)].filter(v => !seen.has(v)).slice(0, 2);
      if (!par.length) return;
      const widths = par.map(v => upWidth(v, g + 1, new Set(seen)));
      const total = widths.reduce((a, b) => a + b, 0);
      let cursor = x - total / 2;
      par.forEach((v, i) => {
        const cx = cursor + widths[i] / 2;
        cursor += widths[i];
        if (!nodes.has(v)) nodes.set(v, { p: people.get(v), x: cx, y: -(g + 1) * ROW, gen: -(g + 1) });
        links.push({ from: id, to: v, kind: 'up' });
        up(v, cx, g + 1, new Set([...seen, v]));
      });
    })(rootId, 0, 0, new Set([rootId]));

    (function down(id, x, g, seen) {
      if (g >= DOWN()) return;
      const p = people.get(id);
      const kids = [...new Set(p.kids)].filter(v => !seen.has(v));
      if (!kids.length) return;
      const widths = kids.map(v => downWidth(v, g + 1, new Set(seen)));
      const total = widths.reduce((a, b) => a + b, 0);
      let cursor = x - total / 2;
      kids.forEach((v, i) => {
        const cx = cursor + widths[i] / 2;
        cursor += widths[i];
        if (!nodes.has(v)) nodes.set(v, { p: people.get(v), x: cx, y: (g + 1) * ROW, gen: g + 1 });
        links.push({ from: id, to: v, kind: 'down' });
        down(v, cx, g + 1, new Set([...seen, v]));
      });
    })(rootId, 0, 0, new Set([rootId]));

    // Spouses sit beside the focus person.
    [...new Set(root.spouses)].slice(0, 3).forEach((s, i) => {
      if (nodes.has(s)) return;
      const side = i % 2 === 0 ? 1 : -1;
      const step = Math.floor(i / 2) + 1;
      nodes.set(s, { p: people.get(s), x: side * step * (NW + GAP_X), y: 0, gen: 0, spouse: true });
      links.push({ from: rootId, to: s, kind: 'spouse' });
    });
    return { nodes, links };
  }

  /* ───── rendering ───── */
  const svg = $('#tree'), gLinks = $('#links'), gNodes = $('#nodes'), viewport = $('#viewport');
  const panel = $('#panel'), panelBody = $('#panel-body');
  let currentPanelId = null;        // so "who are you" can redraw in place
  let focusId = DATA.root, view = { x: 0, y: 0, k: 1 }, current = new Map();

  const el = (tag, attrs = {}) => {
    const n = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const applyView = () =>
    viewport.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);

  function curve(a, b) {
    const midY = (a.y + b.y) / 2;
    return `M${a.x},${a.y} C${a.x},${midY} ${b.x},${midY} ${b.x},${b.y}`;
  }

  let render = function render(rootId, animate = true) {
    focusId = rootId;
    const { nodes, links } = layout(rootId);

    /* links */
    gLinks.textContent = '';
    for (const l of links) {
      const a = nodes.get(l.from), b = nodes.get(l.to);
      if (!a || !b) continue;
      const from = { x: a.x, y: a.y + (l.kind === 'up' ? -NH / 2 : l.kind === 'down' ? NH / 2 : 0) };
      const to = { x: b.x, y: b.y + (l.kind === 'up' ? NH / 2 : l.kind === 'down' ? -NH / 2 : 0) };
      const path = el('path', { class: `link ${l.kind}`, d: l.kind === 'spouse'
        ? `M${from.x},${from.y} L${to.x},${to.y}` : curve(from, to) });
      path.dataset.a = l.from; path.dataset.b = l.to;
      gLinks.append(path);

      /* A second path over the first, dashed and drifting, so descent reads as
         something travelling down the line rather than a static wire. Pure
         CSS animation on a short dash — no per-frame work. */
      if (l.kind !== 'spouse') {
        const flow = el('path', { class: `flow ${l.kind}`, d: path.getAttribute('d') });
        flow.style.animationDelay = `${(l.from * 37 % 900) / 1000}s`;
        gLinks.append(flow);
      }
      if (animate && !reduced) {
        const len = path.getTotalLength();
        path.style.strokeDasharray = len;
        path.style.strokeDashoffset = len;
        path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
          { duration: 620, delay: 90, easing: 'cubic-bezier(.3,.8,.3,1)', fill: 'forwards' });
      }
    }

    /* generation labels */
    const gens = new Map();
    for (const n of nodes.values()) if (!gens.has(n.gen)) gens.set(n.gen, n.y);
    const minX = Math.min(...[...nodes.values()].map(n => n.x)) - NW;
    for (const [gen, y] of gens) {
      if (gen === 0) continue;
      const label = gen < 0
        ? `${-gen} GENERATION${gen === -1 ? '' : 'S'} BACK`
        : `${gen} DOWN`;
      const tag = el('text', { class: 'genlabel', x: minX - 40, y, 'text-anchor': 'end' });
      tag.textContent = label;
      gLinks.append(tag);
    }

    /* nodes */
    const previous = current;
    gNodes.textContent = '';
    current = nodes;

    for (const [id, n] of nodes) {
      const p = n.p, colour = colourOf(p);
      const g = el('g', {
        class: 'node' + (id === rootId ? ' focus' : ''),
        transform: `translate(${n.x} ${n.y})`,
        tabindex: '0', role: 'button',
      });
      g.dataset.id = id;

      if (id === rootId) g.append(el('rect', {
        class: 'halo', x: -NW / 2, y: -NH / 2, width: NW, height: NH, rx: 10,
        style: 'transform-origin:center', 
      }));
      g.append(el('rect', { class: 'plate', x: -NW / 2, y: -NH / 2, width: NW, height: NH, rx: 10 }));
      const avatarX = -NW / 2 + 24;
      g.append(el('circle', { class: 'ring', cx: avatarX, cy: 0, r: 15, stroke: colour }));
      const mono = el('text', { class: 'mono', x: avatarX, y: 1, fill: colour });
      mono.textContent = initials(p);
      g.append(mono);

      if (hasPhoto(id)) {
        // The monogram stays until the face decrypts, then fades over it.
        const img = el('image', {
          class: 'face', x: avatarX - 15, y: -15, width: 30, height: 30,
          // Portraits put the face near the top; a centred crop lands on a torso.
          preserveAspectRatio: 'xMidYMin slice',
        });
        g.append(img);
        Promise.resolve(loadPhoto(id)).then(url => {
          if (!url || !img.isConnected) return;
          img.setAttribute('href', url);
          img.classList.add('in');
          mono.style.opacity = 0;
        });
      }

      const nm = el('text', { class: 'nm', x: -NW / 2 + 46, y: -7 });
      nm.textContent = shortName(p);
      g.append(nm);
      const yr = el('text', { class: 'yr', x: -NW / 2 + 46, y: 10 });
      yr.textContent = yearsOf(p) || (p.dead ? '' : 'living');
      g.append(yr);

      /* A mark for anyone the research worklist has something to say about,
         so the log is discoverable while browsing rather than only after
         opening a person. 87 of 1,007 carry one, which is sparse enough to
         read as a signal instead of decoration. */
      if (p.rs?.length) {
        const dot = el('circle', {
          class: 'res-dot', cx: NW / 2 - 11, cy: -NH / 2 + 11, r: 3.2,
        });
        const dotTitle = el('title');
        dotTitle.textContent = p.rs.length === 1
          ? '1 entry in the research log'
          : `${p.rs.length} entries in the research log`;
        dot.append(dotTitle);
        g.append(dot);
      }

      const title = el('title');
      title.textContent = `${p.n}${yearsOf(p) ? ' · ' + yearsOf(p) : ''}`;
      g.append(title);

      gNodes.append(g);

      /* entrance: slide from where the node used to be, else fade up */
      if (animate && !reduced) {
        const was = previous.get(id);
        const dx = was ? was.x - n.x : 0, dy = was ? was.y - n.y : 26;
        g.animate(
          [{ transform: `translate(${n.x + dx}px,${n.y + dy}px)`, opacity: was ? 1 : 0 },
           { transform: `translate(${n.x}px,${n.y}px)`, opacity: 1 }],
          { duration: 520, easing: 'cubic-bezier(.2,.8,.25,1)' });
      }
    }
    updateLegend(nodes);
  }

  /* highlight the chain between a hovered node and the focus */
  gNodes.addEventListener('mouseover', e => {
    const g = e.target.closest('.node'); if (!g) return;
    const id = +g.dataset.id;
    gLinks.querySelectorAll('.link').forEach(l => {
      l.classList.toggle('lit', +l.dataset.a === id || +l.dataset.b === id);
    });
  });
  gNodes.addEventListener('mouseout', () =>
    gLinks.querySelectorAll('.link').forEach(l => l.classList.remove('lit')));

  gNodes.addEventListener('click', e => {
    const g = e.target.closest('.node'); if (!g) return;
    goTo(+g.dataset.id);
  });
  gNodes.addEventListener('keydown', e => {
    const g = e.target.closest('.node');
    if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); goTo(+g.dataset.id); }
  });

  function goTo(id, { panel = true } = {}) {
    if (!people.has(id)) return;
    render(id);
    centre();
    if (panel) showPanel(id);
    $('#hint')?.classList.add('gone');
  }

  /* ───── pan / zoom ───── */
  /* Fit the laid-out tree into whatever space the panel leaves free. */
  function fitView() {
    const r = svg.getBoundingClientRect();
    // Below 720px the panel is a bottom sheet, so it costs height, not width.
    const sheet = innerWidth <= 720;
    const box = panel.hidden ? null : panel.getBoundingClientRect();
    const panelW = box && !sheet ? box.width : 0;
    const panelH = box && sheet ? box.height : 0;
    const padX = sheet ? 20 : 60, padY = 48;
    // The view switcher floats over the bottom of the stage; without this the
    // youngest generation lays out underneath it.
    const switcherH = document.querySelector('.vmodes')?.offsetHeight ?? 0;
    const bottomGuard = switcherH ? switcherH + 26 : 0;
    const availW = Math.max(200, r.width - panelW - padX * 2);
    const availH = Math.max(180, r.height - panelH - padY * 2 - bottomGuard);

    const xs = [...current.values()].map(n => n.x);
    const ys = [...current.values()].map(n => n.y);
    if (!xs.length) return { x: r.width / 2, y: r.height / 2, k: 1 };
    const minX = Math.min(...xs) - NW / 2, maxX = Math.max(...xs) + NW / 2;
    const minY = Math.min(...ys) - NH / 2, maxY = Math.max(...ys) + NH / 2;

    // Never shrink below readable; the user can pan to reach the rest. On a
    // phone "readable" is a higher bar, not a lower one — 0.52 there meant
    // 6.5px names — and with UP/DOWN reduced the tree now fits at full size.
    const floor = sheet ? 0.78 : 0.52;
    const k = Math.min(1.05, Math.max(floor, Math.min(availW / (maxX - minX), availH / (maxY - minY))));
    // Centre the focus person horizontally in the free area, not the whole box.
    // Centre the whole tree when it fits; once it is wider than the space,
    // keep the person in focus centred instead and let the edges run off.
    const fits = (maxX - minX) * k <= availW;
    const anchorX = fits ? (minX + maxX) / 2 : (current.get(focusId)?.x ?? 0);
    return {
      k,
      x: padX + availW / 2 - anchorX * k,
      y: padY + availH / 2 - ((minY + maxY) / 2) * k,
    };
  }

  function centre(instant = false) {
    const target = fitView();
    if (instant || reduced) { view = target; applyView(); return; }
    const from = { ...view }, t0 = performance.now();
    (function step(now) {
      const t = Math.min(1, (now - t0) / 520);
      const e = 1 - Math.pow(1 - t, 3);
      view = {
        x: from.x + (target.x - from.x) * e,
        y: from.y + (target.y - from.y) * e,
        k: from.k + (target.k - from.k) * e,
      };
      applyView();
      if (t < 1) requestAnimationFrame(step);
    })(t0);
  }

  let drag = null;
  /* Pinch to zoom. The document sets maximum-scale=1 and the stage sets
     touch-action:none, so the browser's own pinch is unavailable here — which
     left a phone with no way to zoom at all except two 32px buttons. Track the
     pointers ourselves and scale about the midpoint between the fingers. */
  const pointers = new Map();
  let pinch = null;

  const spread = () => {
    const [a, b] = [...pointers.values()];
    return {
      d: Math.hypot(a.x - b.x, a.y - b.y),
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
    };
  };

  svg.addEventListener('pointerdown', e => {
    if (e.target.closest('.node')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Capture is an optimisation, not a requirement: it throws if the pointer
    // is already gone, and letting that escape would abort the gesture setup
    // below and leave pinch dead.
    try { svg.setPointerCapture(e.pointerId); } catch {}
    if (pointers.size === 2) {
      drag = null;
      svg.classList.remove('dragging');
      const s = spread();
      pinch = { d0: s.d, k0: view.k, mx: s.mx, my: s.my };
    } else if (pointers.size === 1) {
      drag = { x: e.clientX - view.x, y: e.clientY - view.y };
      svg.classList.add('dragging');
    }
  });

  svg.addEventListener('pointermove', e => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const s = spread();
      if (!s.d || !pinch.d0) return;
      const k = Math.min(2.6, Math.max(0.18, pinch.k0 * (s.d / pinch.d0)));
      const r = svg.getBoundingClientRect();
      const ax = pinch.mx - r.left, ay = pinch.my - r.top;
      // Keep the point between the fingers fixed on screen as the scale moves.
      view.x = ax - (ax - view.x) * (k / view.k);
      view.y = ay - (ay - view.y) * (k / view.k);
      view.k = k;
      applyView();
      return;
    }
    if (!drag) return;
    view.x = e.clientX - drag.x; view.y = e.clientY - drag.y; applyView();
  });

  const endDrag = e => {
    if (e && pointers.has(e.pointerId)) pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) { drag = null; svg.classList.remove('dragging'); }
  };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const k = Math.min(2.2, Math.max(0.28, view.k * (e.deltaY < 0 ? 1.12 : 0.89)));
    view.x = mx - (mx - view.x) * (k / view.k);
    view.y = my - (my - view.y) * (k / view.k);
    view.k = k; applyView();
  }, { passive: false });

  const zoomBy = f => {
    const r = svg.getBoundingClientRect(), mx = r.width / 2, my = r.height / 2;
    const k = Math.min(2.2, Math.max(0.28, view.k * f));
    view.x = mx - (mx - view.x) * (k / view.k);
    view.y = my - (my - view.y) * (k / view.k);
    view.k = k; applyView();
  };
  $('#zoom-in').onclick = () => zoomBy(1.2);
  $('#zoom-out').onclick = () => zoomBy(0.83);
  $('#zoom-fit').onclick = () => centre();

  /* ───── detail panel ───── */
  $('#panel-close').onclick = () => { panel.hidden = true; centre(); };

  const esc = s => String(s).replace(/[&<>"]/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function chipRow(ids) {
    const seen = new Set();
    return [...ids].filter(i => people.has(i) && !seen.has(i) && seen.add(i))
      .map(i => {
        const q = people.get(i);
        return `<button class="chip" data-go="${i}">${esc(shortName(q))}` +
               (q.b?.y ? `<span class="cy">${q.b.y}</span>` : '') + `</button>`;
      }).join('');
  }

  /* Where a fact came from, in a sentence rather than a rating. QUAY is a
     number between 0 and 3 in the file; nobody outside genealogy knows that,
     so it becomes the difference between "from" and "not verified". */
  function provenance(e) {
    if (!e?.s?.length) return '';
    return e.s.map(c => {
      const q = c.q ?? 3;
      const lead = q >= 3 ? 'From'
                 : q === 2 ? 'From'
                 : 'Unverified —';
      const tail = q === 2 ? ', which does not entirely agree' : '';
      return `<div class="p-cite"><span class="p-cite-mark">&#9670;</span>` +
             `<span>${esc(lead)} ${esc(c.t)}${esc(tail)}.` +
             (c.g ? `<span class="p-cite-detail">${esc(c.g)}</span>` : '') +
             `</span></div>`;
    }).join('');
  }

  // How many of this person's great-grandparents the file has never found.
  function missingGreats(id) {
    let slots = [id];
    for (let g = 0; g < 3; g++) {
      const next = [];
      for (const x of slots) {
        const par = [...new Set(people.get(x)?.parents || [])];
        next.push(par[0], par[1]);                 // two slots per person, always
      }
      slots = next;
    }
    const found = slots.filter(x => x !== undefined).length;
    return { found, total: 8 };
  }

  function showPanel(id) {
    const p = people.get(id); if (!p) return;
    currentPanelId = id;
    const colour = colourOf(p);
    const ev = (label, e, fallback = '') => {
      if (!e) return fallback ? `<div class="p-row"><span class="k">${label}</span>` +
        `<span class="p-unknown">${esc(fallback)}</span></div>` : '';
      // A bare DEAT asserts the death and dates nothing. Say exactly that.
      const value = e.d || e.y || '';
      const body = value ? esc(value) : `<span class="p-unknown">date not recorded</span>`;
      return `<div class="p-row"><span class="k">${label}</span><span>${body}` +
        (e.p ? `<span class="p-place">${esc(e.p)}</span>` : '') +
        provenance(e) + `</span></div>`;
    };

    const parts = [];
    parts.push(`<div class="p-mono" style="border-color:${colour};color:${colour}" data-face="${id}">` +
               `<span>${esc(initials(p))}</span></div>`);
    parts.push(`<div class="p-name">${esc(p.n)}</div>`);
    const life = yearsOf(p);
    parts.push(`<div class="p-life">${esc(life || (p.dead ? 'dates unknown' : 'living'))}` +
      (ageOf(p) !== null ? ` &middot; ${ageOf(p)} years` : '') + `</div>`);

    /* ── where the reader fits ──
       First thing after the name, because it is the question they came with. */
    const rel = relationshipTo(youId, id);
    if (youId !== null && people.has(youId)) {
      if (rel && rel.kind !== 'self') {
        const chain = rel.chain.length <= 7
          ? `<div class="p-chain">` + rel.chain.map((x, k) =>
              `<span class="p-chain-step${k === 0 ? ' is-you' : ''}" data-go="${x}">` +
              `${k === 0 ? 'you' : esc(shortName(people.get(x)))}</span>`).join('<i>&rarr;</i>') +
            `</div>` : '';
        parts.push(`<div class="p-rel"><span class="p-rel-word">${esc(rel.text)}</span>${chain}</div>`);
      } else if (rel?.kind === 'self') {
        parts.push(`<div class="p-rel is-self"><span class="p-rel-word">this is you</span></div>`);
      } else {
        parts.push(`<div class="p-rel is-none"><span class="p-rel-word">no recorded connection to you</span>` +
          `<div class="p-chain-note">The file does not link your line to theirs &mdash; yet.</div></div>`);
      }
    }

    const events = ev('Born', p.b, p.dead || p.b ? '' : 'no birth record') +
      ev('Died', p.d, p.dead ? '' : '') + ev('Buried', p.u) +
      (p.o ? `<div class="p-row"><span class="k">Work</span><span>${esc(p.o)}</span></div>` : '') +
      provenance({ s: p.src });
    if (events) parts.push(`<div class="p-sec"><h3>Life</h3>${events}</div>`);

    if (p.alt?.length) parts.push(`<div class="p-sec"><h3>Records disagree</h3>` +
      p.alt.map(a => `<div class="p-alt">${esc(a)}</div>`).join('') + `</div>`);

    /* ── the story, before the chip rows ──
       44 people in this file carry a note and they are the best writing in it.
       Burying them under four rows of chips was hiding the point. */
    if (p.no?.length) parts.push(`<div class="p-sec"><h3>Their story</h3>` +
      p.no.map(n => `<p class="p-note">${esc(n)}</p>`).join('') + `</div>`);

    const par = [...new Set(p.parents)], sp = [...new Set(p.spouses)], kd = [...new Set(p.kids)];
    if (par.length) parts.push(`<div class="p-sec"><h3>Parents</h3><div class="p-people">${chipRow(par)}</div></div>`);

    /* ── marriages, with the date the file has always held ── */
    if (sp.length) {
      const rows = sp.map(s => {
        const q = people.get(s); if (!q) return '';
        const m = marriages.get(pairKey(id, s));
        const when = m?.ev ? (m.ev.d || m.ev.y || '') : '';
        return `<div class="p-marr">` +
          `<button class="chip" data-go="${s}">${esc(shortName(q))}` +
            (q.b?.y ? `<span class="cy">${q.b.y}</span>` : '') + `</button>` +
          (when ? `<div class="p-marr-when">Married ${esc(when)}` +
                  (m.divorced ? ` &middot; later divorced` : '') + `</div>` : '') +
          (m?.ev?.p ? `<div class="p-place">${esc(m.ev.p)}</div>` : '') +
          (!when && m?.divorced ? `<div class="p-marr-when">Divorced</div>` : '') +
          provenance(m?.ev) + `</div>`;
      }).join('');
      parts.push(`<div class="p-sec"><h3>Married</h3>${rows}</div>`);
    }

    if (kd.length)  parts.push(`<div class="p-sec"><h3>Children · ${kd.length}</h3><div class="p-people">${chipRow(kd)}</div></div>`);

    const sibs = new Set();
    for (const parent of par) for (const s of people.get(parent)?.kids || []) if (s !== id) sibs.add(s);
    if (sibs.size) parts.push(`<div class="p-sec"><h3>Siblings · ${sibs.size}</h3><div class="p-people">${chipRow(sibs)}</div></div>`);

    /* ── what nobody has found ──
       A gap stated plainly is an invitation; a blank space is just a blank. */
    const gaps = [];
    const they = p.x === 'M' ? 'his' : p.x === 'F' ? 'her' : 'their';
    if (!par.length) gaps.push(`Nobody has found ${they} parents.`);
    else {
      const { found, total } = missingGreats(id);
      const lost = total - found;
      if (lost === total) gaps.push(`None of ${they} ${total} great-grandparents have been found.`);
      else if (lost) gaps.push(
        `${lost} of ${they} ${total} great-grandparents ` +
        `${lost === 1 ? 'has' : 'have'} never been found.`);
    }
    if (p.dead && !p.d?.y) gaps.push(`The file records that ${they === 'their' ? 'they' : they === 'his' ? 'he' : 'she'} died, but not when.`);
    if (gaps.length) parts.push(`<div class="p-sec p-gaps"><h3>Still unknown</h3>` +
      gaps.map(t => `<p class="p-gap">${esc(t)}</p>`).join('') + `</div>`);

    /* ── the research log, finally attached to the people it is about ──
       The worklist is the best writing in this project and it lived behind a
       nav link, so a reader looking at Johann Friedrich Fandry had no way to
       learn that his death date is the one open conflict in the file. */
    if (p.rs?.length) {
      const seenSec = new Set();
      parts.push(`<div class="p-sec p-research">` +
        `<h3>In the research log &middot; ${p.rs.length}</h3>` +
        p.rs.map(e => {
          const context = e.c && !seenSec.has(e.c) && seenSec.add(e.c)
            ? `<span class="p-res-sec">${esc(e.c)}</span>` : '';
          return `<a class="p-res" href="/research/#${encodeURIComponent(e.a)}">` +
                 `<span class="p-res-mark">${e.k === 'task' ? '?' : '&#10003;'}</span>` +
                 `<span><span class="p-res-title">${esc(e.t)}</span>${context}</span></a>`;
        }).join('') + `</div>`);
    }

    panelBody.innerHTML = parts.join('');
    if (hasPhoto(id)) {
      const slotEl = panelBody.querySelector('[data-face]');
      Promise.resolve(loadPhoto(id)).then(url => {
        if (!url || !slotEl.isConnected) return;
        slotEl.classList.add('has-face');
        slotEl.style.backgroundImage = `url("${url}")`;
      });
    }
    const wasHidden = panel.hidden;
    panel.hidden = false;
    panel.scrollTop = 0;
    if (wasHidden) centre();
  }
  panelBody.addEventListener('click', e => {
    const b = e.target.closest('[data-go]');
    if (b) goTo(+b.dataset.go);
  });

  /* ───── search ───── */
  const search = $('#search'), results = $('#results');
  const index = DATA.people.map(p => ({ i: p.i, t: (p.n + ' ' + (p.b?.y || '')).toLowerCase(), p }));
  let cursor = -1;

  /* Match every word, anywhere, rather than one unbroken run of characters.
     Most people in this file carry a middle name, so a contiguous search for
     "Margaret Kostka" could never find "Margaret Mary Kostka" — and the hits
     came back in file order, which put Thomas Ervin Fandre above the Ervin
     Fandre you asked for. Rank instead: whole name first, then a word that
     starts with what you typed, then the rest. */
  function scoreHit(r, q, words) {
    if (r.t.startsWith(q)) return 0;
    if (r.t.includes(q)) return 1;
    const starts = words.filter(w => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(r.t)).length;
    return starts === words.length ? 2 : 3;
  }

  function runSearch() {
    const q = search.value.trim().toLowerCase();
    if (q.length < 2) { results.hidden = true; return; }
    const words = q.split(/\s+/).filter(Boolean);
    const hits = index
      .filter(r => words.every(w => r.t.includes(w)))
      .map(r => ({ r, s: scoreHit(r, q, words) }))
      .sort((a, b) => a.s - b.s)
      .slice(0, 40)
      .map(x => x.r);
    cursor = -1;
    if (!hits.length) {
      results.innerHTML = `<div class="results-empty">nobody by that name</div>`;
    } else {
      results.innerHTML = hits.map(h => {
        const name = h.p.n;
        const at = name.toLowerCase().indexOf(q);
        const marked = at < 0 ? esc(name)
          : esc(name.slice(0, at)) + '<mark>' + esc(name.slice(at, at + q.length)) + '</mark>' + esc(name.slice(at + q.length));
        return `<button class="result" data-go="${h.i}" role="option">` +
               `<span class="rdot"${hasPhoto(h.i) ? ' data-face="' + h.i + '"' : ''}` +
               ` style="background:${colourOf(h.p)}22;color:${colourOf(h.p)}">` +
               `${esc(initials(h.p))}</span>` +
               `<span class="rn">${marked}</span><span class="ry">${esc(yearsOf(h.p))}</span></button>`;
      }).join('');
    }
    results.hidden = false;
    for (const dot of results.querySelectorAll('[data-face]')) {
      const who = +dot.dataset.face;
      Promise.resolve(loadPhoto(who)).then(url => {
        if (!url || !dot.isConnected) return;
        dot.classList.add('has-face');
        dot.style.backgroundImage = `url("${url}")`;
      });
    }
  }
  search.addEventListener('input', runSearch);
  search.addEventListener('focus', runSearch);
  results.addEventListener('click', e => {
    const b = e.target.closest('[data-go]');
    if (!b) return;
    goTo(+b.dataset.go);
    results.hidden = true; search.value = ''; search.blur();
  });
  search.addEventListener('keydown', e => {
    const items = [...results.querySelectorAll('.result')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      cursor = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((it, n) => it.setAttribute('aria-selected', n === cursor));
      items[cursor].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && items.length) {
      // Enter used to do nothing unless you had arrowed down first, so typing
      // a full name and pressing return looked broken. Take the top hit.
      e.preventDefault(); items[cursor >= 0 ? cursor : 0].click();
    } else if (e.key === 'Escape') { results.hidden = true; search.blur(); }
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.search-wrap')) results.hidden = true;
  });

  /* ───── "who are you" ─────────────────────────────────────────────────
     The reader names themselves once. Everything downstream — the whole
     relationship line in the panel — hangs off this one id. */
  const whoami = $('#whoami'), whoQ = $('#whoami-q'), whoR = $('#whoami-results');
  const ASKED_KEY = 'fandre.tree.asked';

  // What makes one of 86 Fandres tell apart from the next: years, and parents.
  function whoHint(p) {
    const par = [...new Set(p.parents)].map(x => people.get(x)).filter(Boolean);
    if (par.length) {
      const word = p.x === 'M' ? 'son' : p.x === 'F' ? 'daughter' : 'child';
      return `${word} of ${par.map(q => shortName(q)).join(' and ')}`;
    }
    const kids = new Set(p.kids).size;
    if (kids) return `${kids} ${kids === 1 ? 'child' : 'children'} in the tree`;
    return p.s ? `${p.s} line` : '';
  }

  function renderWho() {
    const q = whoQ.value.trim().toLowerCase();
    if (q.length < 2) {
      whoR.innerHTML = `<p class="whoami-empty">Start typing your name.</p>`;
      return;
    }
    const words = q.split(/\s+/).filter(Boolean);
    const hits = index
      .filter(r => words.every(w => r.t.includes(w)))
      .map(r => ({ r, s: scoreHit(r, q, words) }))
      .sort((a, b) => a.s - b.s)
      .slice(0, 24)
      .map(x => x.r);
    whoR.innerHTML = hits.length ? hits.map(h => {
      const p = h.p;
      return `<button class="whoami-hit" data-you="${h.i}" role="option">` +
        `<span class="rdot" style="background:${colourOf(p)}22;color:${colourOf(p)}">` +
        `${esc(initials(p))}</span>` +
        `<span class="whoami-hit-main"><span class="whoami-hit-name">${esc(p.n)}</span>` +
        `<span class="whoami-hit-sub">${esc(whoHint(p))}</span></span>` +
        `<span class="whoami-hit-yr">${esc(yearsOf(p))}</span></button>`;
    }).join('') : `<p class="whoami-empty">Nobody by that name in the tree.</p>`;
  }

  function openWho() {
    whoami.hidden = false;
    whoQ.value = '';
    renderWho();
    $('#whoami-clear').hidden = youId === null;
    try { localStorage.setItem(ASKED_KEY, '1'); } catch {}
    setTimeout(() => whoQ.focus(), 60);
  }
  function closeWho() { whoami.hidden = true; }

  whoQ.addEventListener('input', renderWho);
  whoQ.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); closeWho(); }
    if (e.key === 'Enter') {
      e.preventDefault();
      whoR.querySelector('[data-you]')?.click();
    }
  });
  whoR.addEventListener('click', e => {
    const b = e.target.closest('[data-you]');
    if (!b) return;
    const id = +b.dataset.you;
    setYou(id);
    closeWho();
    goTo(id);
  });
  $('#btn-you').onclick = openWho;
  $('#whoami-close').onclick = closeWho;
  $('#whoami-skip').onclick = closeWho;
  $('#whoami-clear').onclick = () => { setYou(null); closeWho(); };
  whoami.addEventListener('click', e => { if (e.target === whoami) closeWho(); });

  /* ───── legend ───── */
  function updateLegend(nodes) {
    const seen = new Map();
    for (const n of nodes.values()) {
      const s = n.p.s;
      if (s && branchColour.has(s)) seen.set(s, branchColour.get(s));
    }
    $('#legend').innerHTML = [...seen].slice(0, 8)
      .map(([s, c]) => `<span><i style="background:${c}"></i>${esc(s)}</span>`).join('');
  }

  /* ───── walk the line ───── */
  const journeyBtn = $('#btn-journey');
  let walking = false;
  journeyBtn.onclick = async () => {
    if (walking) return;
    walking = true; journeyBtn.disabled = true;
    panel.hidden = true;

    // Follow whichever parent reaches furthest back.
    const depth = new Map();
    const deepest = (id, seen = new Set()) => {
      if (depth.has(id)) return depth.get(id);
      if (seen.has(id)) return 0;
      seen.add(id);
      const d = 1 + Math.max(0, ...[...new Set(people.get(id).parents)].map(v => deepest(v, new Set(seen))));
      depth.set(id, d);
      return d;
    };
    const path = [focusId];
    let node = focusId;
    for (let step = 0; step < 12; step++) {
      const par = [...new Set(people.get(node).parents)];
      if (!par.length) break;
      node = par.reduce((best, v) => deepest(v) > deepest(best) ? v : best, par[0]);
      path.push(node);
    }
    // End on the last real person; the line above them is placeholders.
    const isPlaceholder = id => /<private>|^unknown|^(mother|father) of/i.test(people.get(id).n);
    while (path.length > 1 && isPlaceholder(path[path.length - 1])) path.pop();

    for (const id of path) {
      goTo(id, { panel: false });
      await new Promise(r => setTimeout(r, reduced ? 0 : 1150));
    }
    showPanel(path[path.length - 1]);
    walking = false; journeyBtn.disabled = false;
  };

  /* ───── chrome ───── */
  $('#btn-home').onclick = () => goTo(DATA.root);
  $('#btn-help').onclick = () => { $('#help').hidden = false; };
  $('#help-close').onclick = () => { $('#help').hidden = true; };
  $('#help').addEventListener('click', e => { if (e.target.id === 'help') $('#help').hidden = true; });

  addEventListener('keydown', e => {
    if (e.target.matches('input')) return;
    if (e.key === '/') { e.preventDefault(); search.focus(); }
    else if (e.key === 'Escape') { panel.hidden = true; $('#help').hidden = true; }
    else if (e.key === 'ArrowUp') {
      const par = [...new Set(people.get(focusId).parents)];
      if (par.length) { e.preventDefault(); goTo(par[0]); }
    } else if (e.key === 'ArrowDown') {
      const kd = [...new Set(people.get(focusId).kids)];
      if (kd.length) { e.preventDefault(); goTo(kd[0]); }
    }
  });
  // A window resize is not the only way the stage changes size: loading in a
  // background tab or a hidden pane reports a zero-height viewport, so the
  // first fit is computed from nothing. Re-fit whenever the box actually changes.
  let lastW = 0, lastH = 0;
  new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (!width || !height) return;
    if (Math.abs(width - lastW) < 2 && Math.abs(height - lastH) < 2) return;
    const first = !lastW;
    lastW = width; lastH = height;
    centre(first);
  }).observe($('#stage'));

  /* ───── alternate views ─────────────────────────────────────────────────
     views.js draws the fan, timeline and cosmos. It gets a narrow context —
     the already-decrypted people and a few formatters — and never touches the
     passphrase or the network. Optional: if the file fails to load the tree
     still works, it just has one view. */
  const focusListeners = [];
  window.FandreViews?.init({
    people, fams, DATA,
    colourOf, yearsOf, ageOf, initials, shortName,
    showPanel,
    focusId: () => focusId,
    setFocus: id => { render(id); centre(); },
    onFocus: fn => focusListeners.push(fn),
  });
  // render() is the single place focus changes, so announce it from there.
  const baseRender = render;
  render = function (rootId, animate) {
    const out = baseRender(rootId, animate);
    for (const fn of focusListeners) fn(rootId);
    return out;
  };

  /* ───── go ───── */
  search.placeholder = `Search ${DATA.counts.people.toLocaleString()} people…`;
  updateYouButton();

  /* The research page links back here by name — /tree/?who=Gustav+H.+Fandre.
     By name rather than by id, because the numeric ids are export order and
     move whenever the GEDCOM is re-exported. */
  function fromQuery() {
    const asked = new URLSearchParams(location.search).get('who');
    if (!asked) return null;
    const want = asked.trim().toLowerCase();
    let loose = null;
    for (const p of people.values()) {
      const name = (p.n || '').toLowerCase();
      if (name === want) return p.i;
      if (loose === null && name.includes(want)) loose = p.i;
    }
    return loose;
  }

  // Open on whoever the link asked for, else the reader if they have said
  // who they are, else whoever the file starts with — the old behaviour.
  const asked = fromQuery();
  const start = asked !== null ? asked
              : youId !== null && people.has(youId) ? youId
              : DATA.root;
  render(start, false);
  // The panel is the only surface with a name, dates and a story on it. It
  // used to be suppressed below 720px, so a phone's first screen was six
  // unlabelled cards; it is a bottom sheet there and fitView allows for it.
  showPanel(start);
  centre(true);
  setTimeout(() => { render(start, true); centre(); }, 120);
  setTimeout(() => $('#hint')?.classList.add('gone'), 9000);

  // First visit, nobody named yet: ask once. Never ask again after that,
  // whether they answered or not — and never over the top of a person the
  // reader followed a link to see.
  let alreadyAsked = false;
  try { alreadyAsked = !!localStorage.getItem(ASKED_KEY); } catch {}
  if (youId === null && !alreadyAsked && asked === null) setTimeout(openWho, 900);
}
