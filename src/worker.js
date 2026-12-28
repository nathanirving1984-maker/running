// API for the running log. Everything except /api/status, /api/setup and
// /api/login needs a signed-in session. Data lives in D1 (see schema.sql).
const KINDS = ['easy', 'long', 'tempo', 'intervals', 'race'];
const BUILDS = ['lean', 'average', 'muscular', 'heavier'];
const SESSION_DAYS = 180, MAX_FAILS = 8, LOCK_MS = 15 * 60e3, ROUNDS = 50000;

class Bad extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
});
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function hashPass(pass, salt) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: ROUNDS }, key, 256));
}
function same(a, b) { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

const num = (v, name, min, max) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Bad(`${name} must be between ${min} and ${max}.`);
  return v;
};
const date = v => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) throw new Bad('Pick a valid date.');
  const d = new Date(v + 'T00:00:00Z');
  if (isNaN(d) || d.toISOString().slice(0, 10) !== v) throw new Bad('Pick a valid date.');
  return v;
};
const oneOf = (v, list, name) => { if (!list.includes(v)) throw new Bad(`Pick a valid ${name}.`); return v; };
const text = v => String(v ?? '').slice(0, 1000);
const id = v => { if (typeof v !== 'string' || !/^[\w-]{8,64}$/.test(v)) throw new Bad('Bad id.'); return v; };
const passcode = v => { if (typeof v !== 'string' || v.length < 6 || v.length > 100) throw new Bad('Use a passcode of at least 6 characters.'); return v; };

const cookie = (token, age) => `run_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
const readToken = req => (req.headers.get('cookie') || '').match(/(?:^|;\s*)run_session=([a-f0-9]{64})/)?.[1];

async function startSession(db) {
  const token = random(32), now = Date.now();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires < ?').bind(now),
    db.prepare('INSERT INTO sessions VALUES (?, ?)').bind(await sha(token), now + SESSION_DAYS * 864e5),
  ]);
  return json({ ok: true }, 200, { 'set-cookie': cookie(token, SESSION_DAYS * 86400) });
}
async function checkPass(db, pass) {
  const now = Date.now();
  // Count the attempt before checking it, so parallel guesses can't slip through.
  const row = await db.prepare(`UPDATE auth SET
      locked_until = CASE WHEN locked_until <= ?1 AND fails + 1 >= ?2 THEN ?3 ELSE locked_until END,
      fails = CASE WHEN locked_until > ?1 THEN fails WHEN fails + 1 >= ?2 THEN 0 ELSE fails + 1 END
    WHERE id = 1 AND locked_until <= ?1 RETURNING salt, hash`).bind(now, MAX_FAILS, now + LOCK_MS).first();
  if (!row) throw new Bad('Too many tries. Wait 15 minutes, then try again.', 429);
  if (!same(await hashPass(String(pass ?? '').slice(0, 100), row.salt), row.hash)) throw new Bad('That passcode doesn’t match.', 403);
  await db.prepare('UPDATE auth SET fails = 0, locked_until = 0 WHERE id = 1').run();
}

async function route(req, env) {
  const db = env.DB, { pathname } = new URL(req.url);
  const [, , what, key] = pathname.split('/');
  const at = `${req.method} ${what}`;
  let body = {};
  if (req.method !== 'GET') {
    if (!(req.headers.get('content-type') || '').startsWith('application/json')) throw new Bad('Send JSON.', 415);
    body = await req.json().catch(() => { throw new Bad('Send valid JSON.'); });
    if (!body || typeof body !== 'object') throw new Bad('Send valid JSON.');
  }
  const token = readToken(req);
  const tokenHash = token && await sha(token);
  const authed = !!tokenHash && !!await db.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND expires > ?').bind(tokenHash, Date.now()).first();

  if (at === 'GET status') return json({ setup: !!await db.prepare('SELECT 1 FROM auth WHERE id = 1').first(), authed });
  if (at === 'POST setup') {
    const salt = random(16), hash = await hashPass(passcode(body.passcode), salt);
    const r = await db.prepare('INSERT OR IGNORE INTO auth (id, salt, hash) VALUES (1, ?, ?)').bind(salt, hash).run();
    if (!r.meta.changes) throw new Bad('A passcode is already set. Sign in with it.', 409);
    return startSession(db);
  }
  if (at === 'POST login') { await checkPass(db, body.passcode); return startSession(db); }

  if (!authed) throw new Bad('Sign in to continue.', 401);

  switch (at) {
    case 'POST logout':
      await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
      return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
    case 'POST passcode': {
      const next = passcode(body.next);
      await checkPass(db, body.current);
      const salt = random(16);
      await db.batch([
        db.prepare('UPDATE auth SET salt = ?, hash = ? WHERE id = 1').bind(salt, await hashPass(next, salt)),
        db.prepare('DELETE FROM sessions WHERE token_hash != ?').bind(tokenHash),
      ]);
      return json({ ok: true });
    }
    case 'GET data': {
      const [runs, plans, weights, profile] = await db.batch([
        db.prepare('SELECT * FROM runs ORDER BY date DESC, rowid DESC'), db.prepare('SELECT * FROM plans ORDER BY date'),
        db.prepare('SELECT * FROM weights ORDER BY date'), db.prepare('SELECT sex, build, body_fat, weekly_goal FROM profile WHERE id = 1'),
      ]);
      return json({ runs: runs.results, plans: plans.results, weights: weights.results, profile: profile.results[0] || {} });
    }
    case 'PUT runs': {
      const r = { id: id(key), date: date(body.date), miles: num(body.miles, 'Miles', 0.01, 200), seconds: Math.round(num(body.seconds, 'Time (seconds)', 1, 172800)),
        climb_ft: num(body.climb_ft ?? 0, 'Climb', 0, 30000), kind: oneOf(body.kind, KINDS, 'run type'), notes: text(body.notes) };
      await db.prepare(`INSERT INTO runs (id, date, miles, seconds, climb_ft, kind, notes) VALUES (?1,?2,?3,?4,?5,?6,?7)
        ON CONFLICT(id) DO UPDATE SET date=?2, miles=?3, seconds=?4, climb_ft=?5, kind=?6, notes=?7`).bind(...Object.values(r)).run();
      return json(r);
    }
    case 'DELETE runs':
      await db.prepare('DELETE FROM runs WHERE id = ?').bind(id(key)).run(); return json({ ok: true });
    case 'PUT plans': {
      if (!Array.isArray(body.plans) || !body.plans.length || body.plans.length > 52) throw new Bad('Plan between 1 and 52 runs at a time.');
      const rows = body.plans.map(p => ({ id: id(p?.id), date: date(p.date), miles: num(p.miles, 'Miles', 0.01, 200), kind: oneOf(p.kind, KINDS, 'run type'), notes: text(p.notes), series: p.series ? id(p.series) : null }));
      await db.batch(rows.map(r => db.prepare(`INSERT INTO plans (id, date, miles, kind, notes, series) VALUES (?1,?2,?3,?4,?5,?6)
        ON CONFLICT(id) DO UPDATE SET date=?2, miles=?3, kind=?4, notes=?5, series=?6`).bind(...Object.values(r))));
      return json({ plans: rows });
    }
    case 'DELETE plans':
      if (body.series) await db.prepare('DELETE FROM plans WHERE series = ? AND date >= ?').bind(id(body.series), date(body.from)).run();
      else await db.prepare('DELETE FROM plans WHERE id = ?').bind(id(key)).run();
      return json({ ok: true });
    case 'PUT weights': {
      const w = { date: date(key), lb: num(body.lb, 'Weight', 50, 800) };
      await db.prepare('INSERT INTO weights VALUES (?1, ?2) ON CONFLICT(date) DO UPDATE SET lb = ?2').bind(w.date, w.lb).run();
      return json(w);
    }
    case 'DELETE weights':
      await db.prepare('DELETE FROM weights WHERE date = ?').bind(date(key)).run(); return json({ ok: true });
    case 'PUT profile': {
      const p = { sex: oneOf(body.sex, ['male', 'female'], 'sex'), build: oneOf(body.build, BUILDS, 'build'),
        body_fat: body.body_fat == null ? null : num(body.body_fat, 'Body fat %', 3, 65),
        weekly_goal: body.weekly_goal == null ? null : num(body.weekly_goal, 'Weekly goal', 1, 300) };
      await db.prepare(`INSERT INTO profile (id, sex, build, body_fat, weekly_goal) VALUES (1,?1,?2,?3,?4)
        ON CONFLICT(id) DO UPDATE SET sex=?1, build=?2, body_fat=?3, weekly_goal=?4`).bind(...Object.values(p)).run();
      return json(p);
    }
  }
  throw new Bad('Not found.', 404);
}

export default {
  async fetch(req, env) {
    try { return await route(req, env); }
    catch (e) {
      if (e instanceof Bad) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'The server hit a problem. Try again in a moment.' }, 500);
    }
  },
};
