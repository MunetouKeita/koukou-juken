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
  n.append(...kids.flat().filter(k => k != null && k !== false));
  return n;
}

// {漢字|かんじ}=ふりがな  [[①:本文]]=傍線  _レ_=返り点
function rich(s) {
  const out = [];
  const re = /\{([^|{}]+)\|([^{}]+)\}|\[\[([^:\]]+):((?:(?!\]\]).)+)\]\]|_([レ一二三上中下]+)_/g;
  let i = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > i) out.push(s.slice(i, m.index));
    if (m[1]) out.push(el('ruby', {}, m[1], el('rt', {}, m[2])));
    else if (m[3]) out.push(el('span', { class: 'u' }, el('sup', {}, m[3]), ...rich(m[4])));
    else out.push(el('span', { class: 'kaeri' }, m[5]));
    i = re.lastIndex;
  }
  if (i < s.length) out.push(s.slice(i));
  return out;
}

async function load(path) {
  const r = await fetch(`content/${path}.json`);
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
const status = (id, total) => {
  const c = count(id, total);
  return c.done ? `${c.ok}/${total} 正解` : '未着手';
};

// ---- ホーム ----
async function home() {
  const { subjects } = await load('subjects');
  const indexes = await Promise.all(subjects.map(s => load(s.id + '/index')));
  const sets = indexes.flatMap(x => x.sections.flatMap(s => s.sets));
  const last = sets.find(s => s.id === store.get('last', ''));
  const wrong = sets.filter(s => count(s.id, s.count).ng);

  const box = el('section', { class: 'days' });
  const drawDays = () => {
    const v = store.get('exam', '');
    const now = new Date();
    const left = v ? Math.round((new Date(v + 'T00:00') - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5) : null;
    const input = el('input', { type: 'date', id: 'exam', value: v, onchange: e => { store.set('exam', e.target.value); drawDays(); } });
    box.replaceChildren(
      left == null ? el('p', {}, '試験日を入れると、残り日数が出ます。')
        : left > 0 ? el('p', {}, '試験まで ', el('b', {}, String(left)), ' 日')
        : left === 0 ? el('p', {}, el('b', {}, '今日が試験日'))
        : el('p', {}, '試験日を過ぎました。次の試験日を入れてください。'),
      el('label', { for: 'exam' }, '試験日(この端末だけに保存)', input));
  };
  drawDays();

  app.replaceChildren(
    el('h1', {}, '今日の勉強'), box,
    !last ? '' : el('p', {}, el('a', { class: 'btn pri', href: 'quiz.html?q=' + last.id }, '続きから:' + last.title)),
    wrong.length ? el('section', {}, el('h2', {}, '間違えた問題'),
      el('ul', { class: 'list' }, wrong.map(s => link('quiz.html?only=wrong&q=' + s.id, s.title, null, `${count(s.id, s.count).ng}問`)))) : '',
    el('h2', {}, '科目'),
    el('ul', { class: 'list' }, subjects.map((s, i) => link('subject.html?s=' + s.id, s.title, indexes[i].summary, ''))));
}
const link = (href, title, small, st) => el('li', {}, el('a', { href },
  el('span', {}, el('strong', {}, title), small && el('small', {}, small)), el('span', { class: 'st' }, st || '')));

// ---- 科目 ----
async function subject(id) {
  const x = await load(id + '/index');
  document.title = x.title;
  app.replaceChildren(el('h1', {}, x.title), el('p', { class: 'sub' }, x.summary),
    ...x.sections.map(s => el('section', {}, el('h2', {}, s.title), s.note && el('p', { class: 'sub' }, s.note),
      el('ul', { class: 'list' }, s.sets.map(q => link('quiz.html?q=' + q.id, q.title, q.note, status(q.id, q.count)))))));
}

// ---- 問題 ----
const norm = s => s.normalize('NFKC').replace(/[\s。、「」]/g, '').replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 96));

function passageView(p) {
  const body = el('div', { class: 'text tate', tabindex: '0', role: 'region', 'aria-label': '本文' }, p.text.map(t => el('p', {}, ...rich(t))));
  const apply = () => { body.className = 'text ' + (store.get('yoko', false) ? 'yoko' : 'tate'); };
  apply();
  const sw = el('button', { type: 'button', onclick: () => { store.set('yoko', !store.get('yoko', false)); apply(); } }, '縦書き・横書きを切り替え');
  return el('div', {}, body, el('p', { class: 'sub' }, `(『${p.work}』による)`),
    el('ul', { class: 'notes' }, p.notes.map(([w, m]) => el('li', {}, el('b', {}, w), ' … ' + m))), el('div', { class: 'row' }, sw));
}

async function quiz(id, onlyWrong) {
  const set = await load(id);
  document.title = set.title;
  store.set('last', id);
  const total = set.questions.length;
  let rec = record(id);
  const score = el('section', { class: 'score', 'aria-live': 'polite' });
  const trans = set.passage ? el('details', {}, el('summary', {}, '現代語訳を見る(解き終わってから)'), set.passage.translation.map(t => el('p', {}, t))) : '';
  const all = set.questions.map((q, i) => ({ q, i }));
  const shown = onlyWrong ? all.filter(({ i }) => rec[i] && !rec[i].ok) : all;
  if (onlyWrong) shown.forEach(({ i }) => { rec[i] = { ...rec[i], v: undefined }; });

  const save = (i, v, ok) => { rec = { ...record(id), [i]: { v, ok } }; store.set('set/' + id, rec); drawScore(); };
  function drawScore() {
    const c = count(id, total);
    score.replaceChildren(el('p', {}, el('b', {}, `${c.ok} / ${total}`), ' 問正解'),
      el('p', { class: 'sub' }, c.done < total ? `あと${total - c.done}問` : c.ng ? '間違えた問題をもう一度解いてみよう。' : '全問正解です。'),
      el('div', { class: 'row' },
        c.ng ? el('a', { class: 'btn pri', href: `quiz.html?only=wrong&q=${id}` }, '間違えた問題だけ解く') : '',
        el('button', { type: 'button', onclick: () => { if (confirm('この題の記録を消して、最初から解きますか?')) { store.set('set/' + id, {}); location.href = 'quiz.html?q=' + id; } } }, '最初から解く'),
        el('a', { class: 'btn', href: 'subject.html?s=' + id.split('/')[0] }, '一覧へ')));
  }
  drawScore();

  const parts = [el('h1', {}, set.title), el('p', { class: 'sub' }, onlyWrong ? '間違えた問題だけを出しています。' : set.lead)];
  if (set.passage) {
    parts.push(passageView(set.passage));
    const dlg = el('dialog', { 'aria-label': '本文' }, el('div', { class: 'row' }, el('button', { type: 'button', class: 'pri', onclick: () => dlg.close() }, '問題に戻る')), passageView(set.passage));
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
    parts.push(dlg, el('button', { type: 'button', class: 'pri see', onclick: () => dlg.showModal() }, '本文を見る'));
  }
  parts.push(shown.length ? '' : el('p', {}, '間違えた問題はありません。'), ...shown.map(({ q, i }) => question(q, i, rec[i], save)), trans, score);
  app.replaceChildren(...parts);
}

function question(q, i, old, save) {
  const area = el('div');
  const node = el('section', { class: 'q' }, el('h3', {}, `問${i + 1}`), el('p', {}, ...rich(q.prompt)), area);
  const result = (ok, head, ...more) => el('div', { class: 'res ' + (ok ? 'ok' : 'ng'), role: 'status' }, el('strong', {}, head), ...more);
  const again = () => el('button', { type: 'button', onclick: () => draw() }, 'もう一度');

  function draw(v) {
    if (q.type === 'choice') {
      const done = v != null;
      area.replaceChildren(el('div', { class: 'ch' }, q.choices.map((c, k) => el('button', {
        type: 'button', disabled: done, class: done && k === q.answer ? 'good' : done && k === v ? 'bad' : '',
        onclick: () => { save(i, k, k === q.answer); draw(k); },
      }, el('b', {}, KANA[k]), el('span', {}, ...rich(c))))),
      done ? result(v === q.answer, v === q.answer ? '正解' : `不正解 正しい答えは${KANA[q.answer]}`, el('p', {}, ...rich(q.why))) : '', done ? again() : '');
    } else if (q.type === 'text') {
      const input = el('input', { type: 'text', id: 'q' + i, autocomplete: 'off', autocapitalize: 'off', 'aria-label': `問${i + 1}の答え`, value: v ?? '' });
      const ok = v != null && q.accept.some(a => norm(a) === norm(v));
      const go = () => { if (!input.value.trim()) return input.focus(); const good = q.accept.some(a => norm(a) === norm(input.value)); save(i, input.value, good); draw(input.value); };
      input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) go(); });
      area.replaceChildren(input, el('div', { class: 'row' }, v == null ? el('button', { type: 'button', class: 'pri', onclick: go }, '答え合わせ') : again()),
        v != null ? result(ok, ok ? '正解' : `不正解 正しい答えは「${q.accept[0]}」`, el('p', {}, ...rich(q.why))) : '');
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
          el('strong', {}, '書けていたらチェック(全部つくと正解)'), ...boxes, el('p', {}, ...rich(q.why)))
        : el('div', { class: 'row' }, el('button', { type: 'button', class: 'pri', onclick: () => {
          if (!len()) return t.focus();
          const nv = { t: t.value, c: q.checks.map(() => false) }; save(i, nv, false); draw(nv);
        } }, '解答例と比べる')), open ? again() : '');
    }
  }
  draw(old?.v);
  return node;
}

// ---- 入口 ----
const p = new URLSearchParams(location.search);
const page = document.body.dataset.page;
const arg = p.get(page === 'subject' ? 's' : 'q') ?? '';
try {
  if (page !== 'index' && !PATH.test(arg)) throw new Error('bad path');
  await (page === 'index' ? home() : page === 'subject' ? subject(arg) : quiz(arg, p.get('only') === 'wrong'));
} catch (e) {
  console.error(e);
  app.replaceChildren(el('h1', {}, 'ページを開けませんでした'), el('p', {}, '通信を確認して、もう一度読み込んでください。'), el('a', { class: 'btn', href: 'index.html' }, 'ホームへ'));
}
