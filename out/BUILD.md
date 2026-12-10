# Build transcript — Token Radar v29

This file is the transcript of the build run that produced the rest of this archive. It is **not** a
`makefun bundle`: no `makefun` executable exists on this machine, the npm package `makefun` was unpublished
on 2021-05-15 (npm E404), and the only makefun code in the repo is `vendor/makefun-board.ts`, which exports
`buildDossier` and has no `bundle` command. `out/transcripts.tar.gz` was therefore assembled by hand from the
same bytes, and is named for what it holds: the transcript, the dossier, and the three screenshots.

## What is in this archive

| path | bytes | sha256 |
|---|---|---|
| `BUILD.md` | this file | — |
| `dossier.json` | 667401 | `de76606a5e5608f496b7a1d09237fe68487f94c18d3aee02b82574d5948a1906` |
| `screenshots/01-board.png` | 166515 | `004fd251eaf61cb700c95f33f20a161c23e9b9e38ed45423e7fa58b08a54b0d1` |
| `screenshots/02-detail.png` | 144271 | `73b6abb39e09534fa4326510e4915916163b5347b0f79805166ac60f44737cf7` |
| `screenshots/03-farm.png` | 149819 | `05e8dfb488499cc42f5f44dad0e389751431ce487f41a1a0a8c2873eafa9228a` |

Source commit: `31cd32f367b67da00657b4572ca49277be4b8c90` (`main`, pushed to
`https://github.com/Abkhas/token-radar-entry-v6`).

## Commands run, and what they printed

```
$ node main.ts
rows 198 live 416 aside 144
data bytes 153915 dossier bytes 667401

$ node main.ts            # second run, same tree
rows 198 live 416 aside 144
data bytes 153915 dossier bytes 667401

$ cmp dossier.json <first run>      # byte-identical
$ cmp dashboard/zz-data.js <first>  # byte-identical

$ node -e "...dossier.text.length"  ->  text 51595 bytes (cap 65536)
$ node -e "...png header..."        ->  01-board 1440x900, 02-detail 1440x900, 03-farm 1440x900
$ cmp screenshots/*.png dashboard/screenshots/*.png  ->  all three identical
$ grep -rIn "http" dashboard/*.js dashboard/*.html dashboard/*.css  ->  no matches
$ git status --short               ->  clean after every run
```

Screenshots were rendered with Chrome headless, one process per view, no puppeteer:

```
chrome --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
       --window-size=1440,900 --virtual-time-budget=4000 --screenshot=... \
       file:///.../dashboard/index.html[#/p/bitfi-basis|#/f/farm]
```

## Numbers, both folds, as shipped

| what | fold A — 5-fold cross-fit | fold B — walk-forward | target | met |
|---|---|---|---|---|
| Brier | 0.1766832 (n=758) | 0.2297241 (n=505) | 0.165 | no |
| AUC | 0.8098923 | 0.6724785 | 0.84 | no |
| held-out miss (median factor) | x3.054 (ln-RMSE 1.92296, n=87 dated priced rows) | x2.797 (ln-RMSE 1.89024, 5266 held-out predictions) | x2.20 | no |
| base rate only | 0.2476 Brier / 0.5 AUC | — | — | — |

Fold B's miss is counted over every held-out prediction the six walk-forward refits made, so a protocol
appears once per refit that scored it; fold A's is one prediction per dated priced row.

## Dual-fold bar

Nothing passed. Twelve candidates were scored on both folds, and a candidate had to beat 0.1766832 /
0.8098923 on A **and** 0.2297241 / 0.6724785 on B (odds) or 1.92296 / 1.89024 (value ln-RMSE) to be kept.

Rejected on launch odds (Brier A / B): off-list indicator 0.1766 / 0.2310; dated-only fit 0.1922 / 0.2297;
continuous growth 0.1757 / 0.2342 (won A, lost B); growth quintiles 0.1742 / 0.2306; chain-membership block
with off-list 0.1806 / 0.2428; placebo FNV-1a of the slug 0.1759 / 0.2303.

Rejected on value (ln-RMSE A / B): Risk Curators offset under both filters 1.9234 / 1.8900; kappa 20
shrinkage 1.9277 / 1.8955; offsets from the full priced sample 2.1266 / 2.0989; OLS instead of the curve
1.9454 / 1.9037; Huber 1.345 on ln 1.9326 / 1.8912; Huber 0.1 on log10 9.2573 / 9.2645.

Kept: none. The shipped numbers are the baseline, and the dashboard prints "targets not met" above the cards.

## Honesty notes carried into the dossier

- v28's 0.1711 came from a 5-bin reliability map fitted and scored on the same out-of-fold pile; its raw
  out-of-fold Brier was 0.1879. v29's 0.1767 is the nested version (ridge and Platt chosen inside each
  training set) and is worse than v28's reported figure, which is the point.
- The rival's 0.163 / 0.842 / x2.20 is better and is not claimed here.
- The odds are a base-rate score: all 198 ranked rows are labelled 0 by construction.
- The size curve's P25-P75 band is x0.35 to x2.31, and the peer panels print their own leave-one-out miss,
  including the ugly ones (x104).
