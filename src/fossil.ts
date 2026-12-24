// Fossils: a winning agent's skill pressed into a small network that runs on this Mac.
// The teacher (an agent) answers unlabelled items; each item is turned into numbers by a local
// embedding model; MLX trains a network to say what the teacher would answer. It chooses between
// cells of the globe for geotagging, and between the distinct answers for any other arena. The
// fossil is then judged on the race items, against the truth and its teacher.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { open, json } from './store.ts';
import { paths } from './paths.ts';
import * as ledger from './ledger.ts';
import { run, RunError } from './runner.ts';
import { getArena, dataOf, gradeSafely, hooks } from './arenas/index.ts';
import type { Arena } from './arenas/types.ts';
import { getVoyage, raceTasks, examplesFor, passing } from './race.ts';
import { km, asPoint, grade, type Truth } from './arenas/geotag/grade.ts';
import { LimitError } from './models/index.ts';
import type { Genome } from './genome.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TRAIN = join(ROOT, 'trainer', 'train.py'), EMBED = 'nomic-embed-text';
// read when used, so a test can point the trainer at a stub and the embedder at a local server
const pyPath = () => process.env.BEAGLE_TRAINER_PYTHON ?? join(ROOT, 'trainer', '.venv', 'bin', 'python');
const ollama = () => process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434';
type P = { lat: number; lon: number };

// Group answers into 1-degree cells; a cell needs `min` answers to stand, and the rest fold into
// the nearest standing cell. Each cell is centred on the mean of its answers.
export function makeCells(pts: P[], min = 3): { centres: P[]; of: number[] } {
  const key = (p: P) => `${Math.floor(p.lat)},${Math.floor(p.lon)}`;
  const groups = new Map<string, number[]>(); pts.forEach((p, i) => groups.set(key(p), [...(groups.get(key(p)) ?? []), i]));
  const standing = [...groups.values()].filter(g => g.length >= min);
  const centre = (ids: number[]) => ({ lat: ids.reduce((n, i) => n + pts[i].lat, 0) / ids.length, lon: ids.reduce((n, i) => n + pts[i].lon, 0) / ids.length });
  let centres = standing.map(centre);
  const of = pts.map(p => { let best = 0, bd = Infinity; centres.forEach((c, j) => { const d = km(p, c); if (d < bd) { bd = d; best = j; } }); return best; });
  // re-centre each cell on everything that ended up in it
  centres = centres.map((c, j) => { const ids = of.flatMap((o, i) => o === j ? [i] : []); return ids.length ? centre(ids) : c; });
  return { centres, of };
}

// What a fossil's network chooses between, learnt from the answers it is trained on.
type LabelSpace = {
  accepts(answer: unknown): boolean;                // a teacher's answer worth learning from
  fromTruth(truth: unknown): unknown | null;        // a true answer, for --with-breeding
  text(shown: string): string;                      // what of an item is embedded
  fit(answers: unknown[]): { labels: unknown[]; of: number[] };   // of[i] is -1 when answer i has no label
};

// Geotag: cells of the globe. The first line shown is the date, which is left out.
const places: LabelSpace = {
  accepts: a => !!asPoint(a),
  fromTruth: t => asPoint((t as Truth | null)?.places?.[0]),
  text: shown => shown.split('\n').slice(1).join(' '),
  fit: answers => { const c = makeCells(answers as P[], 3); return { labels: c.centres, of: c.of }; },
};

// Any other arena: classification over whole answers. Only the fields the arena's answer names
// count, and neither letter case nor key order makes two answers different.
function classes(arena: Arena, min = 3): LabelSpace {
  const schema = arena.answer as { properties?: Record<string, unknown>; required?: string[] };
  const pick = (a: unknown) => schema.properties && a && typeof a === 'object' ? Object.fromEntries(Object.entries(a).filter(([k]) => k in schema.properties!)) : a;
  const key = (a: unknown): string => Array.isArray(a) ? `[${a.map(key).join()}]`
    : a && typeof a === 'object' ? `{${Object.entries(a).sort(([x], [y]) => x.localeCompare(y)).map(([k, v]) => `${JSON.stringify(k)}:${key(v)}`).join()}}`
    : JSON.stringify(typeof a === 'string' ? a.trim().toLowerCase() : a) ?? 'null';
  const valid = hooks(arena).valid;
  return {
    accepts: valid,
    fromTruth: t => valid(t) && (schema.required ?? []).every(k => k in (t as object)) ? t : null,
    text: shown => shown.split('\n').join(' '),
    fit: answers => {
      const picked = answers.map(pick), groups = new Map<string, unknown[]>();
      for (const a of picked) groups.set(key(a), [...(groups.get(key(a)) ?? []), a]);
      const standing = [...groups].filter(([, g]) => g.length >= min), at = new Map(standing.map(([k], j) => [k, j]));
      const of = picked.map(a => at.get(key(a)) ?? -1);
      // a classifier needs answers that come round again; receipts, say, are nearly all different
      if (standing.length < 2 || of.filter(j => j >= 0).length < answers.length / 2) throw new Error(`the answers in ${arena.id} do not repeat enough to fossilise: ${groups.size} different answers in ${answers.length}, ${standing.length} of them given ${min} times or more`);
      return { labels: standing.map(([, g]) => g[0]), of };
    },
  };
}
const spaceOf = (arena: Arena) => arena.data === 'geotag' ? places : classes(arena);

export function judgeScores(fossil: number[], teacherScores: (number | null)[]) {
  // only items the teacher actually ran: an item it never ran says nothing about it
  const keep = teacherScores.map((t, i) => t === null ? -1 : i).filter(i => i >= 0);
  const scores = keep.map(i => fossil[i]), theirs = keep.map(i => teacherScores[i] as number);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const score = mean(scores), teacher = mean(theirs);
  const agreement = mean(scores.map((s, i) => Math.abs(s - theirs[i]) < .1 ? 1 : 0));
  // with no item to compare on, nothing shows it can stand in
  return { score, teacher, agreement, scores, items: scores.length, standsIn: scores.length > 0 && score >= teacher - .05 };
}
// the geotag judgement, from places
export const judgeFossil = (o: { predicted: P[]; truth: Truth[]; teacherScores: (number | null)[] }) =>
  judgeScores(o.predicted.map((p, i) => grade(p, o.truth[i])), o.teacherScores);

async function embed(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 64) {
    const r = await fetch(`${ollama()}/api/embed`, { method: 'POST', body: JSON.stringify({ model: EMBED, input: texts.slice(i, i + 64).map(t => `classification: ${t}`) }) });
    if (!r.ok) throw new Error(`embedding failed: ${r.status}`);
    out.push(...((await r.json()) as { embeddings: number[][] }).embeddings);
  }
  return out;
}
const py = (args: string[]) => new Promise<string>((ok, fail) => { const p = spawn(pyPath(), [TRAIN, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }); let o = '', e = ''; p.stdout.on('data', d => o += d); p.stderr.on('data', d => e += d); p.on('close', c => c === 0 ? ok(o.trim().split('\n').at(-1)!) : fail(new Error(`trainer: ${e.slice(-400)}`))); });

// A fossil kept warm: one Python process per fossil, answering one embedded item per line, so
// an answer costs the network's time and not Python's start-up.
const warm = new Map<string, { p: ChildProcessWithoutNullStreams; queue: ((line: string) => void)[]; ready: Promise<void> }>();
export function askNetwork(dir: string, nIn: number, nCells: number, x: number[]): Promise<{ top: { cell: number; p: number }[]; ms: number }> {
  let w = warm.get(dir);
  if (!w) {
    const p = spawn(pyPath(), [TRAIN, 'serve', join(dir, 'fossil.safetensors'), String(nIn), String(nCells)]);
    const queue: ((line: string) => void)[] = []; let buf = '', ready!: () => void, failed!: (e: Error) => void;
    const readyP = new Promise<void>((ok, fail) => { ready = ok; failed = fail; });
    let err = ''; p.stderr.on('data', d => err += d);
    p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.includes('"ready"')) ready(); else queue.shift()?.(line); } });
    p.on('close', () => { warm.delete(dir); failed(new Error(`the fossil stopped: ${err.slice(-300)}`)); });
    w = { p, queue, ready: readyP }; warm.set(dir, w);
  }
  const ww = w;
  return ww.ready.then(() => new Promise((ok, fail) => {
    ww.queue.push(line => { try { const j = JSON.parse(line); ok({ top: j.top.map(([cell, p]: [number, number]) => ({ cell, p })), ms: j.ms }); } catch (e) { fail(e); } });
    ww.p.stdin.write(JSON.stringify({ x }) + '\n');
  }));
}
export function closeFossils() { for (const w of warm.values()) w.p.kill(); warm.clear(); }

// Ask a voyage's fossil about a news item: embed it here, then the warm network answers.
export async function askFossil(voyageId: string, genomeId: string, text: string) {
  const dir = join(paths.home, 'fossils', `${voyageId}-${genomeId}`);
  const f = JSON.parse(readFileSync(join(dir, 'fossil.json'), 'utf8')) as { centres?: P[]; answers?: unknown[]; cells: number };
  const t0 = performance.now(); const [x] = await embed([f.centres ? text : text.split('\n').join(' ')]); const embedMs = performance.now() - t0;
  const a = await askNetwork(dir, x.length, f.cells, x);
  const timing = { ms: a.ms, embedMs, cells: f.cells };
  if (f.centres) return { top: a.top.map(t => ({ ...f.centres![t.cell], p: t.p })), ...timing };
  // the fossil locker draws places on a chart, and shows `error` in place of an answer it cannot draw
  return { top: a.top.map(t => ({ answer: f.answers![t.cell], p: t.p })), ...timing, error: 'This fossil answers with a choice, not a place, and the fossil locker cannot show it yet.' };
}

// 1. the teacher answers unlabelled items (resumable: answered items are kept). An arena with no
// pool is taught on its learning items, never on race or sealed ones.
export async function teach(voyageId: string, genomeId: string, o: { limit: number; capUsd: number; concurrency?: number; log?: (s: string) => void }) {
  const v = getVoyage(voyageId), db = open(), arena = getArena(v.arena), log = o.log ?? (() => {});
  db.exec(`create table if not exists teachings (voyage text, genome text, task text, answer text, primary key (voyage, genome, task))`);
  const g = json<Genome>((db.prepare('select body from genomes where voyage = ? and id = ?').get(v.id, genomeId) as { body: string } | undefined)?.body, null as unknown as Genome);
  if (!g) throw new Error(`no genome ${genomeId} in ${v.id}`);
  const examples = examplesFor(v.id), space = spaceOf(arena);
  const hasPool = !!db.prepare(`select 1 from tasks where arena = ? and split = 'pool' limit 1`).get(dataOf(v.arena));
  // a learning item the teacher is shown as a worked example, answer and all, teaches nothing
  const shown = new Set(hasPool ? [] : examples.slice(0, g.memory.examples).map(e => JSON.stringify(e.input)));
  const pool = (db.prepare(`select id, input from tasks where arena = ? and split = ? and id not in (select task from teachings where voyage = ? and genome = ?) order by id`).all(dataOf(v.arena), hasPool ? 'pool' : 'breeding', v.id, genomeId) as { id: string; input: string }[])
    .filter(t => !shown.has(JSON.stringify(json(t.input, null)))).slice(0, o.limit);
  const put = db.prepare('insert or replace into teachings (voyage, genome, task, answer) values (?, ?, ?, ?)');
  let spent = 0, done = 0, next = 0;
  // each worker retries its own item; the teaching cap and the voyage's cap both hold
  const worker = async () => {
    while (next < pool.length && spent < o.capUsd && ledger.spent(v.id) < v.settings.capVoyage) {
      const t = pool[next++];
      for (let attempt = 0; attempt < 5; attempt++) {
        try { const r = await run(g, { id: t.id, input: json(t.input, null) }, arena, { examples }); spent += r.usd; ledger.add({ voyage: v.id, generation: null, kind: 'teach', model: g.model, usd: r.usd, ms: r.ms }); if (space.accepts(r.answer)) put.run(v.id, genomeId, t.id, JSON.stringify(r.answer)); break; }
        catch (e) { const paid = e instanceof RunError ? e.spent : 0; if (paid) { spent += paid; ledger.add({ voyage: v.id, generation: null, kind: 'teach', model: g.model, usd: paid, ms: 0 }); } const c = e instanceof RunError ? e.cause : e; if (!(c instanceof LimitError || passing(c))) break; await new Promise(r => setTimeout(r, 30_000 * 2 ** attempt)); }
      }
      if (++done % 100 === 0) log(`  taught ${done} of ${pool.length}, $${spent.toFixed(2)}`);
    }
  };
  await Promise.all(Array.from({ length: o.concurrency ?? 4 }, worker));
  return { taught: (db.prepare('select count(*) n from teachings where voyage = ? and genome = ?').get(v.id, genomeId) as { n: number }).n, spent };
}

// 2 and 3. embed, train, and judge on the race items; the fossil and its report are stored
export async function fossilise(voyageId: string, genomeId: string, o: { epochs?: number; withBreeding?: boolean; log?: (s: string) => void } = {}) {
  const v = getVoyage(voyageId), db = open(), arena = getArena(v.arena), log = o.log ?? (() => {});
  if (!existsSync(pyPath())) throw new Error('the training environment is not set up: see trainer/README');
  const rows = db.prepare(`select t.id, t.input, te.answer from teachings te join tasks t on t.id = te.task where te.voyage = ? and te.genome = ?`).all(v.id, genomeId) as { id: string; input: string; answer: string }[];
  if (rows.length < 200) throw new Error(`only ${rows.length} taught items; teach at least 200 first`);
  // the teacher's answers; and, if asked, the breeding items it did not answer, with their truth
  const space = spaceOf(arena), answered = new Set(rows.map(r => r.id));
  const breeding = (o.withBreeding ? (db.prepare(`select id, input, truth from tasks where arena = ? and split = 'breeding'`).all(dataOf(v.arena)) as { id: string; input: string; truth: string }[]) : [])
    .flatMap(b => { const answer = answered.has(b.id) ? null : space.fromTruth(json(b.truth, null)); return answer === null ? [] : [{ input: b.input, answer }]; });
  const embedded = (input: string) => space.text(arena.show(json(input, null)));
  const { labels, of } = space.fit([...rows.map(r => JSON.parse(r.answer) as unknown), ...breeding.map(b => b.answer)]);
  // an answer too rare to be a label leaves its item out
  const inputs = [...rows, ...breeding].map(r => r.input), kept = of.flatMap((c, i) => c >= 0 ? [i] : []);
  const texts = kept.map(i => embedded(inputs[i]));
  log(`  ${rows.length} taught items${breeding.length ? ` and ${breeding.length} breeding items` : ''} in ${labels.length} ${space === places ? 'cells' : 'classes'}${kept.length < of.length ? `, ${of.length - kept.length} left out for rare answers` : ''}; embedding on this Mac...`);
  const X = await embed(texts);
  const dir = join(paths.home, 'fossils', `${v.id}-${genomeId}`); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'dataset.json'), JSON.stringify({ x: X, y: kept.map(i => of[i]), n_cells: labels.length }));
  log('  training with MLX...');
  await py([join(dir, 'dataset.json'), dir, '--epochs', String(o.epochs ?? 40)]);
  // the full report, with the training curve, is on disk; the printed one leaves the curve out
  const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'));
  // judge on the race items: the fossil's answer is its label (for geotag, its cell's centre)
  const race = raceTasks(v), raceX = await embed(race.map(t => embedded(t.input)));
  writeFileSync(join(dir, 'race.json'), JSON.stringify({ x: raceX }));
  const pred = JSON.parse(await py(['predict', join(dir, 'fossil.safetensors'), String(X[0].length), String(labels.length), join(dir, 'race.json')]));
  const teacherScores = race.map(t => (db.prepare('select score from runs where voyage = ? and genome = ? and task = ? order by generation desc limit 1').get(v.id, genomeId, t.id) as { score: number } | undefined)?.score ?? null);
  const judged = judgeScores(await Promise.all(race.map((t, i) => gradeSafely(arena, labels[pred.cells[i]], json(t.truth, null)))), teacherScores);
  const embedMs = await (async () => { const t0 = Date.now(); await embed([texts[0]]); return Date.now() - t0; })();
  const t = db.prepare('select avg(usd) usd, avg(ms) ms from runs where voyage = ? and genome = ?').get(v.id, genomeId) as { usd: number; ms: number };
  const name = json<{ name?: string }>((db.prepare('select body from genomes where voyage = ? and id = ? limit 1').get(v.id, genomeId) as { body: string } | undefined)?.body ?? '{}', {}).name ?? genomeId;
  const record = { voyage: v.id, genome: genomeId, name, teacher_ms: t.ms ?? 0, teacher_usd: t.usd ?? 0, at: new Date().toISOString(), taught: rows.length, breeding: breeding.length, items: texts.length, cells: labels.length, ...report, embed_ms: embedMs, race: { score: judged.score, teacher: judged.teacher, agreement: judged.agreement, standsIn: judged.standsIn, items: judged.items } };
  writeFileSync(join(dir, 'fossil.json'), JSON.stringify({ ...record, ...(space === places ? { centres: labels } : { answers: labels }) }, null, 1));
  db.exec(`create table if not exists fossils (voyage text, genome text, at text, record text, primary key (voyage, genome))`);
  db.prepare('insert or replace into fossils (voyage, genome, at, record) values (?, ?, ?, ?)').run(v.id, genomeId, record.at, JSON.stringify(record));
  return record;
}
