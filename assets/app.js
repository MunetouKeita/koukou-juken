const app = document.getElementById('app');
const KANA = 'アイウエオカ';
const PATH = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;

// ---- 部品 ----
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat(Infinity).filter(k => k != null && k !== false));
  return n;
}

// {漢字|かんじ}=ふりがな  [[①:本文]]=傍線  _レ_=返り点  /=改行
function rich(s) {
  const out = [];
  const re = /\{([^|{}]+)\|([^{}]+)\}|\[\[([^:\]]+):((?:(?!\]\]).)+)\]\]|_([レ一二三上中下]+)_|\//g;
  let i = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > i) out.push(s.slice(i, m.index));
    if (m[1]) out.push(el('ruby', {}, m[1], el('rt', {}, m[2])));
    else if (m[3]) out.push(el('span', { class: 'u' }, el('sup', {}, m[3]), ...rich(m[4])));
    else if (m[5]) out.push(el('span', { class: 'kaeri' }, m[5]));
    else out.push(el('br'));
    i = re.lastIndex;
  }
  if (i < s.length) out.push(s.slice(i));
  return out;
}

async function load(path) {
  const r = await fetch(`content/${path}.json`, { cache: 'no-cache' });
  if (!r.ok) throw new Error(path);
  return r.json();
}

// ---- 端末内の記録 ----
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('kjn:' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('kjn:' + k, JSON.stringify(v)); } catch { /* 保存できなくても解ける */ } },
};
const record = id => store.get('set/' + id, {});
const count = (id, total) => {
  const v = Object.values(record(id)).slice(0, total);
  return { done: v.length, ok: v.filter(x => x.ok).length, ng: v.filter(x => !x.ok).length };
};

// 解き直して正解しても、間違えた答えが分かるように残す [題, 番号, 答え, 正解か, 日]
function logAnswer(id, i, q, v, ok) {
  if (q.type === 'write') return; // 記述は、いちばん新しい答えだけを使う
  const log = store.get('log', []);
  log.push([id, i, q.type === 'choice' ? q.choices[v] : v, ok ? 1 : 0, today()]);
  store.set('log', log.slice(-4000));
}

// ---- 計画 ----
const DAY = 864e5;
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const num = v => isDate(v ?? '') ? Date.parse(v) / DAY : null; // 日付を通し番号に
const today = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; };
const md = n => { const d = new Date(n * DAY); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${'日月火水木金土'[d.getUTCDay()]})`; };

// 試験の3日前までに終わるよう、各期間に順番に割りふる。残りの日は見直し。
const SPARE = 3;
function schedule(plan, dates, start) {
  let from = start;
  return plan.steps.map(s => {
    const exam = num(dates[s.exam]);
    const days = exam == null || from == null ? null : Math.max(1, exam - SPARE + 1 - from);
    const put = (list, side) => list.map((id, i) => ({ id, side, due: days == null ? null : from + Math.floor(i * days / list.length) }));
    const r = { exam: s.exam, day: exam, items: [...put(s.main, false), ...put(s.side, true)] };
    if (exam != null) from = Math.max(from, exam + 1);
    return r;
  });
}
const getDates = () => store.get('dates', {});
function setDates(d) {
  store.set('dates', d);
  if (store.get('start', null) == null && Object.values(d).some(isDate)) store.set('start', today());
}
async function loadAll() {
  const [{ subjects }, plan] = await Promise.all([load('subjects'), load('plan')]);
  const indexes = await Promise.all(subjects.map(s => load(s.id + '/index')));
  return { subjects, plan, indexes, sets: new Map(indexes.flatMap(x => x.sections.flatMap(s => s.sets)).map(s => [s.id, s])) };
}
const finished = s => count(s.id, s.count).done >= s.count;
const row = (s, due) => link('quiz.html?q=' + s.id, named(s), due == null ? s.note : due < today() && !finished(s) ? el('span', { class: 'late' }, `${md(due)}までの予定(おくれ)`) : `${md(due)}まで`, state(s));
// 一覧の右側: 終わった題には印、途中の題には残り
const state = s => {
  const c = count(s.id, s.count);
  return !c.done ? '未着手' : c.done < s.count ? el('span', { class: 'mid' }, `途中 ${c.done}/${s.count}`) : el('span', { class: 'fin' }, isNote(s.id) ? '✓ 読んだ' : `✓ ${c.ok}/${s.count}`);
};
const bar = (n, all, label) => el('div', { class: 'bar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(all), 'aria-valuenow': String(n) }, el('i', { class: 'w' + Math.round(n / all * 20) }));
// 開くと矢印が回り、枠と背景が付く
const fold = (title, sub, key, ...kids) => el('details', { class: 'fold', open: store.get('open/' + key, false), ontoggle: e => store.set('open/' + key, e.target.open) },
  el('summary', {}, el('span', {}, el('strong', {}, title), sub && el('small', {}, sub)), el('span', { class: 'sw', 'aria-hidden': 'true' })), el('div', { class: 'in' }, ...kids));

// 今日までの分・この先の分・次にやる題
function progress(plan, sets) {
  const t = today(), steps = schedule(plan, getDates(), store.get('start', null));
  const at = steps.findIndex(s => s.day != null && s.day >= t), now = steps[at];
  const left = xs => xs.filter(x => !finished(sets.get(x.id)));
  // 終わった期間の「早めに進める分」が残っていれば、今日の分に加える
  const late = at < 1 ? [] : steps.slice(0, at).flatMap(s => s.items.filter(x => x.side || s.exam === 'koritsu'));
  const pool = now ? [...late, ...now.items] : steps.flatMap(s => s.items);
  const todo = now ? left(pool.filter(x => (x.due ?? t) <= t)) : [];
  const next = now ? left(now.items.filter(x => x.due > t)) : left(pool);
  return { t, steps, now, pool, todo, next };
}
// 解き終わった後の「次へ」
function nextButton(id, plan, sets) {
  const { todo, next } = progress(plan, sets);
  const x = [...todo, ...next].find(y => y.id !== id);
  return x ? el('a', { class: 'btn pri next', href: 'quiz.html?q=' + x.id }, el('span', {}, el('small', {}, '次へ'), named(sets.get(x.id)))) : '';
}

// ---- ホーム ----
async function home() {
  // 日程つきリンク(#a=2027-01-01&b=…)。# より後ろはサーバーに送られない
  const h = new URLSearchParams(location.hash.slice(1));
  const { subjects, plan, indexes, sets } = await loadAll();
  const given = plan.exams.filter(e => isDate(h.get(e.id) ?? ''));
  if (given.length) {
    setDates({ ...getDates(), ...Object.fromEntries(given.map(e => [e.id, h.get(e.id)])) });
    history.replaceState(null, '', 'index.html');
  }
  const top = el('div');
  function draw() {
    const dates = getDates();
    const { t, steps, now, pool, todo, next } = progress(plan, sets);
    const name = id => plan.exams.find(e => e.id === id).title;
    const wrong = [...sets.values()].filter(s => count(s.id, s.count).ng);
    const ul = xs => el('ul', { class: 'list' }, xs.map(x => row(sets.get(x.id), x.due)));
    const group = (title, xs) => xs.length ? [el('h3', {}, title), ul(xs)] : [];
    const main = todo.filter(x => !x.side), side = todo.filter(x => x.side);
    const byDay = [...new Set(next.map(x => x.due))].sort((a, b) => a - b);
    const all = now ? pool.length : 0, did = now ? pool.filter(x => finished(sets.get(x.id))).length : 0;
    const form = el('details', { class: 'fold dates', open: !steps.some(s => s.day != null) }, el('summary', {}, el('span', {}, '試験日を入れる・直す'), el('span', { class: 'sw', 'aria-hidden': 'true' })), el('div', { class: 'in' },
      plan.exams.map(e => el('label', {}, e.title, el('input', { type: 'date', id: 'd-' + e.id, value: dates[e.id] ?? '', onchange: v => { setDates({ ...getDates(), [e.id]: v.target.value }); draw(); } }))),
      el('p', { class: 'sub' }, '試験日は、この端末の中だけに保存します。')));
    top.replaceChildren(
      el('section', { class: 'days' },
        now ? el('p', {}, `${name(now.exam)}まで `, el('b', {}, String(now.day - t)), ' 日') : el('p', {}, steps.some(s => s.day != null) ? '入れた試験日は、すべて過ぎました。' : '試験日を入れると、いつまでに何をするかが出ます。'),
        now ? el('p', { class: 'sub' }, steps.filter(s => s.day > now.day).map(s => `${name(s.exam)}まで${s.day - t}日`).join(' / ')) : '',
        now ? [bar(did, all, `${name(now.exam)}までの進み具合`), el('p', { class: 'sub' }, `${did}/${all}件 終わった`),
          Math.max(...now.items.map(x => x.due)) >= t ? el('p', { class: 'sub' }, `${md(Math.max(...now.items.map(x => x.due)))}までに全部終えて、残りの日は見直し。`) : ''] : '',
        form),
      ...(now ? [el('h2', {}, '今日までの分'),
        ...(now.day - t < SPARE ? [el('p', {}, now.day === t ? '今日が試験日。間違えた問題を見直そう。' : `${now.day - t === 1 ? '明日が試験日' : `試験まであと${now.day - t}日。見直しの期間`}。新しい問題より、間違えた問題を先に。`)] : []),
        ...(todo.length ? [] : [el('p', { class: 'allok' }, '✓ 今日までの分は終わり。先に進んでもよい。')]),
        ...group(now.exam === 'koritsu' ? '公立の対策' : `${name(now.exam)}の対策`, main), ...group('公立のために早めに進める分', side),
        ...(next.length ? [fold('この先の予定', `${next.length}件・${md(byDay.at(-1))}まで`, 'next', byDay.map(d => [el('h3', {}, d === t + 1 ? `明日 ${md(d)}` : md(d)),
          el('ul', { class: 'list' }, next.filter(x => x.due === d).map(x => link('quiz.html?q=' + x.id, named(sets.get(x.id)), x.side ? '公立のために早めに進める分' : sets.get(x.id).note, state(sets.get(x.id)))))]))] : [])] : []),
      wrong.length ? el('section', {}, el('h2', {}, '間違えた問題'), fold('間違えた問題を解き直す', `${wrong.reduce((n, s) => n + count(s.id, s.count).ng, 0)}問・${wrong.length}題`, 'wrong',
        el('ul', { class: 'list' }, wrong.map(s => link('quiz.html?only=wrong&q=' + s.id, named(s), null, `${count(s.id, s.count).ng}問`))))) : '',
      el('h2', {}, '苦手と記録'), el('ul', { class: 'list' }, link('stats.html', '苦手を見る・記録を送る', '分野ごとの正解率と、次にやること', '')),
      el('h2', {}, '試験べつに見る'),
      el('ul', { class: 'list' }, plan.exams.map(e => {
        const its = steps.flatMap(s => s.items).filter(x => belongs(x.id, e.id, plan));
        const st = steps.find(s => s.exam === e.id);
        return link('subject.html?e=' + e.id, e.title, (st.day == null ? '' : `${md(st.day)} `) + e.note, `${its.filter(x => finished(sets.get(x.id))).length}/${its.length} 済`);
      })));
  }
  draw();
  app.replaceChildren(el('h1', {}, '今日の勉強'), top, el('h2', {}, '科目べつに見る'),
    el('ul', { class: 'list' }, subjects.map((s, i) => link('subject.html?s=' + s.id, s.title, indexes[i].summary, ''))));
}
// その試験に向けてやるもの。私立は計画の本筋、公立はフォルダと「早めに進める分」
const belongs = (id, exam, plan) => exam === 'koritsu' ? id.split('/')[1] === 'koritsu' || plan.steps.at(-1).main.includes(id) || plan.steps.some(s => s.side.includes(id)) : plan.steps.find(s => s.exam === exam).main.includes(id);
// 「解説」か「問題」かの印
const isNote = id => id.includes('/note/');
const named = s => [el('span', { class: 'kind' + (isNote(s.id) ? ' note' : '') }, isNote(s.id) ? '解説' : '問題'), s.title];
const link = (href, title, small, st) => el('li', {}, el('a', { href },
  el('span', {}, el('strong', {}, title), small && el('small', {}, small)), el('span', { class: 'st' }, st || '')));

// ---- 試験べつ ----
async function examPage(id) {
  const { plan, sets } = await loadAll();
  const e = plan.exams.find(x => x.id === id);
  if (!e) throw new Error('no exam');
  document.title = e.title;
  const steps = schedule(plan, getDates(), store.get('start', null));
  const items = steps.flatMap(s => s.items.filter(x => belongs(x.id, id, plan)).map(x => ({ ...x, step: s.exam })));
  const title = s => id !== 'koritsu' ? '進める順番' : s === 'koritsu' ? '私立が終わってから' : `${plan.exams.find(x => x.id === s).title}の対策と並行して`;
  const day = steps.find(s => s.exam === id).day;
  app.replaceChildren(el('h1', {}, e.title), el('p', { class: 'sub' }, (day == null ? '' : `${md(day)} `) + e.note),
    ...plan.steps.map(s => s.exam).filter(k => items.some(x => x.step === k)).map(k => el('section', {}, el('h2', {}, title(k)),
      el('ul', { class: 'list' }, items.filter(x => x.step === k).map(x => row(sets.get(x.id), x.due))))),
    id === 'koritsu' ? '' : el('p', {}, '文法や古語の共通ドリルは、ほかの試験にも役立つ。'));
}

// ---- 科目 ----
async function subject(id) {
  const x = await load(id + '/index');
  document.title = x.title;
  app.replaceChildren(el('h1', {}, x.title), el('p', { class: 'sub' }, x.summary),
    ...x.sections.map(s => el('section', {}, el('h2', {}, s.title), s.note && el('p', { class: 'sub' }, s.note),
      el('ul', { class: 'list' }, s.sets.map(q => link('quiz.html?q=' + q.id, named(q), q.note, state(q)))))));
}

// ---- 問題 ----
const norm = s => s.normalize('NFKC').replace(/[\s。、「」]/g, '').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));

function passageView(p) {
  const body = el('div', { class: 'text tate', tabindex: '0', role: 'region', 'aria-label': '本文' }, 
    p.kanbun?.map(t => el('p', { class: 'kan' }, ...rich(t))), p.kanbun && el('p', { class: 'cap' }, '【書き下し文】'), p.text.map(t => el('p', {}, ...rich(t))));
  const apply = () => { body.className = 'text ' + (store.get('yoko', false) ? 'yoko' : 'tate'); };
  apply();
  const sw = el('button', { type: 'button', onclick: () => { store.set('yoko', !store.get('yoko', false)); apply(); } }, '縦書き・横書きを切り替え');
  return el('div', {}, body, el('p', { class: 'sub' }, `(『${p.work}』による)`),
    el('ul', { class: 'notes' }, p.notes.map(([w, m]) => el('li', {}, el('b', {}, w), ' … ' + m))), el('div', { class: 'row' }, sw));
}

// 図・絵カード・コマ絵(絵文字は飾りなので読み上げない)
const figure = f => el('figure', {}, el('img', { src: `assets/fig/${f.fig}.svg`, width: f.size[0], height: f.size[1], alt: f.alt, loading: 'lazy' }));
const card = ([e, w, m]) => el('div', { class: 'card' }, el('span', { class: 'em', 'aria-hidden': 'true' }, e), el('strong', {}, w), el('span', {}, m));
const strip = s => el('ol', { class: 'strip' }, s.map(([e, t]) => el('li', {}, el('span', { class: 'em', 'aria-hidden': 'true' }, e), el('span', {}, t))));

// まとめノート
function notePage(set, plan, sets) {
  const done = () => Object.keys(record(set.id)).length > 0;
  const btn = el('button', { type: 'button', class: 'pri', onclick: () => { store.set('set/' + set.id, done() ? {} : { 0: { v: 1, ok: true } }); paint(); } });
  const paint = () => { btn.textContent = done() ? '✓ 読んだ(取り消す)' : '読み終えた'; btn.className = done() ? '' : 'pri'; document.querySelector('.nx')?.replaceChildren(done() ? nextButton(set.id, plan, sets) : ''); };
  app.replaceChildren(el('h1', {}, named(set)), ...set.blocks.map(b => b.h ? el('h2', {}, b.h)
    : b.list ? el('ul', {}, b.list.map(t => el('li', {}, ...rich(t))))
    : b.fig ? figure(b) : b.cards ? el('div', { class: 'cards' }, b.cards.map(card)) : b.strip ? strip(b.strip)
    : b.links ? el('ul', { class: 'list' }, b.links.map(([t, u, d]) => el('li', {}, el('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, el('span', {}, el('strong', {}, t), el('small', {}, d))))))
    : el('table', { class: b.table[0].length > 4 ? 'k7' : null }, b.table.map((r, i) => el('tr', {}, r.map(c => el(i ? 'td' : 'th', {}, c)))))),
    el('div', { class: 'row' }, btn, el('a', { class: 'btn', href: 'index.html' }, '今日の勉強へ')), el('div', { class: 'nx' }));
  paint();
}

async function quiz(id, onlyWrong) {
  const [set, { plan, sets }] = await Promise.all([load(id), loadAll()]);
  document.title = set.title;
  if (set.blocks) return notePage(set, plan, sets);
  const total = set.questions.length;
  let rec = record(id);
  const score = el('section', { class: 'score', 'aria-live': 'polite' });
  const trans = set.passage ? el('details', { class: 'fold' }, el('summary', {}, el('span', {}, el('strong', {}, set.passage.strip ? '話の流れと現代語訳' : '現代語訳'), el('small', {}, '解き終わってから見よう')), el('span', { class: 'sw', 'aria-hidden': 'true' })), el('div', { class: 'in' }, set.passage.strip ? [el('h3', {}, '話の流れ'), strip(set.passage.strip), el('h3', {}, '訳')] : '', set.passage.translation.map(t => el('p', {}, t)))) : '';
  const all = set.questions.map((q, i) => ({ q, i }));
  const shown = onlyWrong ? all.filter(({ i }) => rec[i] && !rec[i].ok) : all;
  if (onlyWrong) shown.forEach(({ i }) => { rec[i] = { ...rec[i], v: undefined }; });

  // 画面の下に、進み具合と「本文を見る」を並べる
  const dock = el('div', { class: 'dock' });
  const save = (i, v, ok) => { logAnswer(id, i, set.questions[i], v, ok); rec = { ...record(id), [i]: { v, ok } }; store.set('set/' + id, rec); drawScore(); };
  function drawScore() {
    const c = count(id, total);
    pos.textContent = `${c.done}/${total}問`;
    meter.replaceChildren(bar(c.done, total, '解いた問題の数'));
    score.replaceChildren(el('p', {}, el('b', {}, `${c.ok} / ${total}`), ' 問正解'),
      el('p', { class: 'sub' }, c.done < total ? `あと${total - c.done}問` : c.ng ? '間違えた問題をもう一度解いてみよう。' : '全問正解です。'),
      c.done >= total ? nextButton(id, plan, sets) : '',
      el('div', { class: 'row' },
        c.ng ? el('a', { class: 'btn', href: `quiz.html?only=wrong&q=${id}` }, '間違えた問題だけ解く') : '',
        el('button', { type: 'button', onclick: () => { if (confirm('この題の記録を消して、最初から解きますか?')) { store.set('set/' + id, {}); location.href = 'quiz.html?q=' + id; } } }, '最初から解く'),
        el('a', { class: 'btn', href: 'index.html' }, '今日の勉強へ')));
  }
  const pos = el('span', {}), meter = el('div', { class: 'grow' });
  dock.append(pos, meter);
  drawScore();

  const parts = [el('h1', {}, named(set)), el('p', { class: 'sub' }, onlyWrong ? '間違えた問題だけを出しています。' : set.lead)];
  if (set.passage) {
    parts.push(passageView(set.passage));
    const dlg = el('dialog', { 'aria-label': '本文' }, el('div', { class: 'row' }, el('button', { type: 'button', class: 'pri', onclick: () => dlg.close() }, '問題に戻る')), passageView(set.passage));
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
    parts.push(dlg);
    dock.append(el('button', { type: 'button', class: 'pri see', onclick: () => dlg.showModal() }, '本文を見る'));
  }
  parts.push(shown.length ? '' : el('p', {}, '間違えた問題はありません。'), ...shown.map(({ q, i }) => question(q, i, rec[i], save)), trans, score, dock);
  document.body.classList.add('docked');
  app.replaceChildren(...parts);
}

function question(q, i, old, save) {
  const area = el('div');
  const node = el('section', { class: 'q' }, el('h3', {}, `問${i + 1}`), el('p', {}, ...rich(q.prompt)), area);
  const result = (ok, head, ...more) => el('div', { class: 'res ' + (ok ? 'ok' : 'ng'), role: 'status' }, el('strong', {}, head), ...more);
  const again = () => el('button', { type: 'button', onclick: () => draw() }, 'もう一度');

  // 選んだ誤答の説明と、比べて覚える表
  const why = v => [q.type === 'choice' && v !== q.answer && q.from?.[v] ? el('p', {}, ...rich(`「${q.choices[v]}」が答えになるのは「${q.from[v]}」。`)) : '',
    el('p', {}, ...rich(q.why)),
    q.card ? card(q.card) : '', q.strip ? strip(q.strip) : '',
    q.also ? el('div', { class: 'also' }, el('strong', {}, 'いっしょに覚える:' + q.also.title), q.also.fig ? figure(q.also.fig) : '', el('table', {}, q.also.rows.map(([a, b]) => el('tr', {}, el('th', {}, ...rich(a)), el('td', {}, b))))) : ''];

  function draw(v) {
    if (q.type === 'choice') {
      const done = v != null;
      area.replaceChildren(el('div', { class: 'ch' }, q.choices.map((c, k) => el('button', {
        type: 'button', disabled: done, class: done && k === q.answer ? 'good' : done && k === v ? 'bad' : '',
        onclick: () => { save(i, k, k === q.answer); draw(k); },
      }, el('b', {}, KANA[k]), el('span', {}, ...rich(c))))),
      done ? result(v === q.answer, v === q.answer ? '正解' : `不正解 正しい答えは${KANA[q.answer]}`, ...why(v)) : '', done ? again() : '');
    } else if (q.type === 'text') {
      const input = el('input', { type: 'text', id: 'q' + i, autocomplete: 'off', autocapitalize: 'off', 'aria-label': `問${i + 1}の答え`, value: v ?? '' });
      const ok = v != null && q.accept.some(a => norm(a) === norm(v));
      const go = () => { if (!input.value.trim()) return input.focus(); const good = q.accept.some(a => norm(a) === norm(input.value)); save(i, input.value, good); draw(input.value); };
      input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) go(); });
      area.replaceChildren(input, el('div', { class: 'row' }, v == null ? el('button', { type: 'button', class: 'pri', onclick: go }, '答え合わせ') : again()),
        v != null ? result(ok, ok ? '正解' : `不正解 正しい答えは「${q.accept[0]}」`, ...why(v)) : '');
      if (v != null) input.disabled = true;
    } else {
      const t = el('textarea', { id: 'q' + i, rows: '4', 'aria-label': `問${i + 1}の答え` });
      t.value = v?.t ?? '';
      const cnt = el('p', { class: 'cnt' });
      const len = () => [...t.value.replace(/\s/g, '')].length;
      const show = () => { const n = len(); cnt.textContent = `${n}字(${q.min}〜${q.max}字)` + (n > q.max ? ' 字数オーバー' : ''); };
      t.addEventListener('input', show); show();
      const open = v != null;
      t.disabled = open;
      const marks = v?.c ?? q.checks.map(() => false);
      const boxes = q.checks.map((c, k) => el('label', { class: 'chk' }, el('input', {
        type: 'checkbox', checked: marks[k], onchange: e => {
          marks[k] = e.target.checked;
          save(i, { t: t.value, c: marks }, marks.every(Boolean));
        },
      }), el('span', {}, c)));
      area.replaceChildren(t, cnt, open
        ? el('div', { class: 'res' }, el('strong', {}, '解答例'), el('p', {}, `${q.model}(${[...q.model].length}字)`),
          el('strong', {}, '書けていたらチェック(全部つくと正解)'), ...boxes, ...why(v))
        : el('div', { class: 'row' }, el('button', { type: 'button', class: 'pri', onclick: () => {
          if (!len()) return t.focus();
          const nv = { t: t.value, c: q.checks.map(() => false) }; save(i, nv, false); draw(nv);
        } }, '解答例と比べる')), open ? again() : '');
    }
  }
  draw(old?.v);
  return node;
}

// ---- 苦手と記録 ----
async function stats() {
  const { indexes, sets } = await loadAll();
  const log = store.get('log', []), used = new Set(log.map(x => x[0]));
  const mine = [...sets.values()].filter(s => !isNote(s.id) && (Object.keys(record(s.id)).length || used.has(s.id)));
  const data = await Promise.all(mine.map(s => load(s.id)));
  const kinds = new Map(indexes.flatMap(x => x.kinds ?? []).map(([k, note, drill]) => [k, { k, note, drill, n: 0, ok: 0, miss: 0 }]));
  const one = s => String(s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim();
  const lines = [], sum = [];
  let n = 0, good = 0;
  for (const o of data) {
    const rec = record(o.id);
    let d = 0, g = 0;
    o.questions.forEach((q, i) => {
      const r = rec[i], tries = log.filter(x => x[0] === o.id && x[1] === i), bad = tries.filter(x => !x[3]);
      if (!r && !tries.length) return;
      const now = r ? r.ok : tries.at(-1)[3] === 1, k = kinds.get(q.kind);
      d++; g += now ? 1 : 0;
      k.n++; k.ok += now ? 1 : 0;
      if (!bad.length && now) return;
      k.miss++;
      const ans = q.type === 'write' ? [`${one(r?.v?.t)}(書けていない:${q.checks.map((_, j) => j + 1).filter(j => !r?.v?.c?.[j - 1]).join('・')})`]
        : bad.length ? bad.map(x => one(x[2])) : [one(q.type === 'choice' ? q.choices[r.v] : r.v)];
      lines.push([o.id, i + 1, now ? '今は○' : '×', ans.length + '回', ans.slice(-5).join(' → ')].join('|'));
    });
    n += d; good += g; sum.push(`${o.id}|${g}/${d}/${o.questions.length}`);
  }
  const ks = [...kinds.values()].filter(k => k.n).sort((a, b) => b.miss / b.n - a.miss / a.n || b.miss - a.miss);
  const d = new Date();
  const text = ['高校入試ノートの記録 ' + [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-'), `全体|正解${good}/解いた${n}`,
    '[分野] 名前|今の正解/解いた数|一度でも間違えた数', ...ks.map(k => `${k.k}|${k.ok}/${k.n}|${k.miss}`),
    '[題] 正解/解いた数/全部の数', ...sum, '[間違い] 題|番号|今|回数|答え', ...lines, '[終わり]'].join('\n');
  const msg = el('p', { class: 'sub', role: 'status' });
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); msg.textContent = 'コピーしました。LINEなどにはり付けて送ってください。'; }
    catch { box.closest('details').open = true; box.select(); msg.textContent = 'コピーできませんでした。下の文を長押しして、全部選んでコピーしてください。'; }
  };
  const send = async () => {
    const file = new File([text], 'kiroku.txt', { type: 'text/plain' });
    // 長い文はLINEで送れないので、ファイルにする
    const body = text.length > 9000 && navigator.canShare?.({ files: [file] }) ? { files: [file] } : { text };
    try { await navigator.share(body); msg.textContent = '共有の画面を閉じました。送れたか確かめてください。'; } catch (e) { if (e.name !== 'AbortError') copy(); }
  };
  const box = el('textarea', { rows: '10', readonly: true, 'aria-label': '送る内容' });
  box.value = text;
  const pct = k => Math.round((k.n - k.miss) / k.n * 100);
  document.title = '苦手と記録';
  app.replaceChildren(el('h1', {}, '苦手と記録'), ...(n ? [
    el('p', {}, `これまでに${n}問を解いて、今は${good}問が正解。`),
    el('h2', {}, '分野ごとの結果'), el('p', { class: 'sub' }, '一度も間違えずにできた割合が、低い順。'),
    ...ks.map(k => el('section', { class: 'kd' }, el('h3', {}, k.k, el('span', {}, `${pct(k)}%`)), bar(k.n - k.miss, k.n, k.k + 'の正解率'),
      el('p', { class: 'sub' }, `${k.n}問中 ${k.miss}問を間違えた${k.n - k.ok < k.miss ? `(うち${k.miss - (k.n - k.ok)}問は解き直して正解)` : ''}`),
      k.miss ? el('div', { class: 'row' }, el('a', { class: 'btn', href: 'quiz.html?q=' + k.note }, '解説を読む'), k.drill && el('a', { class: 'btn', href: 'quiz.html?q=' + k.drill }, '練習する')) : '')),
    el('h2', {}, '記録を送る'), el('p', {}, '間違えた問題と答えを送ると、苦手に合わせた解説や問題を作ってもらえます。ボタンを押すまで、どこにも送られません。'),
    el('div', { class: 'row' }, navigator.share ? el('button', { type: 'button', class: 'pri', onclick: send }, '記録を送る') : '', el('button', { type: 'button', class: navigator.share ? null : 'pri', onclick: copy }, '記録をコピー')), msg,
    fold('送る内容を見る', `間違い${lines.length}問`, 'export', box)] : [el('p', {}, 'まだ記録がありません。問題を解くと、分野ごとの結果が出ます。')]),
    el('div', { class: 'row' }, el('a', { class: 'btn', href: 'index.html' }, '今日の勉強へ')));
}

// ---- 入口 ----
const p = new URLSearchParams(location.search);
const page = document.body.dataset.page;
const exam = page === 'subject' && p.get('e');
const arg = exam || (p.get(page === 'subject' ? 's' : 'q') ?? '');
try {
  if (page !== 'index' && page !== 'stats' && !PATH.test(arg)) throw new Error('bad path');
  await (page === 'index' ? home() : page === 'stats' ? stats() : exam ? examPage(arg) : page === 'subject' ? subject(arg) : quiz(arg, p.get('only') === 'wrong'));
} catch (e) {
  console.error(e);
  app.replaceChildren(el('h1', {}, 'ページを開けませんでした'), el('p', {}, '通信を確認して、もう一度読み込んでください。'), el('a', { class: 'btn', href: 'index.html' }, 'ホームへ'));
}
