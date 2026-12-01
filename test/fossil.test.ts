import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
process.env.BEAGLE_HOME = mkdtempSync(join(tmpdir(), 'beagle-fossil-'));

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
});

// The teach, dataset, train, judge path with no MLX: Ollama is a local server that embeds by the
// parity of the item's number, and the trainer is a script that checks the dataset it is given,
// "trains" nearest-centroid on it, and writes the report train.py would.
test('teach, dataset write and judge run end to end against a stub trainer and embedder', async () => {
  const { writeFileSync, readFileSync, chmodSync, existsSync } = await import('node:fs');
  const { createServer } = await import('node:http');
  const sign = (text: string) => (Number(/(\d+)\s*$/.exec(text)?.[1]) % 2 ? 1 : -1);
  const asked: string[] = [];
  const server = createServer((req, res) => {
    let b = ''; req.on('data', d => b += d); req.on('end', () => {
      const input = (JSON.parse(b) as { input: string[] }).input; asked.push(...input);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ embeddings: input.map(t => { const s = sign(t); return [s, -s, s * .5, 1]; }) }));
    });
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  const tools = mkdtempSync(join(tmpdir(), 'stub-trainer-')), js = join(tools, 'stub.mjs'), sh = join(tools, 'python');
  writeFileSync(js, `
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
const a = process.argv.slice(3);
if (a[0] === 'predict') {
  const [, weights, nIn, nCells, raceFile] = a, w = JSON.parse(readFileSync(weights, 'utf8'));
  if (Number(nIn) !== w.dims || Number(nCells) !== w.centroids.length) { console.error('shape mismatch'); process.exit(2); }
  const d = (p, q) => p.reduce((n, v, i) => n + (v - q[i]) ** 2, 0);
  const cells = JSON.parse(readFileSync(raceFile, 'utf8')).x.map(x => w.centroids.map((c, j) => [d(x, c), j]).sort((p, q) => p[0] - q[0])[0][1]);
  console.log(JSON.stringify({ cells }));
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
  process.env.BEAGLE_TRAINER_PYTHON = sh; process.env.OLLAMA_HOST = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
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

test('fossilise refuses to train on too few taught items, before it calls the trainer', async () => {
  const { writeFileSync, chmodSync } = await import('node:fs');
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

test('a fossil stays warm and answers one new item with its most likely places, in order', { skip: !(await import('node:fs')).existsSync(join(import.meta.dirname, '..', 'trainer', '.venv', 'bin', 'python')) && 'no MLX environment' }, async () => {
  const { writeFileSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const { askNetwork, closeFossils } = await import('../src/fossil.ts');
  // a tiny made-up fossil: items near one direction belong to cell 0, the opposite to cell 1
  const dir = mkdtempSync(join(tmpdir(), 'tiny-fossil-')), x: number[][] = [], y: number[] = [];
  for (let i = 0; i < 200; i++) { const s = i % 2 ? 1 : -1; x.push([s + Math.sin(i) * .1, -s, s * .5, Math.cos(i) * .1]); y.push(i % 2); }
  writeFileSync(join(dir, 'dataset.json'), JSON.stringify({ x, y, n_cells: 2 }));
  const py = join(import.meta.dirname, '..', 'trainer', '.venv', 'bin', 'python');
  assert.equal(spawnSync(py, [join(import.meta.dirname, '..', 'trainer', 'train.py'), join(dir, 'dataset.json'), dir, '--epochs', '20']).status, 0);
  const a = await askNetwork(dir, 4, 2, [1, -1, .5, 0]);
  assert.equal(a.top[0].cell, 1); assert.ok(a.top[0].p > .5 && a.top[0].p <= 1);
  assert.equal(a.top.length, 2); assert.ok(a.top[0].p >= a.top[1].p);
  const b = await askNetwork(dir, 4, 2, [-1, 1, -.5, 0]);
  assert.equal(b.top[0].cell, 0, 'the same warm process answers again');
  assert.ok(b.ms < 50, `a warm answer takes ${b.ms} ms`);
  closeFossils();
});
