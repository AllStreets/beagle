import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
process.env.BEAGLE_HOME = mkdtempSync(join(tmpdir(), 'beagle-fossil-'));

// MLX is present when the trainer's Python (trainer/.venv, or BEAGLE_TRAINER_PYTHON) can import it
const TRAINER_PY = process.env.BEAGLE_TRAINER_PYTHON ?? join(import.meta.dirname, '..', 'trainer', '.venv', 'bin', 'python');
const noMlx = spawnSync(TRAINER_PY, ['-c', 'import mlx.core']).status !== 0 && 'no MLX environment';

// a local server in Ollama's place, embedding an item by the parity of its number
const sign = (text: string) => (Number(/(\d+)\s*$/.exec(text)?.[1]) % 2 ? 1 : -1);
async function stubEmbedder() {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    let b = ''; req.on('data', d => b += d); req.on('end', () => {
      const input = (JSON.parse(b) as { input: string[] }).input; asked.push(...input);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ embeddings: input.map(t => { const s = sign(t); return [s, -s, s * .5, 1]; }) }));
    });
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  return { server, asked, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
}

// a script in the trainer's Python's place: it checks the dataset it is given, "trains"
// nearest-centroid on it, writes the report train.py would, and predicts and serves from that
function stubTrainer() {
  const tools = mkdtempSync(join(tmpdir(), 'stub-trainer-')), js = join(tools, 'stub.mjs'), sh = join(tools, 'python');
  writeFileSync(js, `
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
const a = process.argv.slice(3);
const nearest = (w, x) => w.centroids.map((c, j) => [x.reduce((n, v, i) => n + (v - c[i]) ** 2, 0), j]).sort((p, q) => p[0] - q[0]).map(p => p[1]);
if (a[0] === 'serve') {
  const w = JSON.parse(readFileSync(a[1], 'utf8'));
  console.log('{"ready": true}');
  process.stdin.on('data', d => console.log(JSON.stringify({ top: nearest(w, JSON.parse(d).x).map((j, rank) => [j, rank ? 0 : 1]), ms: 0 })));
} else if (a[0] === 'predict') {
  const [, weights, nIn, nCells, raceFile] = a, w = JSON.parse(readFileSync(weights, 'utf8'));
  if (Number(nIn) !== w.dims || Number(nCells) !== w.centroids.length) { console.error('shape mismatch'); process.exit(2); }
  console.log(JSON.stringify({ cells: JSON.parse(readFileSync(raceFile, 'utf8')).x.map(x => nearest(w, x)[0]) }));
} else {
  const [dataset, dir, flag, epochs] = a, ds = JSON.parse(readFileSync(dataset, 'utf8'));
  if (!Array.isArray(ds.x) || ds.x.length !== ds.y.length || !ds.x.length || !(ds.n_cells > 0) || ds.x.some(r => r.length !== ds.x[0].length) || ds.y.some(c => !Number.isInteger(c) || c < 0 || c >= ds.n_cells)) { console.error('bad dataset'); process.exit(2); }
  const dims = ds.x[0].length, sums = Array.from({ length: ds.n_cells }, () => new Array(dims).fill(0)), n = new Array(ds.n_cells).fill(0);
  ds.x.forEach((r, i) => { n[ds.y[i]]++; r.forEach((v, k) => sums[ds.y[i]][k] += v); });
  writeFileSync(join(dir, 'fossil.safetensors'), JSON.stringify({ dims, centroids: sums.map((s, j) => s.map(v => v / Math.max(1, n[j]))) }));
  writeFileSync(join(dir, 'report.json'), JSON.stringify({ epochs: Number(epochs), accuracy: 1, curve: [1, 0.5] }));
  appendFileSync(join(dir, 'calls.log'), a.join(' ') + '\\n');
  console.log('trained');
}`);
  writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`); chmodSync(sh, 0o755);
  return sh;
}

test('answers are grouped into cells of the globe; rare cells fold into their nearest common one', async () => {
  const { makeCells } = await import('../src/fossil.ts');
  const pts = [{ lat: 49.4, lon: 8.4 }, { lat: 49.6, lon: 8.3 }, { lat: 32.8, lon: 35.0 }, { lat: 32.9, lon: 35.1 }, { lat: 33.4, lon: 35.6 }];
  const c = makeCells(pts, 2);
  assert.equal(c.centres.length, 2, 'two cells hold two or more answers');
  assert.equal(c.of[4], c.of[2], 'the lone answer near Haifa joins the Haifa cell');
  const haifa = c.centres[c.of[2]];
  assert.ok(Math.abs(haifa.lat - 33.03) < .05, 'a cell is centred on the mean of its answers');
});

test('the fossil is judged on the race items against the truth, and its teacher on the same items', async () => {
  const { judgeFossil } = await import('../src/fossil.ts');
  const truth = [{ places: [{ name: 'A', lat: 10, lon: 10 }] }, { places: [{ name: 'B', lat: 50, lon: 8 }] }];
  const r = judgeFossil({ predicted: [{ lat: 10, lon: 10 }, { lat: 20, lon: 20 }], truth, teacherScores: [1, 1] });
  assert.equal(r.score, .5); assert.equal(r.teacher, 1);
  assert.equal(r.agreement, .5, 'it matches its teacher on one of two');
  assert.equal(r.standsIn, false, 'more than 5 points behind its teacher, so it does not stand in');
  assert.equal(judgeFossil({ predicted: [{ lat: 10, lon: 10 }], truth, teacherScores: [null] }).standsIn, false, 'with nothing to compare on, it does not stand in');
});

// The teach, dataset, train, judge path with no MLX, on the two stubs above
test('teach, dataset write and judge run end to end against a stub trainer and embedder', async () => {
  const { server, asked, url } = await stubEmbedder();
  process.env.BEAGLE_TRAINER_PYTHON = stubTrainer(); process.env.OLLAMA_HOST = url;
  try {
    const store = await import('../src/store.ts'), M = await import('../src/models/index.ts'), R = await import('../src/race.ts'), F = await import('../src/fossil.ts');
    const db = store.open(), put = db.prepare('insert into tasks (id, arena, split, input, truth, meta) values (?, ?, ?, ?, ?, ?)');
    const at = (i: number) => (i % 2 ? { name: 'B', lat: 50, lon: 8 } : { name: 'A', lat: 10, lon: 10 });
    for (let i = 0; i < 210; i++) put.run(`p${i}`, 'geotag', 'pool', JSON.stringify({ text: `pool item ${i}`, date: '2024-03-01' }), null, '{}');
    for (let i = 0; i < 4; i++) put.run(`fr${i}`, 'geotag', 'race', JSON.stringify({ text: `race item ${i}`, date: '2024-06-01' }), JSON.stringify({ places: [at(i)] }), '{}');
    for (let i = 0; i < 2; i++) { put.run(`fb${i}`, 'geotag', 'breeding', JSON.stringify({ text: `breeding item ${i}`, date: '2024-01-01' }), JSON.stringify({ places: [at(i)] }), '{}'); put.run(`fs${i}`, 'geotag', 'sealed', JSON.stringify({ text: `sealed item ${i}`, date: '2025-05-01' }), JSON.stringify({ places: [at(i)] }), '{}'); }
    const v = R.startVoyage('geotag', { raceTasks: 4, capVoyage: 100 });
    const genome = { id: 'teacher', name: 'Teacher', model: 'claude:teacher', instructions: 'Answer.', tools: [], workflow: { shape: 'single' as const }, memory: { examples: 0 } };
    db.prepare('insert into genomes (id, voyage, generation, parent_ids, body, reason) values (?, ?, 0, ?, ?, null)').run(genome.id, v.id, '[]', JSON.stringify(genome));
    // the teacher answers each item in the place its number says: even items near A, odd near B
    M.setDriver(async (_p, _n, turns) => { const p = at(sign(turns[1].content) === 1 ? 1 : 0); return { text: JSON.stringify({ action: 'answer', answer: { lat: p.lat, lon: p.lon } }), usd: .001, ms: 1 }; });
    const taught = await F.teach(v.id, genome.id, { limit: 210, capUsd: 10, concurrency: 2 });
    assert.equal(taught.taught, 210);
    // the teacher's own scores on the race items, as a race would have stored them
    for (let i = 0; i < 4; i++) db.prepare('insert into runs (id, voyage, generation, genome, task, answer, score, trace, usd, ms, status, at) values (?, ?, 0, ?, ?, null, 1, ?, .001, 1, ?, ?)').run(`run${i}`, v.id, genome.id, `fr${i}`, '[]', 'done', new Date().toISOString());
    const logs: string[] = [];
    const rec = await F.fossilise(v.id, genome.id, { epochs: 7, log: s => logs.push(s) });
    // the dataset written for train.py: one embedding per taught item, one cell per item, two cells
    const dir = join(process.env.BEAGLE_HOME!, 'fossils', `${v.id}-${genome.id}`);
    const ds = JSON.parse(readFileSync(join(dir, 'dataset.json'), 'utf8')) as { x: number[][]; y: number[]; n_cells: number };
    assert.equal(ds.x.length, 210); assert.equal(ds.y.length, 210); assert.equal(ds.n_cells, 2);
    assert.ok(ds.x.every(r => r.length === 4));
    assert.ok(ds.x.every((r, i) => ds.y[i] === ds.y[ds.x.findIndex(q => q[0] === r[0])]), 'items embedded alike share a cell');
    assert.ok(asked.every(t => t.startsWith('classification: ')), 'items are embedded with the classification prefix');
    assert.ok(!asked.some(t => t.includes('2024-03-01')), 'the date line is left out of the embedded text');
    assert.match(readFileSync(join(dir, 'calls.log'), 'utf8'), /dataset\.json .* --epochs 7/);
    // the report it reads back, and the judgement on the race items
    assert.equal(rec.epochs, 7); assert.equal(rec.accuracy, 1); assert.deepEqual(rec.curve, [1, 0.5]);
    assert.equal(rec.taught, 210); assert.equal(rec.cells, 2);
    assert.deepEqual(rec.race, { score: 1, teacher: 1, agreement: 1, standsIn: true, items: 4 });
    assert.ok(existsSync(join(dir, 'race.json')));
    const stored = JSON.parse(readFileSync(join(dir, 'fossil.json'), 'utf8')) as { centres: { lat: number; lon: number }[]; race: { items: number } };
    assert.equal(stored.centres.length, 2); assert.equal(stored.race.items, 4);
    const row = db.prepare('select record from fossils where voyage = ? and genome = ?').get(v.id, genome.id) as { record: string };
    assert.equal(JSON.parse(row.record).race.standsIn, true);
    assert.ok(logs.some(l => l.includes('2 cells')));
  } finally {
    (await import('../src/models/index.ts')).setDriver(null);
    delete process.env.BEAGLE_TRAINER_PYTHON; delete process.env.OLLAMA_HOST;
    await new Promise(ok => server.close(ok));
  }
});

// An arena with no places and no pool: the answer is one of two days, set by the item's number.
// It is taught on its learning items and fossilised as a choice between the answers.
async function fossiliseDays(id: string, python: string) {
  const { server, url } = await stubEmbedder();
  process.env.BEAGLE_TRAINER_PYTHON = python; process.env.OLLAMA_HOST = url;
  const M = await import('../src/models/index.ts'), A = await import('../src/arenas/index.ts'), F = await import('../src/fossil.ts');
  try {
    const store = await import('../src/store.ts'), R = await import('../src/race.ts');
    const day = (i: number) => (i % 2 ? 'Tuesday' : 'Monday');
    A.registerArena({ id, data: id, name: 'Days', describe: 'Name the day.', answer: { type: 'object', required: ['day'], properties: { day: { type: 'string' } } }, tools: [], show: i => i as string, grade: (a, t) => (a as { day?: string } | null)?.day?.toLowerCase() === (t as { day: string }).day.toLowerCase() ? 1 : 0 });
    const db = store.open(), put = db.prepare('insert into tasks (id, arena, split, input, truth, meta) values (?, ?, ?, ?, ?, ?)');
    const add = (split: string, n: number) => { for (let i = 0; i < n; i++) put.run(`${id}:${split}${i}`, id, split, JSON.stringify(`${split} item ${i}`), JSON.stringify({ day: day(i) }), '{}'); };
    add('breeding', 240); add('race', 4); add('sealed', 4);
    const v = R.startVoyage(id, { raceTasks: 4, capVoyage: 100 });
    const genome = { id: 'teacher', name: 'Teacher', model: 'claude:teacher', instructions: 'Answer.', tools: [], workflow: { shape: 'single' as const }, memory: { examples: 2 } };
    db.prepare('insert into genomes (id, voyage, generation, parent_ids, body, reason) values (?, ?, 0, ?, ?, null)').run(genome.id, v.id, '[]', JSON.stringify(genome));
    const asked: string[] = [];
    // the teacher writes its days in two cases and adds a field the arena never asked for
    M.setDriver(async (_p, _n, turns) => { asked.push(turns[1].content); const i = Number(/\d+$/.exec(turns[1].content)![0]); return { text: JSON.stringify({ action: 'answer', answer: { day: i % 3 ? day(i) : day(i).toLowerCase(), why: `item ${i}` } }), usd: .001, ms: 1 }; });
    const taught = await F.teach(v.id, genome.id, { limit: 500, capUsd: 10 });
    assert.equal(taught.taught, 238, 'every learning item but the two shown as worked examples');
    assert.ok(asked.every(t => t.startsWith('breeding ')), 'race and sealed items are never taught');
    for (let i = 0; i < 4; i++) db.prepare('insert into runs (id, voyage, generation, genome, task, answer, score, trace, usd, ms, status, at) values (?, ?, 0, ?, ?, null, 1, ?, .001, 1, ?, ?)').run(`${id}-run${i}`, v.id, genome.id, `${id}:race${i}`, '[]', 'done', new Date().toISOString());
    const rec = await F.fossilise(v.id, genome.id, { epochs: 20, withBreeding: true });
    assert.equal(rec.cells, 2, 'two answers, whatever their case or extra fields');
    assert.equal(rec.breeding, 2, 'only the learning items the teacher did not answer are added');
    assert.deepEqual(rec.race, { score: 1, teacher: 1, agreement: 1, standsIn: true, items: 4 });
    const dir = join(process.env.BEAGLE_HOME!, 'fossils', `${v.id}-${genome.id}`);
    const stored = JSON.parse(readFileSync(join(dir, 'fossil.json'), 'utf8')) as { answers: { day: string }[]; centres?: unknown };
    assert.equal(stored.centres, undefined);
    assert.deepEqual(stored.answers.map(a => a.day.toLowerCase()).sort(), ['monday', 'tuesday']);
    const a = await F.askFossil(v.id, genome.id, 'new item 7');
    assert.equal((a.top[0] as unknown as { answer: { day: string } }).answer.day.toLowerCase(), 'tuesday');
    // answers that never come round again cannot be classes
    db.prepare(`update teachings set answer = json_object('day', task) where voyage = ?`).run(v.id);
    await assert.rejects(F.fossilise(v.id, genome.id), /do not repeat enough/);
    return rec;
  } finally {
    F.closeFossils(); M.setDriver(null); A.unregisterArena(id);
    delete process.env.BEAGLE_TRAINER_PYTHON; delete process.env.OLLAMA_HOST;
    await new Promise(ok => server.close(ok));
  }
}

test('an arena with no places or pool is taught and fossilised as a choice between answers', async () => {
  await fossiliseDays('days-stub', stubTrainer());
});

test('trainer/train.py trains, predicts and serves a fossil with MLX', { skip: noMlx }, async () => {
  const rec = await fossiliseDays('days-mlx', TRAINER_PY) as unknown as { epochs: number; curve: unknown[]; bytes: number };
  assert.equal(rec.epochs, 20); assert.equal(rec.curve.length, 20); assert.ok(rec.bytes > 0);
});

test('fossilise refuses to train on too few taught items, before it calls the trainer', async () => {
  const bad = join(mkdtempSync(join(tmpdir(), 'bad-trainer-')), 'python');
  writeFileSync(bad, '#!/bin/sh\necho "no metal device" >&2\nexit 3\n'); chmodSync(bad, 0o755);
  process.env.BEAGLE_TRAINER_PYTHON = bad;
  try {
    const store = await import('../src/store.ts'), R = await import('../src/race.ts'), F = await import('../src/fossil.ts');
    const db = store.open(), put = db.prepare('insert or ignore into tasks (id, arena, split, input, truth, meta) values (?, ?, ?, ?, ?, ?)');
    for (let i = 0; i < 2; i++) { put.run(`gr${i}`, 'geotag', 'race', JSON.stringify({ text: `race item ${i}`, date: '2024-06-01' }), JSON.stringify({ places: [{ name: 'A', lat: 10, lon: 10 }] }), '{}'); }
    const v = R.startVoyage('geotag', { raceTasks: 2, capVoyage: 100 });
    await assert.rejects(F.fossilise(v.id, 'nobody'), /only 0 taught items/);
  } finally { delete process.env.BEAGLE_TRAINER_PYTHON; }
});

test('a fossil stays warm and answers one new item with its most likely places, in order', { skip: noMlx }, async () => {
  const { askNetwork, closeFossils } = await import('../src/fossil.ts');
  // a tiny made-up fossil: items near one direction belong to cell 0, the opposite to cell 1
  const dir = mkdtempSync(join(tmpdir(), 'tiny-fossil-')), x: number[][] = [], y: number[] = [];
  for (let i = 0; i < 200; i++) { const s = i % 2 ? 1 : -1; x.push([s + Math.sin(i) * .1, -s, s * .5, Math.cos(i) * .1]); y.push(i % 2); }
  writeFileSync(join(dir, 'dataset.json'), JSON.stringify({ x, y, n_cells: 2 }));
  assert.equal(spawnSync(TRAINER_PY, [join(import.meta.dirname, '..', 'trainer', 'train.py'), join(dir, 'dataset.json'), dir, '--epochs', '20']).status, 0);
  const a = await askNetwork(dir, 4, 2, [1, -1, .5, 0]);
  assert.equal(a.top[0].cell, 1); assert.ok(a.top[0].p > .5 && a.top[0].p <= 1);
  assert.equal(a.top.length, 2); assert.ok(a.top[0].p >= a.top[1].p);
  const b = await askNetwork(dir, 4, 2, [-1, 1, -.5, 0]);
  assert.equal(b.top[0].cell, 0, 'the same warm process answers again');
  assert.ok(b.ms < 50, `a warm answer takes ${b.ms} ms`);
  closeFossils();
});
