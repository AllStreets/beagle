// An agent, written down as data: what it is told, which model runs it, which tools it may
// use, how its steps are wired, and how many worked examples it is shown. Data can be diffed,
// crossed and stored, which is what lets Beagle breed agents.
export type Shape = 'single' | 'plan-then-answer' | 'self-check' | 'vote' | 'sub-agents';
// A sub-agent is a named prompt the main agent consults before it answers.
export type SubAgent = { name: string; prompt: string };
export type Genome = {
  id: string;
  name: string;
  model: string;                              // claude:<name>, ollama:<name> or mlx:<name>
  instructions: string;
  tools: string[];
  workflow: { shape: Shape; n?: number; agents?: SubAgent[] };     // n: how many answers a vote takes; agents: the sub-agents
  memory: { examples: number };               // worked examples from the breeding split
};

export const TOOLS = ['lookup_place'];
const SHAPES: Shape[] = ['single', 'plan-then-answer', 'self-check', 'vote', 'sub-agents'];

// tools: the names this genome's arena offers (geotagging's lookup by default)
export function validate(x: unknown, tools: string[] = TOOLS): Genome {
  const g = x as Genome;
  if (!g || typeof g !== 'object') throw new Error('not a genome');
  const bad = (why: string) => { throw new Error(`genome "${g.name ?? g.id ?? '?'}": ${why}`); };
  if (!g.id || !g.name) bad('needs an id and a name');
  if (typeof g.model !== 'string' || !/^(claude|ollama|mlx):\S+$/.test(g.model)) bad('model must be claude:<name>, ollama:<name> or mlx:<name>');
  if (typeof g.instructions !== 'string' || !g.instructions.trim()) bad('instructions are empty');
  if (!Array.isArray(g.tools)) bad('tools must be a list');
  for (const t of g.tools) if (!tools.includes(t)) bad(`unknown tool "${t}"${tools.length ? ` (this arena has ${tools.join(', ')})` : ' (this arena has no tools)'}`);
  if (!g.workflow || !SHAPES.includes(g.workflow.shape)) bad(`workflow shape must be one of ${SHAPES.join(', ')}`);
  if (g.workflow.shape === 'vote') {
    if (g.workflow.n === undefined) bad('a vote needs n, how many answers it takes');
    if (!Number.isInteger(g.workflow.n) || g.workflow.n! < 2 || g.workflow.n! > 7) bad('n must be 2 to 7');
  }
  if (g.workflow.shape === 'sub-agents') {
    const a = g.workflow.agents;
    if (!Array.isArray(a) || a.length < 1 || a.length > 4) bad('sub-agents needs agents, a list of 1 to 4 named prompts');
    const names = new Set<string>();
    for (const s of a!) {
      if (!s || typeof s.name !== 'string' || !s.name.trim()) bad('every sub-agent needs a name');
      if (typeof s.prompt !== 'string' || !s.prompt.trim()) bad(`sub-agent "${s.name}" has an empty prompt`);
      if (names.has(s.name)) bad(`sub-agent name "${s.name}" is used twice`);
      names.add(s.name);
    }
  }
  if (!g.memory || !Number.isInteger(g.memory.examples) || g.memory.examples < 0 || g.memory.examples > 8) bad('examples must be 0 to 8');
  return g;
}
