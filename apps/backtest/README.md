# @draftgap/backtest

Scores the draft model against games it has never seen, so algorithm changes can
be measured instead of guessed at.

## Why

Every knob in the analysis (risk level, duo/matchup weight, whether champion
winrates are used at all) changes the suggestions, but nothing in the app tells
you whether a change made predictions *better*. This does: it replays finished
drafts, compares the predicted winrate to what actually happened, and reports
calibration.

## Usage

Fetching needs a Riot API key from https://developer.riotgames.com. Put it in
`apps/backtest/.env`:

```
RIOT_API_KEY=RGAPI-...
```

Pull your ranked games (rate limited, so a few thousand games takes a while):

```bash
bun run --filter @draftgap/backtest start fetch --riot-id "Name#TAG" --count 500
```

Then score them:

```bash
bun run --filter @draftgap/backtest start run --drafts drafts.json
```

Point `DATASET_BASE_URL` at your own bucket if you self-host datasets.

## Reading the output

- **Brier score** — mean squared error of the probabilities. A model that always
  says 50% scores 0.25; anything higher is worse than saying nothing.
- **Log loss** — same idea but punishes confident mistakes much harder. The
  50% baseline is 0.693.
- **Calibration** — the average gap between promise and reality. If the drafts
  called at 55% win 55% of the time, this is near zero. A model can rank picks
  well and still be badly calibrated, which is why it is reported separately.
- **Duo & matchup weight fit** — sweeps `deltaShrinkage` and reports which value
  predicts best. Copy the winner into the app's settings.

## Caveats

- The datasets must cover the patch the games were played on. Scoring last
  season's drafts against today's winrates measures patch drift, not the model.
- Below ~500 drafts the differences between weights are mostly noise.
- Your own ranked games are a biased sample: they are all at your elo, and half
  of them contain you. Good enough to catch a badly calibrated model, not enough
  to fine-tune one.
