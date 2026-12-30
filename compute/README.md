# Mac mini worker

The public site uses the Worker at the same origin for a small training and inference service. The Mac polls over HTTPS and does not open a port. A dedicated Durable Object serializes jobs. The Stripe/Tinker pilot has separate credentials and state.

## Job types

- Train a chat model runs `finetune`. Inkling 2 Mini drafts 5–8 fictional conversations, reserving two for validation. MLX optimizes rank-8 LoRA matrices on the full vocabulary output projection with assistant-only cross entropy. The transformer stays frozen. The worker saves the lowest validation loss among three tuned epochs, even if the baseline is better. The first validation point is the untuned baseline. Training points are per-example losses. Two synthetic examples give a noisy estimate. This pilot uses supervised learning for chat.

- Train a classifier runs `auto` with local synthetic data. Validation accuracy and then log loss decide between naive Bayes, frozen Inkling and two trained low-rank output adapters.
- Train + RL adds `--rl`. Starting from the best supervised adapter, a contextual bandit samples eight class actions per example at temperature 4. Correct synthetic labels earn 1 and other labels earn 0. Twelve policy gradient rounds subtract each group’s mean reward. Constant groups contribute no update. Validation still decides which model is served.
- Generate dataset runs `--data-only` and returns screened JSONL with train, validation and test identifiers. It produces classification examples. Only training-pool drafts are filtered by model agreement. Test drafts are screened for format, duplication and sensitive patterns. The same generator makes all splits. Scores do not measure performance on real users.
- Try it reloads the winning model for a single message. Weights remain on the host. A cold start can take several seconds.

## Installation

Use a trusted MLX runtime installed as in the main README. Keep a private folder **outside** docs/ containing mini.py, install.py, a verified train.pyz and a file named key with a random 32-byte lowercase hex credential. Use `umask 077` and generate it with `openssl rand -hex 32 > key`. Set the corresponding Worker secret MINI_RUNNER_KEY through Wrangler's secret input. Never commit the credential. For a separate deployment, change API in mini.py to your own trusted HTTPS origin before setting credentials. Use the same origin for the website and API.

From this folder, run `~/inkling2-mlx/.venv/bin/python install.py` as the logged-in user. This installs the LaunchAgent eu.renaissancelabs.train-mini. It restarts at user login and on exit. The Mac must be powered on, awake, connected and logged in. Use a dedicated machine or account for larger deployments. Run one worker per queue. Check that the CLI and runtime fit the host before enabling public use.

```sh
launchctl print gui/$(id -u)/eu.renaissancelabs.train-mini
curl -H 'Content-Type: application/json' -d '{}' https://renaissance-train.birger-moell.workers.dev/api/mini/health
```

To pause after the current job completes, run `launchctl bootout gui/$(id -u)/eu.renaissancelabs.train-mini`. To resume run install.py again. For a longer stop also move the plist out of ~/Library/LaunchAgents. Rotate the key on both ends if it is exposed.

## Operating limits

Classification jobs get four minutes of CLI time. The worker stops training after 265 seconds and inference after 85 seconds. The queue permits five active requests including one running at a time. Predictions get priority. Daily caps reset at UTC midnight. The public preview permits 2 chat training jobs and 4 other experiments per IP, plus one same-browser retry per IP after a failed job at the cap, with 24 jobs overall, with 10 prediction attempts per model and 120 overall. Quick preview runs separately. The public queue never calls Stripe or Tinker.

The browser stores a random access key and recent briefs in localStorage. Expired entries are pruned on the next visit. Clearing browser data loses access. A run URL alone cannot retrieve outputs. Only fictional or public prompts should be used. Pending inputs are retained while processing. Completed examples and scores are accessible for 24 hours from submission. Individual prediction jobs expire within 30 minutes. Completed conversation pairs remain with the parent run for its lifetime. The worker keeps a model manifest and the winning weights if needed and removes job folders after 24 hours when online. The server discards stale queue records and rejects late completions. No remote command, model path or executable is accepted from a visitor.

Run `node test-mini.mjs` with Node 20+ for queue tests and `python test_auto.py` with the CLI test dependencies for local regression tests.

## Preference data

“Make RL data for Swedish Klarspråk” routes to the preference generator even in Classifier + RL mode. Explicit classification tasks keep the selected mode. Select Preference pairs for other briefs. The equivalent local command is `python train.pyz preferences output "Make RL data for Swedish Klarspråk"` with the Inkling environment. The output directory must be new.

Inkling drafts both alternatives. These are synthetic preferences for review, without human rankings or policy training. Inspect the facts, wording and choice of winner before use. Uncheck weak examples before downloading. Selections apply only to the current download. Split the JSONL on the split field before training. The small validation split is a smoke test.
