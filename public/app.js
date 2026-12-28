import { calories, weightOn } from './calc.js';

const $ = (s, el = document) => el.querySelector(s);
const view = $('#view'), nav = $('#nav'), dock = $('#dock'), sheet = $('#sheet'), toastEl = $('#toast');
const KINDS = { easy: 'Easy', long: 'Long', tempo: 'Tempo', intervals: 'Intervals', race: 'Race' };
const BUILDS = { lean: ['Lean', 'Slim, not much muscle or fat'], average: ['Average', 'Somewhere in the middle'], muscular: ['Muscular', 'You lift, and it shows'], heavier: ['Heavier', 'Carrying some extra weight'] };
let S = { runs: [], plans: [], weights: [], profile: {} };
let tab = 'week', weekStart, period = 'month', picked = null;

// ---------- helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const add = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const monday = s => add(s, -((day(s).getDay() + 6) % 7));
const fmt = (s, o) => day(s).toLocaleDateString('en-US', o);
const short = s => fmt(s, { month: 'short', day: 'numeric' });
const full = s => fmt(s, { weekday: 'long', month: 'short', day: 'numeric' });
const mi = n => (Math.round(n * 100) / 100).toLocaleString('en-US');
const mi1 = n => (Math.round(n * 10) / 10).toLocaleString('en-US');
const miles = n => `${mi(n)} ${mi(n) === '1' ? 'mile' : 'miles'}`;
const clock = t => { t = Math.round(t); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };
const pace = r => `${clock(r.seconds / r.miles)} per mile`;
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
const cal = r => calories(r, weightOn(r.date, S.weights), S.profile);
const about = c => (Math.round(c / 5) * 5).toLocaleString('en-US');
const uid = () => crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
const latestWeight = () => S.weights.at(-1)?.lb ?? null;
// Seconds per mile over the last 10 runs; 10:00 until there are any.
const usualPace = () => { const r = S.runs.slice(0, 10); return r.length ? sum(r, x => x.seconds) / sum(r, x => x.miles) : 600; };
const sortAll = () => { S.runs.sort((a, b) => b.date.localeCompare(a.date)); S.plans.sort((a, b) => a.date.localeCompare(b.date)); S.weights.sort((a, b) => a.date.localeCompare(b.date)); };
const upsert = (list, x, k = 'id') => { const i = list.findIndex(y => y[k] === x[k]); i < 0 ? list.unshift(x) : list[i] = x; };

let toastTimer;
function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('on'), 2600); }

async function api(method, path, body) {
  let res;
  try { res = await fetch('/api/' + path, method === 'GET' ? {} : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }); }
  catch { throw new Error('No connection. Nothing was saved; try again when you’re back online.'); }
  const data = await res.json().catch(() => ({ error: 'The server sent something unexpected. Try again.' }));
  if (res.status === 401) { if (sheet.open) sheet.close(); gate(true); }
  if (!res.ok || data.error) throw new Error(data.error || 'That didn’t work. Try again.');
  return data;
}
// Runs a form's save once, showing any error inside the form.
function onSubmit(form, fn) {
  form.addEventListener('input', () => { $('.err', form).textContent = ''; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('button[type=submit]', form), err = $('.err', form);
    err.textContent = ''; btn.disabled = true;
    try { await fn(new FormData(form)); } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
  });
}
function openSheet(title, html) {
  sheet.innerHTML = `<div class="sheethead"><h2 id="sheet-title">${esc(title)}</h2><button class="step" data-act="close" aria-label="Close">×</button></div>${html}`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
const done = msg => { sheet.close(); render(); toast(msg); };

// ---------- sign in ----------
function gate(isSetup) {
  dock.hidden = true;
  view.innerHTML = `<div class="gate"><h1>${isSetup ? 'Your running log' : 'Set up your running log'}</h1>
    <p>${isSetup ? 'Enter your passcode to open it.' : 'Choose a passcode. You’ll need it on any new phone or browser, so pick one you’ll remember.'}</p>
    <form><label>Passcode<input name="passcode" type="password" required minlength="6" autocomplete="${isSetup ? 'current' : 'new'}-password"></label>
    ${isSetup ? '' : '<label>Type it again<input name="again" type="password" required autocomplete="new-password"></label>'}
    <p class="err" role="alert"></p><button class="btn" type="submit">${isSetup ? 'Open my log' : 'Set passcode'}</button></form></div>`;
  onSubmit($('form', view), async f => {
    if (!isSetup && f.get('passcode') !== f.get('again')) throw new Error('Those two don’t match.');
    await api('POST', isSetup ? 'login' : 'setup', { passcode: f.get('passcode') });
    await load();
  });
}
async function load() { S = await api('GET', 'data'); sortAll(); weekStart = monday(today()); dock.hidden = false; render(); }

// ---------- views ----------
function render() {
  for (const b of nav.querySelectorAll('[data-tab]')) b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  nav.style.setProperty('--i', ['week', 'progress', 'runs', 'you'].indexOf(tab));
  $('#today').innerHTML = todayStrip();
  view.innerHTML = { week: weekView, progress: progressView, runs: runsView, you: youView }[tab]();
  if (tab === 'you') bindYou();
}
const needsBody = () => !latestWeight() || !S.profile.build;
const bodyNotice = () => needsBody() ? `<div class="notice"><p>Add your weight and build to see calories for each run.</p><button class="btn" data-tab="you">Add weight and build</button></div>` : '';

const planCal = p => cal({ ...p, seconds: p.miles * usualPace() });
// The top half of the dock: what today holds, or the next planned run.
function todayStrip() {
  const t = today(), ran = S.runs.filter(r => r.date === t), plan = S.plans.filter(p => p.date === t), next = S.plans.find(p => p.date > t);
  const burn = (list, f) => { const c = sum(list, x => f(x) || 0); return c ? `about ${about(c)} calories` : ''; };
  let head, sub;
  if (ran.length) { head = `Today, ${miles(sum(ran, r => r.miles))} done`; sub = burn(ran, cal) || clock(sum(ran, r => r.seconds)); }
  else if (plan.length) { head = `Today, ${miles(sum(plan, p => p.miles))}`; sub = burn(plan, planCal) || `${KINDS[plan[0].kind]} run planned`; }
  else if (next) { head = 'No run today'; sub = `Next: ${mi(next.miles)} mi ${next.date < add(t, 7) ? fmt(next.date, { weekday: 'long' }) : short(next.date)}`; }
  else { head = 'No run today'; sub = 'Tap to plan one'; }
  return `<button class="what" ${ran.length || plan.length ? `data-day="${t}"` : next ? `data-day="${next.date}"` : 'data-act="plan"'}><b>${head}</b><span>${sub}</span></button><button class="log" data-act="log">Log run</button>`;
}

function weekView() {
  const days = Array.from({ length: 7 }, (_, i) => add(weekStart, i)), end = days[6], now = monday(today());
  const rows = days.map(d => { const r = S.runs.filter(x => x.date === d), p = S.plans.filter(x => x.date === d); return { d, r, p, ran: sum(r, x => x.miles), plan: sum(p, x => x.miles) }; });
  const ran = sum(rows, x => x.ran), planned = sum(rows, x => x.plan), goal = S.profile.weekly_goal, target = goal || planned;
  const burned = sum(rows.flatMap(x => x.r), r => cal(r) || 0);
  const ahead = rows.filter(x => x.d >= today() && !x.r.length).flatMap(x => x.p), toBurn = sum(ahead, p => planCal(p) || 0), left = sum(ahead, p => p.miles);
  const title = weekStart === now ? 'This week' : weekStart === add(now, 7) ? 'Next week' : weekStart === add(now, -7) ? 'Last week' : `${short(weekStart)} to ${short(end)}`;
  const under = goal ? `of ${mi(goal)} miles` : planned ? `of ${mi(planned)} planned` : mi1(ran) === '1' ? 'mile' : 'miles';
  const lap = target ? Math.min(100, ran / target * 100) : 0;
  const weeks = weeksBack(8, weekStart > now ? weekStart : now), top = Math.max(1, ...weeks.map(w => w.miles));
  const say = [
    burned ? `About <b>${about(burned)} calories</b> burned${weekStart === now ? ' so far' : ''}.` : '',
    left ? `${miles(left)} still planned${toBurn ? `, about ${about(toBurn)} calories` : ''}.` : '',
    !target ? 'Set a weekly goal under You, or plan a run, and the track fills in as you go.' : '',
  ].filter(Boolean).join(' ');
  const shape = c => `<rect x="35" y="25" width="320" height="176" rx="88" ${c}/>`;
  return `<div class="weekhead"><button class="step" data-act="prev" aria-label="Previous week">‹</button><h1>${title}</h1><button class="step" data-act="next" aria-label="Next week">›</button></div>
  <div class="oval"><svg viewBox="0 0 390 226" fill="none" aria-hidden="true">${shape('class="lane" stroke-width="46"')}${shape('stroke="#fff" stroke-width="18"')}${shape('class="lane" stroke-width="14"')}
    <rect x="13" y="3" width="364" height="220" rx="110" stroke="#fff" stroke-width="2"/><rect x="57" y="47" width="276" height="132" rx="66" stroke="#fff" stroke-width="2"/>
    ${lap ? `<path class="ran" d="M195 201H267A88 88 0 0 0 267 25H123A88 88 0 0 0 123 201H195" pathLength="100" stroke-width="14" stroke-dasharray="${lap.toFixed(2)} 200"/>` : ''}<path d="M195 178v46" stroke="#fff" stroke-width="4"/></svg>
    <div><span class="big">${mi1(ran)}</span><span class="soft">${under}</span></div></div>
  <div class="days">${rows.map(x => `<button class="${x.ran ? 'done' : x.plan ? 'plan' : ''}${x.d === today() ? ' now' : ''}" data-day="${x.d}" aria-label="${full(x.d)}: ${x.ran ? `ran ${miles(x.ran)}` : 'no run logged'}${x.plan ? `, ${miles(x.plan)} planned` : ''}"><span>${fmt(x.d, { weekday: 'short' })}</span><i>${x.ran ? mi1(x.ran) : x.plan ? mi1(x.plan) : ''}</i></button>`).join('')}</div>
  ${say ? `<p class="say">${say}</p>` : ''}${bodyNotice()}
  <p class="say"><button class="btn plain" data-act="plan">Plan a run</button></p>
  <section class="panel"><h2>Miles per week</h2><div class="weeks">${weeks.map(w => `<button data-goto="${w.w}"${w.w === weekStart ? ' aria-current="true"' : ''} aria-label="Week of ${short(w.w)}: ${miles(w.miles)}">${mi1(w.miles)}<i style="height:${w.miles / top * 84}%"></i></button>`).join('')}</div>
  <p class="ends"><span>${short(weeks[0].w)}</span><span>${weeks[7].w === now ? 'This week' : short(weeks[7].w)}</span></p></section>`;
}

const runItem = r => { const c = cal(r); return `<li><button class="item" data-run="${r.id}"><b>${miles(r.miles)}</b><span class="r">${clock(r.seconds)}</span><span class="soft small">${fmt(r.date, { weekday: 'short', month: 'short', day: 'numeric' })}, ${KINDS[r.kind].toLowerCase()}</span><span class="r soft small">${c ? `about ${about(c)} cal` : pace(r)}</span></button></li>`; };

function runsView() {
  if (!S.runs.length) return `<h1>Runs</h1><p class="soft" style="margin:1rem 0">No runs yet. Log your first one and it’ll show up here.</p><button class="btn" data-act="log">Log run</button>`;
  const months = Map.groupBy ? Map.groupBy(S.runs, r => r.date.slice(0, 7)) : S.runs.reduce((m, r) => { const k = r.date.slice(0, 7); m.has(k) ? m.get(k).push(r) : m.set(k, [r]); return m; }, new Map());
  return `<h1>Runs</h1>${[...months].map(([m, rs]) => `<div class="month"><h2>${fmt(m + '-01', { month: 'long', year: 'numeric' })}</h2><span class="soft">${miles(sum(rs, r => r.miles))}</span></div><ul class="list">${rs.map(runItem).join('')}</ul>`).join('')}`;
}

function weeksBack(n, now = monday(today())) {
  return Array.from({ length: n }, (_, i) => { const w = add(now, -7 * (n - 1 - i)), e = add(w, 6), r = S.runs.filter(x => x.date >= w && x.date <= e); return { w, e, n: r.length, miles: sum(r, x => x.miles), cal: sum(r, x => cal(x) || 0) }; });
}
function progressView() {
  if (!S.runs.length) return `<h1>Progress</h1><p class="soft" style="margin:1rem 0">Your weekly miles, totals and best runs build up here once you log a run.</p><button class="btn" data-act="log">Log run</button>`;
  const t = today(), from = { month: t.slice(0, 7) + '-01', year: t.slice(0, 4) + '-01-01', all: '' }[period];
  const rs = S.runs.filter(r => r.date >= from), c = sum(rs, r => cal(r) || 0), secs = sum(rs, r => r.seconds), m = sum(rs, r => r.miles);
  const weeks = weeksBack(12), sel = weeks[picked ?? 11];
  const longest = S.runs.reduce((a, b) => b.miles > a.miles ? b : a);
  const quick = S.runs.filter(r => r.miles >= 1).reduce((a, b) => !a || b.seconds / b.miles < a.seconds / a.miles ? b : a, null);
  // Weeks in a row with a run; the current week doesn't break it until it's over.
  const active = new Set(S.runs.map(r => monday(r.date))); let streak = 0, w = monday(t); if (!active.has(w)) w = add(w, -7); while (active.has(w)) { streak++; w = add(w, -7); }
  const pastPlans = [...new Set(S.plans.filter(p => p.date < t && p.date >= add(t, -28)).map(p => p.date))], kept = pastPlans.filter(d => S.runs.some(r => r.date === d)).length;
  return `<h1>Progress</h1>
  <div class="seg" role="group" aria-label="Period">${[['month', 'This month'], ['year', 'This year'], ['all', 'All time']].map(([k, l]) => `<button data-period="${k}" aria-pressed="${k === period}">${l}</button>`).join('')}</div>
  <dl class="stats"><div><dt>Miles</dt><dd>${mi1(m)}</dd></div><div><dt>Runs</dt><dd>${rs.length}</dd></div><div><dt>Average pace</dt><dd>${m ? clock(secs / m) : 'None yet'} ${m ? '<small>per mile</small>' : ''}</dd></div><div><dt>Calories, estimated</dt><dd>${c ? about(c) : needsBody() ? '<small>Needs your weight</small>' : '0'}</dd></div></dl>
  <h2>Miles per week</h2><p class="read" aria-live="polite"><b>${mi1(sel.miles)} miles</b> <span class="soft">${short(sel.w)} to ${short(sel.e)}, ${sel.n} ${sel.n === 1 ? 'run' : 'runs'}${sel.cal ? `, about ${about(sel.cal)} cal` : ''}</span></p>
  ${barChart(weeks, picked ?? 11, S.profile.weekly_goal)}
  <details><summary>See the numbers</summary><table><thead><tr><th>Week of</th><th>Runs</th><th>Miles</th><th>Calories</th></tr></thead><tbody>${[...weeks].reverse().map(x => `<tr><td>${short(x.w)}</td><td>${x.n}</td><td>${mi1(x.miles)}</td><td>${x.cal ? about(x.cal) : '–'}</td></tr>`).join('')}</tbody></table></details>
  <h2>Bests and habits</h2><dl class="stats" style="margin-top:0"><div><dt>Longest run</dt><dd>${mi(longest.miles)} <small>mi, ${short(longest.date)}</small></dd></div>
  ${quick ? `<div><dt>Fastest pace, 1 mile or more</dt><dd>${clock(quick.seconds / quick.miles)} <small>${short(quick.date)}</small></dd></div>` : ''}
  <div><dt>Weeks in a row</dt><dd>${streak}</dd></div>${pastPlans.length ? `<div><dt>Planned days run, last 4 weeks</dt><dd>${kept} <small>of ${pastPlans.length}</small></dd></div>` : ''}</dl>
  ${S.weights.length > 1 ? `<h2>Weight</h2>${lineChart(S.weights)}` : ''}`;
}
function niceMax(v) { const step = [1, 2, 5, 10, 20, 50, 100].find(s => v / s <= 4) || 200; return [Math.max(step, Math.ceil(v / step) * step), step]; }
function barChart(weeks, sel, goal) {
  const W = 360, H = 180, L = 26, B = 22, T = 12, [max, step] = niceMax(Math.max(1, goal || 0, ...weeks.map(x => x.miles)));
  const y = v => T + (H - T - B) * (1 - v / max), slot = (W - L) / weeks.length, bw = slot - 7;
  let g = ''; for (let v = 0; v <= max; v += step) g += `<line class="grid" x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  weeks.forEach((x, i) => {
    const x0 = L + i * slot + 3.5, h = y(0) - y(x.miles), r = Math.min(4, h);
    g += `<g class="${i === sel ? '' : 'off'}" data-week="${i}" role="button" tabindex="0" aria-label="Week of ${short(x.w)}: ${mi1(x.miles)} miles">${h ? `<path class="bar" d="M${x0} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>` : ''}<rect class="hit" x="${L + i * slot}" y="0" width="${slot}" height="${H}"/></g>`;
    if (i % 4 === 3) g += `<text x="${x0 + bw / 2}" y="${H - 5}" text-anchor="${i === 11 ? 'end' : 'middle'}" ${i === 11 ? `dx="${bw / 2}"` : ''}>${short(x.w)}</text>`;
  });
  if (goal) g += `<line class="goal" x1="${L}" x2="${W}" y1="${y(goal)}" y2="${y(goal)}"/>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Miles per week, last 12 weeks">${g}</svg>${goal ? `<p class="small soft">Dashed line: your ${mi(goal)} mile goal</p>` : ''}`;
}
function lineChart(ws) {
  const W = 360, H = 150, T = 22, B = 22, L = 8, R = 8, a = day(ws[0].date), span = day(ws.at(-1).date) - a || 1;
  const lo = Math.min(...ws.map(w => w.lb)), hi = Math.max(...ws.map(w => w.lb)), pad = Math.max(2, (hi - lo) * .15);
  const x = w => L + (W - L - R) * (day(w.date) - a) / span, y = w => T + (H - T - B) * (1 - (w.lb - lo + pad) / (hi - lo + 2 * pad)), f = ws[0], l = ws.at(-1);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight from ${f.lb} lb on ${short(f.date)} to ${l.lb} lb on ${short(l.date)}"><line class="grid" x1="0" x2="${W}" y1="${H - B}" y2="${H - B}"/><path class="line" d="M${ws.map(w => `${x(w).toFixed(1)} ${y(w).toFixed(1)}`).join('L')}"/>${ws.map(w => `<circle class="dot" cx="${x(w)}" cy="${y(w)}" r="5"><title>${short(w.date)}: ${w.lb} lb</title></circle>`).join('')}
  <text class="v" x="${L - 5}" y="${y(f) - 10}">${f.lb} lb</text><text class="v" x="${W}" y="${y(l) - 10}" text-anchor="end">${l.lb} lb</text><text x="0" y="${H - 5}">${short(f.date)}</text><text x="${W}" y="${H - 5}" text-anchor="end">${short(l.date)}</text></svg>`;
}

function youView() {
  const p = S.profile;
  return `<h1>You</h1><p class="soft" style="margin:.5rem 0 1.25rem">Used only to estimate calories. Update your weight whenever it changes; past runs keep the weight you had then.</p>
  <form id="body"><div class="two"><label>Weight today (lb)<input name="lb" type="number" inputmode="decimal" step="0.1" min="50" max="800" required value="${latestWeight() ?? ''}"></label>
  <label>Sex<select name="sex" required><option value="">Choose</option><option value="male"${p.sex === 'male' ? ' selected' : ''}>Male</option><option value="female"${p.sex === 'female' ? ' selected' : ''}>Female</option></select></label></div>
  <fieldset><legend>Build</legend><div class="pick">${Object.entries(BUILDS).map(([k, [l, d]]) => `<label><input type="radio" name="build" value="${k}" required${p.build === k ? ' checked' : ''}><span>${l}<small>${d}</small></span></label>`).join('')}</div></fieldset>
  <div class="two"><label>Body fat %<input name="body_fat" type="number" inputmode="decimal" step="0.1" min="3" max="65" value="${p.body_fat ?? ''}" placeholder="Optional"></label>
  <label>Weekly goal (miles)<input name="weekly_goal" type="number" inputmode="decimal" step="0.5" min="1" max="300" value="${p.weekly_goal ?? ''}" placeholder="Optional"></label></div>
  <p class="err" role="alert"></p><button class="btn" type="submit">Save</button></form>
  ${S.weights.length ? `<h2>Weight history</h2><ul class="list">${[...S.weights].reverse().slice(0, 12).map(w => `<li class="item"><span><b>${w.lb} lb</b> <span class="soft">${fmt(w.date, { month: 'short', day: 'numeric', year: 'numeric' })}</span></span><button class="btn bad" style="min-height:0;padding-block:0" data-weight="${w.date}" aria-label="Delete ${w.lb} lb on ${short(w.date)}">Delete</button></li>`).join('')}</ul>` : ''}
  <h2>How calories are estimated</h2><p>Weight, distance and climbing do most of the work, using the American College of Sports Medicine’s running equation. Your build sets how much you’d burn at rest during the run, which is a smaller share. Expect the real number to land within roughly 10 to 20 percent.</p>
  <h2>Your data</h2><div class="row"><button class="btn plain" data-act="export">Download runs (CSV)</button><button class="btn plain" data-act="passcode">Change passcode</button><button class="btn plain" data-act="logout">Sign out</button></div>`;
}
function bindYou() {
  onSubmit($('#body'), async f => {
    const n = k => f.get(k) === '' ? null : Number(f.get(k)), lb = n('lb');
    S.profile = await api('PUT', 'profile', { sex: f.get('sex'), build: f.get('build'), body_fat: n('body_fat'), weekly_goal: n('weekly_goal') });
    if (lb !== latestWeight()) { upsert(S.weights, await api('PUT', 'weights/' + today(), { lb }), 'date'); sortAll(); }
    render(); toast('Saved');
  });
}

// ---------- sheets ----------
const kindSelect = k => `<label>Type<select name="kind">${Object.entries(KINDS).map(([v, l]) => `<option value="${v}"${v === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
function runSheet(run, date = today()) {
  const plan = run ? null : S.plans.find(p => p.date === date && !S.runs.some(r => r.date === date));
  const r = run || { date, miles: plan?.miles ?? '', kind: plan?.kind ?? 'easy', climb_ft: '', notes: '' }, s = r.seconds, rid = r.id || uid();
  openSheet(run ? 'Edit run' : 'Log a run', `<form><div class="two"><label>Date<input name="date" type="date" required max="${today()}" value="${r.date}"></label><label>Miles<input name="miles" type="number" inputmode="decimal" step="0.01" min="0.01" max="200" required value="${r.miles}"></label></div>
  <fieldset><legend>Time</legend><div class="three">${[['h', 'Hours', s ? Math.floor(s / 3600) || '' : ''], ['m', 'Minutes', s ? Math.floor(s % 3600 / 60) : ''], ['s', 'Seconds', s ? s % 60 : '']].map(([k, l, v]) => `<label class="hint">${l}<input name="${k}" type="number" inputmode="numeric" min="0" max="${k === 'h' ? 47 : k === 'm' ? 999 : 59}" step="1" value="${v}" placeholder="0"></label>`).join('')}</div></fieldset>
  <p class="estimate" aria-live="polite"></p>
  <div class="two">${kindSelect(r.kind)}<label>Climb (feet)<input name="climb" type="number" inputmode="numeric" min="0" max="30000" step="1" value="${r.climb_ft || ''}" placeholder="Optional"></label></div>
  <label>Notes<textarea name="notes" maxlength="1000" placeholder="Route, how it felt">${esc(r.notes)}</textarea></label>
  <p class="err" role="alert"></p><div class="row"><button class="btn" type="submit">${run ? 'Save changes' : 'Save run'}</button>${run ? `<button type="button" class="btn bad" data-del-run="${run.id}">Delete run</button>` : ''}</div></form>`);
  const form = $('form', sheet), read = () => { const f = new FormData(form), n = k => Number(f.get(k)) || 0; return { date: f.get('date'), miles: n('miles'), seconds: n('h') * 3600 + n('m') * 60 + n('s'), climb_ft: n('climb'), kind: f.get('kind'), notes: f.get('notes') }; };
  const show = () => { const x = read(), c = x.date && cal(x); $('.estimate', form).innerHTML = !(x.miles && x.seconds) ? '<span class="soft">Add miles and time to see your pace and calories.</span>' : `${c ? `<b>About ${about(c)} calories</b><br>` : ''}<span class="soft">${pace(x)}${c ? '' : '. Add your weight and build under You to see calories.'}</span>`; };
  form.addEventListener('input', show); show();
  onSubmit(form, async () => {
    const x = read(); if (!x.seconds) throw new Error('Add how long the run took.');
    if (x.date > today()) throw new Error('That date hasn’t happened yet. Use Plan a run instead.');
    upsert(S.runs, await api('PUT', 'runs/' + rid, x)); sortAll(); done(run ? 'Changes saved' : 'Run saved');
  });
}
function planSheet(plan, date) {
  const p = plan || { date: date || (weekStart > today() ? weekStart : today()), miles: '', kind: 'easy', notes: '' }, ids = Array.from({ length: 26 }, uid), series = uid();
  openSheet(plan ? 'Edit planned run' : 'Plan a run', `<form><div class="two"><label>Date<input name="date" type="date" required value="${p.date}"></label><label>Miles<input name="miles" type="number" inputmode="decimal" step="0.01" min="0.01" max="200" required value="${p.miles}"></label></div>
  ${kindSelect(p.kind)}${plan ? '' : `<label>Repeat<select name="weeks"><option value="1">Just this once</option>${[4, 8, 12, 16, 26].map(n => `<option value="${n}">Every week for ${n} weeks</option>`).join('')}</select></label>`}
  <p class="estimate" aria-live="polite"></p><label>Notes<textarea name="notes" maxlength="1000" placeholder="Route, target pace">${esc(p.notes)}</textarea></label>
  <p class="err" role="alert"></p><div class="row"><button class="btn" type="submit">${plan ? 'Save changes' : 'Add to schedule'}</button>${plan ? `<button type="button" class="btn bad" data-del-plan="${plan.id}">Remove</button>${plan.series ? `<button type="button" class="btn bad" data-del-series="${plan.id}">Remove this and later repeats</button>` : ''}` : ''}</div></form>`);
  const form = $('form', sheet), show = () => { const m = Number(form.miles.value), c = m && form.date.value && cal({ date: form.date.value, miles: m, seconds: m * usualPace() }); $('.estimate', form).innerHTML = c ? `<b>About ${about(c)} calories</b><br><span class="soft">At ${clock(usualPace())} per mile, ${S.runs.length ? 'your recent average' : 'until you’ve logged a run'}</span>` : `<span class="soft">${m ? 'Add your weight and build under You to project calories.' : 'Add miles to project calories.'}</span>`; };
  form.addEventListener('input', show); show();
  onSubmit(form, async f => {
    const n = Number(f.get('weeks') || 1), base = { miles: Number(f.get('miles')), kind: f.get('kind'), notes: f.get('notes') };
    const plans = Array.from({ length: n }, (_, i) => ({ ...base, id: plan?.id || ids[i], date: add(f.get('date'), 7 * i), series: plan ? plan.series : n > 1 ? series : null }));
    for (const x of (await api('PUT', 'plans', { plans })).plans) upsert(S.plans, x);
    sortAll(); if (!plan) weekStart = monday(plans[0].date); done(plan ? 'Changes saved' : n > 1 ? `${n} runs added` : 'Added to schedule');
  });
}
function daySheet(d) {
  const r = S.runs.filter(x => x.date === d), p = S.plans.filter(x => x.date === d);
  if (!r.length && !p.length) return d < today() ? runSheet(null, d) : d > today() ? planSheet(null, d) : openSheet(full(d), dayButtons(d));
  openSheet(full(d), `${r.length ? `<ul class="list">${r.map(runItem).join('')}</ul>` : ''}${p.length ? `<h2 style="margin-top:1.25rem">Planned</h2><ul class="list">${p.map(x => `<li><button class="item" data-plan="${x.id}"><b>${miles(x.miles)}</b><span class="r soft">${KINDS[x.kind]}</span>${x.notes ? `<span class="soft small">${esc(x.notes)}</span>` : ''}</button></li>`).join('')}</ul>` : ''}<div style="margin-top:1.25rem">${dayButtons(d)}</div>`);
}
const dayButtons = d => `<div class="row">${d <= today() ? `<button class="btn" data-log-on="${d}">Log a run</button>` : ''}<button class="btn plain" data-plan-on="${d}">Plan a run</button></div>`;
function passSheet() {
  openSheet('Change passcode', `<form><label>Current passcode<input name="current" type="password" required autocomplete="current-password"></label><label>New passcode<input name="next" type="password" required minlength="6" autocomplete="new-password"></label><p class="hint">Other phones and browsers will be signed out.</p><p class="err" role="alert"></p><button class="btn" type="submit">Change passcode</button></form>`);
  onSubmit($('form', sheet), async f => { await api('POST', 'passcode', { current: f.get('current'), next: f.get('next') }); done('Passcode changed'); });
}
function exportCsv() {
  // A leading apostrophe stops spreadsheets running a note that starts like a formula.
  const q = v => { const s = String(v); return `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replaceAll('"', '""')}"`; };
  const csv = [['Date', 'Miles', 'Time', 'Pace per mile', 'Climb (ft)', 'Type', 'Calories (est.)', 'Notes'], ...S.runs.map(r => [r.date, r.miles, clock(r.seconds), clock(r.seconds / r.miles), r.climb_ft, KINDS[r.kind], cal(r) ? Math.round(cal(r)) : '', r.notes])].map(x => x.map(q).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'runs.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- taps ----------
const go = t => { tab = t; picked = null; render(); scrollTo(0, 0); view.focus({ preventScroll: true }); };
const acts = {
  prev: () => { weekStart = add(weekStart, -7); render(); }, next: () => { weekStart = add(weekStart, 7); render(); },
  log: () => runSheet(), plan: () => planSheet(), close: () => sheet.close(), export: exportCsv, passcode: passSheet,
  logout: async () => { await api('POST', 'logout'); S = { runs: [], plans: [], weights: [], profile: {} }; tab = 'week'; gate(true); },
};
async function remove(btn, fn, msg) {
  // First tap asks, second tap deletes.
  if (!btn.dataset.sure) { btn.dataset.sure = 1; btn.textContent = 'Tap again to delete'; return; }
  btn.disabled = true; try { await fn(); done(msg); } finally { btn.disabled = false; }
}
async function tap(e) {
  const el = e.target.closest('button,[data-week]'); if (!el) return; const d = el.dataset;
  try {
    if (d.act) await acts[d.act]();
    else if (d.tab) go(d.tab);
    else if (d.day) daySheet(d.day);
    else if (d.goto) { weekStart = d.goto; render(); $(`[data-goto="${d.goto}"]`)?.focus({ preventScroll: true }); }
    else if (d.run) runSheet(S.runs.find(r => r.id === d.run));
    else if (d.plan) planSheet(S.plans.find(p => p.id === d.plan));
    else if (d.logOn) runSheet(null, d.logOn);
    else if (d.planOn) planSheet(null, d.planOn);
    else if (d.period) { period = d.period; render(); }
    else if (d.week) { picked = Number(d.week); render(); $(`[data-week="${d.week}"]`)?.focus({ preventScroll: true }); }
    else if (d.weight) await remove(el, async () => { await api('DELETE', 'weights/' + d.weight); S.weights = S.weights.filter(w => w.date !== d.weight); }, 'Weight deleted');
    else if (d.delRun) await remove(el, async () => { await api('DELETE', 'runs/' + d.delRun); S.runs = S.runs.filter(r => r.id !== d.delRun); }, 'Run deleted');
    else if (d.delPlan) await remove(el, async () => { await api('DELETE', 'plans/' + d.delPlan); S.plans = S.plans.filter(p => p.id !== d.delPlan); }, 'Removed from schedule');
    else if (d.delSeries) await remove(el, async () => { const p = S.plans.find(x => x.id === d.delSeries); await api('DELETE', 'plans/' + p.id, { series: p.series, from: p.date }); S.plans = S.plans.filter(x => x.series !== p.series || x.date < p.date); }, 'Removed from schedule');
  } catch (x) { const err = sheet.open && $('.err', sheet); err ? err.textContent = x.message : toast(x.message); }
}
document.addEventListener('click', e => { if (e.target === sheet) return sheet.close(); tap(e); });
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-week]')) { e.preventDefault(); tap(e); } });

async function start() {
  try { const s = await api('GET', 'status'); s.authed ? await load() : gate(s.setup); }
  catch (x) { view.innerHTML = `<div class="gate"><h1>Couldn’t load your log</h1><p>${esc(x.message)}</p><button class="btn" id="retry">Try again</button></div>`; $('#retry').onclick = start; }
}
// Coming back to the app on a new day, or after logging from another device.
let seen = Date.now();
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { seen = Date.now(); return; }
  if (dock.hidden || sheet.open || tab === 'you' || Date.now() - seen < 60e3) return;
  try { await load(); } catch { /* keep showing what we have */ }
});
start();
