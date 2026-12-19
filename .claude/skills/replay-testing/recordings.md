# Known recordings

Folder: `$ABI_RECORDINGS` or `/mnt/c/Users/<usuário>/abi-ear-spike/2026-11-02-1433/` (found by `scripts/env.sh`).

| Recording | Map / game language | Reference | Notes |
|---|---|---|---|
| 2026-11-02-145712 | en | desktop app log | prototype recorder (no events.jsonl); audio clock ~550 ms off |
| 2026-11-02-155614 | en | desktop app log | prototype; few pickups |
| 2026-11-02-160053 | en | desktop app log | normal visit; one "errada" is the app's mistake (merged 3x2 under a tooltip at 19:01:46) |
| 2026-11-02-185459 | en | desktop app log | fast pick-and-return: 6 wrong boxes left (backlog) |
| 2026-11-03-220143 | en | desktop app log + events.jsonl | new recorder; reliable clock; purchase among same-size boxes |
| 2026-11-03-200938 | en | events.jsonl | held out from the label models (check reads here) |
| 2026-11-07-114326 | Valley, pt | labels-truth.json (3 frames) | first Portuguese visit; price in the tooltip |
| 2026-11-07-160851 | Valley, pt | labels-truth.json (1 frame) | Tools and Energy Items 1-wide; phantom box from the character behind the panel; buy and sell; revealed boxes (3 Portable Jack, Space Boy Comic) at 19:11:00 and 19:12:30 |
| 2026-11-07-192442 | Airport, pt | labels-truth.json (1 frame) | Northridge-group categories; purchase (TV Capsule) and stock repack; "R Girar" drag hint |
| 2026-11-07-214528 | Armory, pt | events.jsonl | all categories read live; 6 no-box pickups at the start (bottom 3x2 boxes) |
| 2026-11-08-155416 | Forbidden Airport, pt | labels-truth.json (2 frames) | Electronics 1-wide and Rare Mystery Cargo 2x2; bought the 2x2 Mystery Cargo at (2,4) and the chat says the item: Metal Heart ("Coração Metálico"); the purchase revealed the quality (rarity background only, no item picture) of 2 boxes: (1,0) gold, (6,2) purple 1x2 read as 1x1 (a faint cell line shows through the tint) |
| 2026-11-14-002830 | Field Merchant, en | labels-truth.json (Rare Mystery Cargo 3x2 in 18 frames; 17 more held out) + events.jsonl | clean audio, 61 of 64 pickups equal to live; bought the 3x2 Mystery Cargo at (3,7) and the chat says Space Lab Toybox; the purchase revealed 2 gold boxes with item picture: (0,0) Ni-Cd Battery Pack and (3,7) Space Lab Toybox |
| 2026-11-14-015044 | Field Merchant, en | events.jsonl | held out of the title models; chat line "<player> spent N Koen..." above the grid and the first row scrolled out: the live page missed the Purchase tab and left ~33 pickups as no-vendor (fixed by the taller tab band; 155416 had the same, 19 pickups); grid rows shift by 2 against live after the fix |
| 2026-11-14-125832 | Field Merchant, en | events.jsonl | recorded with prices read every frame (no title models yet): 31 prices in 16 boxes live; two on the wrong box: Rare Mystery Cargo 470,000 on the UMC 3x2 below it (cursor on the border) and a lingering "Paper 15,000" tooltip on the UMC 2x1 at 15:58:43 (the arrow over the name: title unread, still written in the replay) |
| 2026-11-14-174310 | Field Merchant, en | events.jsonl | short visit (~50 s), fast mouse: 15 boxes priced live, all in the pool of their category, 9 in the replay (most tooltips stay 1-2 frames, the replay analyzes other frames); the title check refused a lingering UMC 250,000 on the Flammables at 20:43:54; 7 picked boxes never showed a tooltip; live put the pick at 20:43:40.8 on the 2x3 above the 3x2 under the cursor (the replay is right); in the title models (en Rare Mystery Cargo, 1 sample) |
| 2026-11-29-172851 | Field Merchant, en (auto: profiles 4, 5, 10) | events.jsonl | 48 of 48 pickups equal to live; 12 no-vendor are inventory handling after leaving the vendor; 19 prices in 9 boxes, none out of pool |
| 2026-11-29-190317 | Field Merchant, en, infection mode (auto: profiles 1, 2, 3, 7, 8) | events.jsonl | 20% discount; the purchase revealed 2 gold boxes: Titanium Alloy Plate and a 2x3 Uncommon Mystery Cargo with the Mutant Heart Sample (the canister picture splits it into 2x1+1x1+1x1+2x1; joined by `mergeRevealedPieces` since 0.3.1, identified in the replay); several 2x3 UMC give the glass sound (Mutant Heart); 4 glass pickups no-box live at 22:03:42-48 are assigned in the replay; 32 no-vendor are inventory handling |
| 2026-11-29-211510 | Field Merchant, en, infection (auto: profiles 1, 2, 3, 7, 8) | events.jsonl | stock of mostly 2-wide boxes at even columns: without the hint the grid read a doubled cell in 58% of frames (fixed in 0.3.1); the replay still anchors the scroll wrong (repeated 2x2 rows, shape-only `estimateRowShift`): 13 pickups on the wrong box and 15 no-box, all 29 right live; bought three 1x1 UMC at 210k (168k charged) whose glass-statue sound gave Gold Cube 99%, and the chat confirms [G.Cube]; revealed Graphics Card identified; 4 no-cursor at the end are the bought items moved in the backpack |
| 2026-12-06-192751 | Field Merchant, en (0.3.2) | events.jsonl | ~75 s at the vendor, then a raid; the recorder dropped 9.6 s of frames right after the start, so the replay gives no-vendor to the first 9 pickups that live assigned; 44 equal to live; 2 gold-quality reveals identified (T-147 Individual Communication Device 1x2, Gold Bracelet 1x1); in the raid the "Nearby Items" loot grid is read as a grid of ~28 boxes without category (no pickup fell in it) |
| 2026-12-18-232026 | Field Merchant, en (0.3.2), 20% discount | events.jsonl | ~80 s visit, 31 boxes picked; the recorder again dropped the first 8.3 s of frames (3 no-vendor in the replay); 56 equal to live; prices on 15 boxes live and 15 in the replay (different sets, 24 in the union): the misses are reads rejected as a neighbour's lingering tooltip (title-mismatch, near-other), the 250 ms rest without an en title model (Household Items, Building Materials) or with a same-category neighbour, and boxes lifted before any tooltip was read; the "?" tooltips at the right edge are the "R Rotate" drag hint |

Price ground truth (`prices-truth.json`, digit models in `public/data/labels/digits.json`): 2026-11-03-220143 (en,
no discount, comma), 2026-11-07-114326, 2026-11-07-160851 and 2026-11-08-155416 (pt, 20% discount, the struck price
is the pool's). Built on 08/11: 27 of 27 right, 160851 also right when held out; 221 tooltips read in the four, every
gross a pool price except one sell-tab tooltip (17.125, "Cancelar Venda"). No pool price has a 9, so there is no 9.

Still without a Portuguese model: Uncommon Collectibles, Military Items 2-wide, Rare Medical Supplies (see
docs/superpowers/next-steps.md).
