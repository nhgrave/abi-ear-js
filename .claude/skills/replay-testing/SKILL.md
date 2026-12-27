---
name: replay-testing
description: Use when analyzing an abi-ear-js recording (a folder like 2026-11-07-214528 the author recorded), replaying recordings to measure a change in the engine, vision or label models, checking pickups that went to no box or the wrong box, boxes without category, phantom boxes, or building label models for a game language.
---

# Replay testing (abi-ear-js)

## Overview
The author records vendor visits with the dev page (frames, audio, `events.jsonl` of what the live page did). The
replay runs the same engine over a recording, frame by frame and sound by sound, so a change can be measured on real
data before it ships. All scripts below live in `.claude/skills/replay-testing/scripts/` and are run with `bash`/`node`.

## Quick reference

| Need | Command |
|---|---|
| Replay and summarize | `bash scripts/replay.sh [--base <previous round dir>] <names \| en \| pt \| all>` |
| Grid the page would show at given moments | `bash scripts/replay.sh --snap <ms>,<ms> <name>` |
| Compare two rounds again | `node scripts/summarize.mjs <dir> [<previous dir>]` |
| When is the vendor open, unread labels | `bash scripts/probe.sh <name> timeline [from-ms] [to-ms] [step-ms]` |
| Boxes, category and the two best scores in frames | `bash scripts/probe.sh <name> boxes <frame>,<frame>` |
| Own score vs best rival on the ground truth | `bash scripts/probe.sh <name> truth` |
| Frames the recorder dropped | `bash scripts/gaps.sh <name> [min-ms] [from-ms] [to-ms]` |
| See a frame (then Read the jpg) | `bash scripts/frame.sh <name> <ms> [vendor\|full\|top\|bottom\|zoom:X,Y,W,H]` |
| Rebuild label models of a language | `bash scripts/build-labels.sh pt\|en` |
| Tooltips and the price read in them | `bash scripts/probe.sh <name> prices [from-ms] [to-ms] [step-ms]` |
| Revealed boxes and their background color (rarity) | `bash scripts/probe.sh <name> revealed [from-ms] [to-ms] [step-ms]` |
| Replay as a busy live page (drop a share of frames at random) | `ABI_REPLAY_DROP=0.3 ABI_REPLAY_SEED=<n> bash scripts/replay.sh ...` |
| Rebuild the digit models (tooltip price) | `bash scripts/build-digits.sh [--except <name>]` |
| Rebuild the tooltip title models (category name above the price) | `bash scripts/build-titles.sh <name>:<en\|pt> ...` (slow: background) |
| Replay with an image filter like NVIDIA Freestyle | `ABI_REPLAY_FILTER="bright=40" bash scripts/replay.sh ...` (steps in `src/engine/image-filters.ts`) |
| Vision under 30 filters on the labels-truth frames, with non-vendor negatives | `ABI_PROBE_RECS=$REC_ROOT ABI_PROBE_OUT=<file> [ABI_PROBE_LEVELS=1] [ABI_PROBE_NEG=0] npx vitest run src/engine/filters.probe.test.ts` (slow with negatives: background) |
| Round without noise weights / without lifted-box confirmation | `ABI_REPLAY_WHITEN=0` / `ABI_REPLAY_LIFTED=0 bash scripts/replay.sh ...` |

Groups: `en` = the 5 English recordings of 02–03/11 (4 from the prototype recorder, without events.jsonl: the round
lists the box of each pickup and compares it with the previous round);
`pt` = recordings whose `labels-truth.json` says `"language": "pt"`; `all` = both. Known recordings: `recordings.md`.

## Analyzing a new recording
1. Read `events.jsonl` pickups: `grep '"type":"pickup"' <rec>/events.jsonl` (outcome, reason, box, label; since
   26/12 also `hits`, every sound that entered the pickup, and the box `picks` and `candidates` after it).
   `grep '"type":"session"'`: the vendor session the page had when the recording started (`reason: "start"`, what came
   from before the recording), when the grid was cleared (`"clear"`) and when the page swapped sessions by itself
   (`"new"`). Each box with data lists its sounds (mean score, times heard) and its list. A box whose list differs from
   its twin's with no pickup in the recording to explain it: look at its `sounds` in the `start` snapshot.
2. `probe.sh <rec> timeline` to find when the vendor is open and how many boxes have text but no category.
3. For each complaint, find the moment (ms = frame name), look with `frame.sh`, and confirm with `probe.sh ... boxes`.
4. Missing categories: write `<rec>/labels-truth.json` (frames where the cursor is off the boxes, boxes as listed
   by `probe.sh boxes`, category by its English base name, `"language"`), then `build-labels.sh <lang>`, then check
   held-out frames with `probe.sh boxes` and `probe.sh truth`.
5. Prices: write `<rec>/prices-truth.json` (`{"language", "frames": [{"frame", "gross", "charged"}]}`, gross = the
   struck price, charged = the discounted one or null) from frames listed by `probe.sh <rec> prices`; check with
   `build-digits.sh --except <rec>` then `probe.sh <rec> prices` (the `gabarito:` line), then rebuild with all.
6. Engine fix: failing unit test first (session/grid tests), then `replay.sh all --base <last round>`.
7. Report with the summary numbers; say which differences are improvements and which are regressions.
8. End the report with **Correções propostas** (below), even when the answer is "nenhuma".

## Proposed fixes (end of every recording report)
Every analysis ends with a section titled **Correções propostas**, in the author's language. One item per problem
found, most harmful first (a pickup on the wrong box, a candidate list that misleads, then missing data, then cosmetic):

- **Problema:** what went wrong, when (UTC time of the frame/pickup) and how many pickups, boxes or prices it hit.
- **Causa provável:** where it comes from (file/function, e.g. `estimateRowShift` in `session.ts`), and the evidence:
  the frame looked at, the probe output, the numbers. Say "não confirmada" when it is a guess.
- **Correção:** what to change. When there are options, recommend one and say why.
- **Como medir:** the unit test that would fail first, and the replay round to compare (`replay.sh <rec>` or
  `replay.sh all --base <last round>`), with the number that should move.
- **Origem:** page (engine, vision, data or model) or recording/game (dropped frames, a game screen the page does not
  know). Problems that are not the page's go in the section too, marked "sem correção na página", with any
  workaround for the author (e.g. record again).

The author starts recording after opening the merchant, sometimes in the middle of dragging items. Missing time at
the start of a recording is expected and is not a recorder problem: only gaps between frames count (`gaps.sh`).

If nothing went wrong, write "Nenhuma: …" with the one line that shows it, such as "44 de 44 iguais ao vivo fora do buraco
de 9,6 s do gravador". Propose and wait: do not start a fix the author has not asked for. Open items the author
accepts go to `docs/superpowers/next-steps.md`.

## Image filters (NVIDIA Freestyle, ReShade)
The grid is found with any filter (local contrast and periodicity). Two things depended on fixed levels: the Purchase
tab (orange) and the box borders (gray above 50). `vendor-tab.ts` falls back to the brighter and warmer half of the
bar (9-column grid, a strip ~0.44 cell tall), and the pipeline takes the screen as the vendor with 4 categories read;
`vision/levels.ts` measures box background, border and label text on the vendor grid and maps them back to 16/66/191.
Without a filter the curve stays off: a round must stay identical to the previous one and print no
`quadros com a curva dos níveis` line. `negatives.txt` lists stash, loot and Sell frames: none may be accepted as the
vendor without a filter. Before 24/12, `bright=40` gave 0 pickups assigned and 0 prices (the friend's empty list).

## Reading the results
- `pegadas (sem events.jsonl)`: recordings without a live log; the box (or reason) of each pickup, and how many
  changed since the previous round. Look at the frames of the changed ones before calling them a regression.
- `contra o ao vivo`: replay vs what the live page did. Box rows can differ by a constant (the session anchors rows
  at the first scan): since 24/12 the most common row difference, when it explains 3 or more pickups on the same box
  (column, size, category), counts as `igual` and is shown as `igual com a linha ±N`. Rounds before that count them
  as `diferente`.
- `? (moving)`, `? (no-box)`, `? (no-cursor)`: pickup left unassigned on purpose; check the frames before the sound.
- `? (wrong-size)`: the sound heard is made by no item of the size of the box under the cursor (any map), so the
  pickup does not go to the box (26/12). Ambient noise, the player's own item, a pickup of another box. Each box has one
  sound, the valid one heard most often (`TrackedBox.hits`).
- `? (no-frame)`: the recording has no frame in the window before the sound (`gaps.sh`); it cannot be judged.
- `moving` on one side and a box on the other is usually frame timing (live and replay analyze different frames).
- `caixas reveladas identificadas`: boxes the game revealed (rarity background, item picture) matched to an item
  icon. Only 2026-11-07-160851, 2026-11-14-002830 (Ni-Cd Battery Pack, Space Lab Toybox) 2026-11-29-190317 (Titanium Alloy Plate, Mutant Heart Sample), 2026-11-29-211510 (Mutant Heart Sample, Graphics Card) and 2026-12-06-192751 (T-147 Individual Communication Device, Gold Bracelet) have them, plus 2026-12-20-190538 (Sound-Muffling Cotton, and the Hydraulic Expander since 24/12 by the wide-margin rule) and 2026-12-20-214632 (Car Battery; the 1x1 Gold Cube is still missed: Gold Phone scores close), 2026-12-26-201838 (Solar Charger, Deluxe Tea Set) and 2026-12-26-222412 (NVIDIA Vibrance: its Gold Cup is a quality-only reveal, a known false positive); any identification elsewhere is a false positive. 2026-11-08-155416 has
  *quality* reveals ("Qualidade ... revelada": rarity background, generic crate, no item picture): 0 expected there.
- `preços: N gravados em M caixas, K fora das pools, de T tooltips lidos`: T = frames whose tooltip next to the
  cursor gave a price (Purchase tab only), N = prices written on a box (once per box per scan), K = written prices with no pool for that
  box's category in the profiles in use (look at the frame when not 0). `leitura do preço: p95` is the time of
  finding and reading the tooltip in each scan (~0.2–0.5 ms per tooltip measured on 155416).
- `pegadas confirmadas pela caixa levantada: N`: near-misses (score 0.5–0.7) that became pickups because the box under
  the cursor flashed red (`vision/lifted.ts`, `Controller.confirmLifted`). The live `events.jsonl` marks them
  `"lifted": true`. Many near-misses in `events.jsonl` with scores ~0.6 mean a noisy audio bed (2026-11-13-202426:
  a constant 3.5–5.2 kHz hiss; 213119: rain, broadband); the listener weighs the bands by the noise floor (`audio/noise.ts`).
- Prices are looked for in every frame (the tooltip near the cursor, `tooltipsNear`), not only in scans; one read
  between scans waits for the next scan and is dropped if that scan saw the stock move (scroll, purchase). A price is
  written when the category name read at the top of the tooltip (`titles` in digits.json) is the box's category and
  the cursor was on the box in this frame and the one before (unless it came from another box of the same category in
  the last 250 ms); with no title read or a box without category yet, the cursor must have rested 250 ms on the box. A
  title of another category rejects it, and nothing is written while a reorganized stock waits for confirmation.
  `ABI_DIGIT_MODELS=<file>` replays with another digits/titles file.
- The game chat line "<player> gastou N Koen em uma carga misteriosa e obteve [Item]" is ground truth for the box
  that was bought: check that the item was among the page's candidates for that box.

## Common mistakes
- Frame names are absolute epoch ms (e.g. `1796596071429`), not ms from the start: `probe.sh timeline` and
  `gaps.sh` take those numbers as `from`/`to`.
- A round takes 10–15 min (frames are read from the Windows disk): run it in the background and wait for the
  notification. Stop a stale round (TaskStop) before starting another after a code change; `replay.sh` refuses to
  start while replays run.
- Never `pkill -f "vitest run src/engine/replay"`: it matches the shell running it. Use `[v]itest`.
- `matchArrow is fast enough` and `peaks are fast enough` fail under CPU load (replays running); rerun alone.
- Do not switch branches in the main checkout while the dev server runs (a half-written file breaks Vite); merge
  in a worktree.
- Recording paths contain the Windows user name: never write them into repo files (use `<usuário>`).
