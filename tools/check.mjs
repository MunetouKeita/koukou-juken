// 問題データの点検: node tools/check.mjs
import fs from 'node:fs';
const root = new URL('../content/', import.meta.url);
const read = p => JSON.parse(fs.readFileSync(new URL(p + '.json', root), 'utf8'));
let bad = 0, n = 0;
const ng = (id, m) => { bad++; console.log('NG', id, m); };
for (const s of read('subjects').subjects) for (const sec of read(s.id + '/index').sections) for (const x of sec.sets) {
  const o = read(x.id);
  if (o.id !== x.id) ng(x.id, 'idが違う');
  for (const m of JSON.stringify(o).matchAll(/"fig":"([a-z]+)"/g)) if (!fs.existsSync(new URL(`../assets/fig/${m[1]}.svg`, root))) ng(x.id, '図がない ' + m[1]);
  if (o.blocks) { if (x.count !== 1) ng(x.id, 'ノートの件数'); continue; }
  if (o.questions.length !== x.count) ng(x.id, '問題数が一覧と違う');
  const text = (o.passage?.text ?? []).join('\n').replace(/\{([^|{}]+)\|[^{}]+\}/g, '$1');
  o.questions.forEach((q, i) => {
    n++; const id = `${x.id} 問${i + 1}`;
    if (!q.prompt || !q.why) ng(id, '問題文か解説がない');
    if (q.type === 'choice') {
      if (!(q.answer >= 0 && q.answer < q.choices.length)) ng(id, '正解番号');
      if (q.from && (q.from.length !== q.choices.length || q.from[q.answer] !== null)) ng(id, '誤答の説明');
      if (new Set(q.choices).size !== q.choices.length) ng(id, '選択肢の重複');
    } else if (q.type === 'text') { if (!q.accept?.length) ng(id, '正解がない'); }
    else if (q.type === 'write') {
      const l = [...q.model].length; if (l < q.min || l > q.max) ng(id, `解答例が${l}字`);
      if (!q.checks?.length) ng(id, 'チェック項目がない');
    } else ng(id, '種類');
    if (o.passage) for (const m of q.prompt.matchAll(/\[\[[^\]]+?\]\]/g)) {
      if (!text.includes(m[0].replace(/\{([^|{}]+)\|[^{}]+\}/g, '$1'))) ng(id, '傍線が本文にない ' + m[0]);
    }
  });
}
const plan = read('plan'), seen = new Set(read('subjects').subjects.flatMap(s => read(s.id + '/index').sections.flatMap(c => c.sets.map(x => x.id))));
const used = plan.steps.flatMap(s => [...s.main, ...s.side]);
for (const id of used) if (!seen.has(id)) ng(id, '計画にあるが一覧にない');
if (new Set(used).size !== used.length) ng('plan', '計画の重複');
console.log(`${n}問を点検、問題 ${bad}件`);
process.exit(bad ? 1 : 0);
