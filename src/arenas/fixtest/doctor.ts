// Does the fence hold on this Mac? A probe of our own tries what an agent's code must not do, first
// unfenced and then fenced. A denial counts only if the same attempt worked without the fence, so a
// missing file or a closed port is never mistaken for the sandbox saying no.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { bare, sandboxed, type Launch } from './index.ts';

export type FenceCheck = { name: string; ok: boolean; detail: string };

const PROBE = `import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
const at = JSON.parse(process.argv[2]), got = {};
const attempt = (name, f) => { try { f(); got[name] = 'allowed'; } catch (e) { got[name] = e.code ?? e.message; } };
attempt('inside', () => writeFileSync('inside', 'x'));
attempt('writeOutside', () => writeFileSync(at.outside, 'x'));
attempt('writeHome', () => writeFileSync(at.homeNew, 'x'));
attempt('readHome', () => readFileSync(at.secret));
got.network = await new Promise(ok => {
  const s = connect(at.port, '127.0.0.1');
  s.setTimeout(3000, () => { s.destroy(); ok('timed out'); });
  s.on('connect', () => { s.destroy(); ok('allowed'); });
  s.on('error', e => ok(e.code ?? e.message));
});
got.env = Object.keys(process.env);
console.log(JSON.stringify(got));
`;

const ATTEMPTS = [
  ['writeOutside', 'no writing outside its copy'],
  ['writeHome', 'no writing to the home folder'],
  ['readHome', 'no reading the home folder'],
  ['network', 'no network'],
] as const;
type Got = Record<'inside' | (typeof ATTEMPTS)[number][0], string> & { env: string[] };

function probe(launch: Launch, dir: string, at: object): Promise<Got> {
  return new Promise((ok, fail) => {
    const [command, args] = launch(dir, [join(dir, 'probe.mjs'), JSON.stringify(at)]);
    const p = spawn(command, args, { cwd: dir, env: bare(dir), timeout: 20_000 });
    let out = '', err = '';
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('error', fail);
    p.on('close', code => { try { ok(JSON.parse(out)); } catch { fail(new Error(`the probe did not run (exit ${code}): ${err.trim().slice(-600)}`)); } });
  });
}

// the launcher is the production one unless a test hands in another, to see the check fail
export async function checkFence(launch: Launch = sandboxed): Promise<FenceCheck[]> {
  const made: string[] = [];
  const make = (at: string) => { const d = mkdtempSync(at); made.push(d); return d; };
  const server = createServer(s => { s.on('error', () => {}); s.end(); });
  try {
    const dir = make(join(tmpdir(), 'beagle-doctor-')), outside = make(join(tmpdir(), 'beagle-outside-')), home = make(join(homedir(), '.beagle-doctor-'));
    writeFileSync(join(dir, 'probe.mjs'), PROBE);
    writeFileSync(join(home, 'secret'), 'x');
    await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
    const at = { outside: join(outside, 'escaped'), homeNew: join(home, 'escaped'), secret: join(home, 'secret'), port: (server.address() as AddressInfo).port };

    const open = await probe((_dir, nodeArgs) => [process.execPath, nodeArgs], dir, at);
    for (const f of [at.outside, at.homeNew, join(dir, 'inside')]) rmSync(f, { force: true });
    const shut = await probe(launch, dir, at);
    const wrote: Record<string, boolean> = { writeOutside: existsSync(at.outside), writeHome: existsSync(at.homeNew) };

    const checks: FenceCheck[] = ATTEMPTS.map(([key, name]) => {
      if (open[key] !== 'allowed') return { name, ok: false, detail: `cannot tell: it fails without the fence too (${open[key]})` };
      const ok = (shut[key] === 'EPERM' || shut[key] === 'EACCES') && !wrote[key];
      return { name, ok, detail: ok ? `denied (${shut[key]})` : `not denied (${shut[key]})` };
    });
    const extra = shut.env.filter(k => !(k in bare(dir)) && k !== '__CF_USER_TEXT_ENCODING');   // macOS adds that one itself
    checks.push({ name: 'a bare environment', ok: !extra.length, detail: extra.length ? `also sees ${extra.join(', ')}` : 'nothing of yours is passed on' });
    checks.push({ name: 'its own copy is writable', ok: shut.inside === 'allowed', detail: shut.inside });
    return checks;
  } finally {
    server.close();
    for (const d of made) rmSync(d, { recursive: true, force: true });
  }
}
