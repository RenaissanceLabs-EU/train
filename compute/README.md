# Mac mini worker

The public site uses the Worker at the same origin for a small synthetic classification service. The Mac polls over HTTPS and does not open a port. A dedicated Durable Object serializes jobs. The Stripe/Tinker pilot has separate credentials and state.

## Job types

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

A run receives up to four minutes of local CLI time. The queue permits five active requests including one running at a time. Predictions get priority. Daily caps reset at UTC midnight. The public preview permits 4 new experiments per IP and 24 overall, with 10 prediction attempts per model and 120 overall. Quick preview runs separately. The public queue never calls Stripe or Tinker.

The browser stores a random access key in localStorage. Clearing browser data loses access. A run URL alone cannot retrieve outputs. Only fictional or public prompts should be used. Pending inputs are retained while processing. Completed examples and scores are accessible for 24 hours from submission. Prediction responses expire within 30 minutes. The worker keeps a model manifest and the winning weights if needed and removes job folders after 24 hours when online. The server discards stale queue records and rejects late completions. No remote command, model path or executable is accepted from a visitor.

Run `node test-mini.mjs` with Node 20+ for queue tests and `python test_auto.py` with the CLI test dependencies for local regression tests.
