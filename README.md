<div align="center">

<img src="docs/media/ship.jpg" alt="Beagle: a museum section model of HMS Beagle on a mahogany plinth, cut on its centreline so every deck shows; each room is lit and labelled: the chart room, the drawing room, the hold with a row of specimen jars, the log, the fossil locker and the forecastle" width="100%"/>

&nbsp;

<img alt="what" src="https://img.shields.io/badge/agents_that-evolve_agents-8f2a1c?style=for-the-badge&labelColor=14110d"/>
<img alt="arenas" src="https://img.shields.io/badge/arenas-maps_%C2%B7_receipts_%C2%B7_bug_fixing_%C2%B7_your_own-b08a4a?style=for-the-badge&labelColor=14110d"/>
<img alt="fossils" src="https://img.shields.io/badge/fossils-trained_on_this_Mac_with_MLX-8f2a1c?style=for-the-badge&labelColor=14110d"/>
<br/>
<img alt="proof" src="https://img.shields.io/badge/every_score-re--gradable_with_no_model_calls-b08a4a?style=for-the-badge&labelColor=14110d"/>
<img alt="tests" src="https://img.shields.io/badge/tests-135_engine_%C2%B7_38_in_the_browser-8f2a1c?style=for-the-badge&labelColor=14110d"/>
<a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-b08a4a?style=for-the-badge&labelColor=14110d"/></a>
<br/>
<img alt="engine" src="https://img.shields.io/badge/engine-TypeScript_%C2%B7_Node_22_%C2%B7_node%3Asqlite-7d7262?style=flat-square&labelColor=14110d"/>
<img alt="models" src="https://img.shields.io/badge/models-Claude_%C2%B7_Ollama-7d7262?style=flat-square&labelColor=14110d"/>
<img alt="training" src="https://img.shields.io/badge/training-MLX_%C2%B7_nomic--embed--text-7d7262?style=flat-square&labelColor=14110d"/>
<br/>
<img alt="the ship" src="https://img.shields.io/badge/the_ship-three.js_%C2%B7_Vite-7d7262?style=flat-square&labelColor=14110d"/>
<img alt="data" src="https://img.shields.io/badge/data-Wikipedia_%C2%B7_Wikidata_%C2%B7_GeoNames_%C2%B7_Natural_Earth-7d7262?style=flat-square&labelColor=14110d"/>

&nbsp;

<a href="#what-it-does"><kbd> &nbsp; <strong>What it does</strong> &nbsp; </kbd></a> &nbsp;
<a href="#the-voyage"><kbd> &nbsp; <strong>The voyage</strong> &nbsp; </kbd></a> &nbsp;
<a href="#the-ship"><kbd> &nbsp; <strong>The ship</strong> &nbsp; </kbd></a> &nbsp;
<a href="#why-you-can-trust-the-numbers"><kbd> &nbsp; <strong>Why you can trust the numbers</strong> &nbsp; </kbd></a> &nbsp;
<a href="#run-it"><kbd> &nbsp; <strong>Run it</strong> &nbsp; </kbd></a>

</div>

<br />

Beagle breeds AI agents. You give it a task and a way to grade it. It races a population of agent designs on real examples, and a designer agent studies the winners and the ways they failed and writes the next generation. When an agent is good enough, Beagle presses its skill into a small neural network trained on your Mac, which answers in milliseconds for nothing.

All of it happens inside a museum section model of HMS Beagle, the ship Darwin sailed on. Each room of the ship is one part of the work.

## What it does

**The arena.** The first task is hard on purpose: here is a real news item from Wikipedia's Current Events, with every place it names replaced by `[place]`. Where on Earth did it happen? Answers within 25 km get full marks, falling to nothing at 2,500 km. The arena holds 6,978 items from 2023 to 2025, with their true places from Wikidata: 4,383 to learn from, 1,873 to race on, and 722 sealed away until the end. Another 5,764 unlabelled items are kept for training fossils.

**Three more arenas, and your own.** Beagle is not only for maps. Every arena is a task with a grader, split into items to learn from, items to race on and a sealed set fingerprinted at launch.

- *Read the receipt.* The printed text of a shop receipt, line by line; the answer is what was bought and the totals. From CORD v2 (CC BY 4.0): 799 receipts to learn from, 100 to race on, 100 sealed. Amounts count when their digits agree; item names may differ by a letter or two.
- *Fix the failing test.* One line of a small TypeScript library has been broken and some of its tests fail. Agents may list, read and search the bugged copy and run the tests with proposed edits, each in its own APFS clone, and answer with find-and-replace edits. The library's whole suite grades the fix in a fresh clone: credit for each failing test mended, nothing if a passing test breaks or a test file is touched. The library is beaglelib, a frozen copy of Beagle's own pure code with 109 tests, and the 97 bugs are every one-line mutation of it that 1 to 8 tests catch, split by function so no function is in two splits.
- *Your own.* Any folder with `arena.json` (the task and the shape of an answer), `tasks.jsonl` (inputs and truths) and `grade.ts` (a score from 0 to 1). `beagle arena add <folder>` splits it by a hash of each task and gives it starters and two controls: the most common answer, and one plain Claude call. The example in `examples/arenas/weekday` asks what day of the week a date between 1600 and 2200 fell on.

**Agents.** An agent is written down as data: which model runs it (Claude, or a model running locally in Ollama), what it is told, whether it may look places up in an offline gazetteer of 171,811 towns, 3,782 regions and 246 countries, how its steps are wired (answer once, plan first, check its own answer, or vote), and how many worked examples it is shown.

**Races.** Every agent in a generation answers the same items, with three controls beside them: a random point, the gazetteer with no model, and one plain question to Claude. Beagle runs its own loop for every model call, so every step, tool call, cost and second is on record.

**Breeding.** The designer (Claude Opus) reads each agent's score and design, and the actual mistakes the best agents made on practice items. It never sees a race item or a sealed one. Then it writes children: one or two changes from a parent, or a cross of two, each with the reason.

**Fossils.** The winner answers hundreds of unlabelled items. A local embedding model turns each item into numbers, and MLX trains a two-layer network to answer the way the winner did. The fossil is then judged on the same race items as everyone else, and reported straight, including when it is worse.

## The voyage

Everything here is from one real voyage, `v-2026-11-08-c5c0ba`: three generations raced on 2026-11-08 for $13.88 of Claude usage. Every agent and control in a generation answered the same 40 news items.

**Generation one** raced twelve hand-written agents. It hit its $5 cap with three items left, so it is scored on the 37 items every entrant finished. Sonnet answering in one go led at 71, placing 17 of 37 items within 25 km. A free local Llama 8B scored 59, level with most of the Haiku designs. Llama with the gazetteer answered only 7 items in 37, and the 1.7B Qwen models placed nothing within 25 km.

**The controls told the first story.** One plain question to Claude scored 44, because with the places hidden, Haiku often refuses to guess: *"I cannot reliably identify the specific location of this incident... providing coordinates would risk giving you inaccurate information."* The winning agents are told to reason from every clue that is left (the people, the groups, the institutions, the date) and to commit.

**Generations two and three** were written by the designer. Its reasons point at real misses, quoted here:

> The best agent missed by 3,500 km on the Jakarta item because it read 'accuses [place]' as Papua rather than the government. It missed by 9,400 km on the Swiss landslides by defaulting to China.

The voyage's best is generation three's *Sonnet self-check, slot audit* at 79 (range 69 to 87), bred to catch exactly those traps with a second look. But the plain result is a plateau, not a climb. *Sonnet, plans first* was kept unchanged through all three generations and scored 70, then 78, then 76 on the same design. With 40 items, a score moves about 8 points from noise alone, so no bred child has yet clearly beaten its parent. Beagle shows the ranges, and only calls a win when they separate. What did move was the field: by generation three, six Sonnet designs sat between 72 and 79, where generation one had two Sonnets at 70 and 71.

**The fossil.** Llama 8B, careful answered 800 unlabelled items for free. Those answers, plus 4,383 practice items with their true places, trained a 2.4 MB network in 3.3 seconds. It answers in 0.18 ms (16 ms with the embedding) and costs nothing to run. It scores 34 against its teacher's 59, so it does not stand in for it, and the fossil locker says so.

**Two earlier voyages were withdrawn,** and the log keeps them with the reason. The first used an easier arena that named the places, and every agent scored near the top. The second, $21.92 of runs, had a fault the final review found: agents written to see no worked examples were shown eight. Its results described agents that did not match their designs, so they were thrown out and the voyage above was run from scratch.

<img src="docs/media/chart-room.jpg" alt="An Admiralty-style chart of the Lake Lure dam warning: every agent's answer numbered around a red star on Rutherford County, North Carolina, with a degree scale, compass rose and scale of kilometres" />

## The other arenas

Each raced on 2026-11-09, one generation each, with its controls beside it.

**Read the receipt** ($3.01, 30 receipts). The best agent, Sonnet planning first, scored 96; the free local models scored 82 to 84, Qwen 1.7B among them; the two simple controls, the largest number and the number after TOTAL, scored 20 and 30. Reading a receipt is nearly solved by any model, which makes it a good place for a cheap local agent, and a candidate for the next fossil.

**Fix the failing test** ($4.69, 12 bugs). Tools are the whole difference. Haiku, reading the code, running the tests on its fix and checking it, mended all 12 bugs. Both Sonnets mended 11. Haiku with no tools mended none, nor did one plain Claude call: from the failing tests alone, neither found the line. The local models mended none either, and their runs show why: Qwen coder never opened a file, answering straight away with an invented edit to a file that does not exist.

<img src="docs/media/test-bench.jpg" alt="The test bench: a bug planted in a function called similar, the broken line struck through above the original; below, each agent's edit, stamped mended" />

**What day of the week was it?** (an arena defined from a folder, $4.36, 30 dates). Every Claude agent, and the one-call control, named all 30 weekdays. The local models managed 10 to 20. So a second voyage raced only local agents, with the designer still free to breed them, to ask whether a designer can teach an 8B model to do it ($3.17 for four generations, nearly all of it the Claude control).

It cannot, by instruction alone. The designer's reading of the failures was exact: "The coder model answered Friday on every practice item, which means it wasn't computing anything." It taught the doomsday method, then a numeric template "reducing diff mod 7 early to keep sums small", then voting, then lookup tables "checked against the practice truths" to leave "one addition to do". The best local agent went 23, 20, 30, 27: inside the noise each time. The method was right and the sums were wrong.

So a third voyage gave the same dates a calculator, a built-in tool any arena can ask for. Offered it, the designer reached for it at once, writing Sakamoto's weekday formula into every child and having the model hand each sum to the calculator. On the 5 to 7 dates each had finished before a Claude usage limit stopped the race, those children scored 33 to 71, against their parent's 14 on the same voyage. That is too few dates to call, and the voyage is left unfinished; but it is the first time a local model has looked able to do it, and it took a tool, not a better instruction.

A local-only fix-test voyage was raced too: the local models mended almost nothing (Llama 8B 4, Qwen coder 0), and it was stopped before breeding.

<img src="docs/media/weekday-reasons.jpg" alt="The lineage page's reasons, by generation: the designer teaching local models the doomsday method, numeric templates and voting, each child's score beside its reason" />

<img src="docs/media/receipt-desk.jpg" alt="The receipt desk: a thermal receipt, each amount an agent read correctly ticked in the margin; beside it what is printed and how every agent read it" />

## The ship

The home screen is the model. Point at a room, or its label, and the camera goes in and a folio opens beside it. Each room is printed the way its object would have been in 1831, in its own type, and each one has a working tool in it.

- **The chart room** is an Admiralty chart, lettered in Bodoni, with a degree scale on its border, a compass rose and a scale of kilometres. Pick any race item and the answers land one at a time around a red star where it really happened. *Set your own item*: write any news item, choose agents from the voyage, and they answer it live. The local ones are free, and Claude ones ask before spending. Then click where it really happened and every answer is graded against your point.
- **The log** is a printed logbook form filled in by hand. The sealed test's fingerprint is pressed into a wax seal, and *Test the seal* recomputes it from the sealed items now, character by character. *Re-grade the voyage* fetches every answer and re-scores all 1,595 of them in your browser, from coordinates alone, keeping a tally as it goes. Then it works out every best score and its range again and sets them against the record.
- **The hold** keeps a jar per agent on a shelf, filled to its score with its likely range etched on the glass. *The scales* weigh any two agents item by item: a scatter of every shared item, wins and losses, and a paired bootstrap on the difference. That answers whether one is really better when their ranges overlap.
- **The drawing room** draws every agent as a copperplate plate: its body is how its steps are wired, its spines the gazetteer, its seeds worked examples. Open a bred agent and it shows *what the designer changed* from its parent, sentence by sentence, beside the designer's reason. The lineage draws the whole voyage as a family tree in ink.
- **The fossil locker** is a museum case at night. Each fossil is a slab under glass, with its training curve cut as strata, a typed catalogue card, and its verdict stamped in red. *Ask it something*: the fossil is kept warm, answers any item with its likeliest places and how sure it is, and is set beside its teacher answering the same item.
- **The forecastle** is Settings, written as standing orders with blanks to fill. *The purser's estimate* works out what the orders would cost and how long they would take, from what this voyage really paid per item. It warns you before a cap would cut a generation short.

<img src="docs/media/log.jpg" alt="The log: a printed logbook page; a red wax seal pressed with the sealed test's fingerprint, both fingerprints written out and agreeing; below, a tally of every answer re-graded in the browser, all agreeing with the record" />

Every number on every screen comes from the local API. A browser test checks 38 things against it, including running every tool above. Plain view explains every number in words; lab view adds cost, time, ranks and raw answers. Every term of art has its meaning a hover away.

<img src="docs/media/fossils.jpg" alt="The fossil locker at night: asked about a snowstorm closing a mountain pass, the fossil is only 11% sure and its first choice lands far from its teacher's answer in the Alps; the fossil answers in 2.2 ms, its teacher in 2.6 s" />

<img src="docs/media/hold.jpg" alt="The hold: a shelf of glass jars, each filled to its agent's score with the likely range etched on the glass; below, a pair of brass scales weighing two agents" />

<img src="docs/media/lineage.jpg" alt="The drawing room's lineage page: three generations as columns of small engraved organisms, ink lines joining each child to its parents" />

## Why you can trust the numbers

- **The sealed test is fingerprinted before anything runs.** Its hash is printed when a voyage starts and checked again before the sealed items are ever used. Every voyage on an arena shares the same sealed set, so once it has been scored, later voyages on that arena are less independent of it. None of the voyages here has opened it yet.
- **The designer never sees race or sealed items,** and a test checks that no race or sealed text reaches its prompt.
- **Controls see exactly what agents see.** Getting this wrong once made the controls look far stronger than they are. The fix has a test, and the wrong runs were thrown away and redone.
- **Ranges, not just scores.** Every score has a 95% bootstrap interval, and Beagle only calls one agent better than another when the ranges separate.
- **Re-grade it yourself.** The log does it in your browser in about a second. From a terminal, `beagle export` writes a voyage as one file, and `beagle regrade` re-scores every answer from it with no model calls. On this voyage, every recorded score matched. A run whose item is missing from the file is counted as a mismatch, never as a pass.
- **Every call paid for is in the ledger,** including runs that were later thrown away. A spend cap holds per generation and per voyage, and one race per generation can run at a time. (Before that rule, a second process paid for the same runs twice. The log shows the money.)
- **Code an agent writes runs fenced in.** A fix-test agent's edits are run in macOS's sandbox: it may write only inside its own copy of the library, cannot read the home folder or reach the network, and starts with an empty environment. An edit that stops the suite from running counts as no fix at all: a run must report every one of the library's 109 tests. A fresh review found that hole before any agent used it; every recorded score was re-graded after the fix and still matched.
- **A grader cannot stall a race.** One that throws scores the run 0; a custom arena's grader runs in its own thread and is ended at its time limit.
- **A usage limit is not a fault.** When Claude's limit is hit, the race stops, keeps every finished run, and the same command picks up where it left off.
- **Memorisation is reported.** In the withdrawn second voyage, two answers matched Wikidata's coordinate for southern Lebanon to six decimals. The run's full record shows no access to it: Sonnet recalled it from Wikipedia.

## Run it

You need a Mac with Apple silicon, Node 22.13 or newer, Claude Code (signed in), and [Ollama](https://ollama.com).

```sh
git clone https://github.com/AllStreets/beagle && cd beagle
npm install && npm link
ollama pull llama3.1:8b && ollama pull qwen3:1.7b && ollama pull nomic-embed-text
beagle arena build geotag            # about 15 minutes, all cached
beagle arena build receipts          # CORD v2's labels, read column-only (needs the trainer's Python)
beagle arena build fixtest           # plants and checks every one-line bug, about a minute
beagle arena add examples/arenas/weekday
beagle voyage start geotag --race-tasks 40
beagle race <voyage>                 # generation one
beagle evolve <voyage> --generations 2
npx tsx src/server.ts                # the ship, on http://127.0.0.1:4750
```

Fossils need MLX in a native Python: see [trainer/README.md](trainer/README.md). Then `beagle teach <voyage> <agent>` and `beagle fossilise <voyage> <agent> --with-breeding`.

Claude calls go through your own Claude Code, with your settings, plugins and MCP servers switched off. On a Claude plan they count against your usage, not a bill; the caps are in Settings.

## As a library

Another program can import the engine by name (`beagle/race`, `beagle/designer`, `beagle/genome`, `beagle/stats`, `beagle/runner`, `beagle/arenas`, `beagle/models`, `beagle/store`). It needs [tsx](https://tsx.is) to load the TypeScript.

- **Its own folder.** `BEAGLE_HOME` is read on every use, so set it before the first call; the store reopens if it changes.
- **Its own tasks.** `registerArena()` with `data` equal to its id, then `putArena(id, name)` and `putTasks(id, rows)`, each row `{ id, input, truth, split }`. `splitOf(id)` splits them the way custom arenas do. A task with the same id is replaced; an id another arena already holds is refused, so prefix each task's id with the arena's (`<arena>:<task>`).
- **Its own models.** `setDriver()` takes every model call, `claude`, `ollama` and `mlx` alike, with the caller's `signal`. Beagle has no mlx server of its own: an `mlx:<name>` genome runs only through a driver.
- **Its own designer.** `breed(voyage, generation, { designer: 'ollama:qwen3:30b', ... })`.
- **A stop.** `race()` and `breed()` take a `signal`. A stopped race says `complete: false, reason: 'aborted'`, scores no run it cut short, and the next race picks up from there.
- **Child against parent.** `compareToParents(voyage, generation)` gives each child's mean difference from its parent on the tasks both finished, with a seeded 95% interval.
- **A sealed race of its own.** `sealedRace(arena, genomes, { seed })` races the sealed split outside any voyage and returns the sealed fingerprint it used, the scores and each task's score. Every call races afresh.
- **A self-check in its own words.** An arena's `selfCheck(answer, input)` is the turn a self-check agent checks its answer with; without one the question is generic.

## Tests

```sh
npm test                  # engine tests: arenas, runner, races, caps, locks, designer, fossils, API
npm run build             # type-checks the engine and app, then builds the app to app/dist
npx tsx tools/ui-test.ts  # 38 checks of the ship and its rooms against the live API
```

`npm test` currently reports 135 engine tests. Up to 9 may skip, depending on the machine: 8 fix-test sandbox tests skip where `sandbox-exec` is unavailable or refused, and 1 skips without an MLX environment. On a machine where nothing skips, all 135 run; with the 9 skipped, 126 pass.

## Data

Wikipedia text (CC BY-SA 4.0), Wikidata (CC0), GeoNames (CC BY 4.0), Natural Earth coastlines via world-atlas (public domain), CORD v2 receipts (CC BY 4.0, read through Hugging Face).

## License

MIT
