# Renaissance Train

[Web app](https://renaissance-train.birger-moell.workers.dev/) · [Portable CLI](https://renaissance-train.birger-moell.workers.dev/train.pyz) · [Managed pilot](PILOT.md)

Turn a text classification task into a small, reproducible training experiment. The MIT-licensed CLI runs standalone and powers our private hosted Tinker runner. The browser never needs a Tinker key. The open source code excludes provider infrastructure and model weights.

## CLI

Use Python 3.12. Download train.pyz or build it from this repository with `python3 build_cli.py`. No dependencies or network are needed for the demo and checks.

```sh
python3 docs/train.pyz demo tickets
python3 docs/train.pyz check tickets
```

Generate a different project with `python3 docs/train.pyz design "Route customer tickets to billing or access" support`. This sends the brief to the Renaissance Cloudflare agent. Use only public or invented data. To replay a project downloaded from the managed page or supply a local plan, use `python3 docs/train.pyz init experiment.json replay`. The input format is illustrated in [tickets.json](docs/tickets.json). Each project is a new directory with editable JSONL splits and a pinned trainer.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r tickets/requirements.txt
python docs/train.pyz prepare tickets
```

Review examples and set TINKER_API_KEY privately. The following commands spend your own Tinker balance. Use `train` for supervised LoRA or `rl` to run supervised training followed by one optional reward update.

```sh
python docs/train.pyz rl tickets --approve
echo 'My login code expired' | python docs/train.pyz predict tickets/runs/RUN_ID/model.json --approve
```

Replace RUN_ID with the directory printed by the CLI. The model file references a Tinker checkpoint and requires access to the same account. The hosted project download contains the task and examples for retraining, excluding the private sampler reference.

The CLI compares exact JSON matches on four synthetic validation rows before and after tuning. RL samples four responses per training input, uses group-centered exact-match rewards, and skips constant-reward groups. If the RL checkpoint ties or trails supervised tuning, the preview uses the supervised checkpoint. These experiments test a pipeline. Use larger datasets and independent evaluation before deployment.

Run `node test-browser.mjs`, `npm ci && node test-pilot.mjs` (Node 20+) and `python test_cli.py` after installing the SDK. The latter uses real rendering and a simulated service. Rebuild train.pyz after editing the CLI or trainer.

## Free web preview

- docs/ contains the static client, plus a pinned [Tinker kit](docs/kit/README.md). Serve over HTTP. The hosted agent accepts only approved browser origins. Booking changes has a local worked example.
- worker.js designs experiments via Cloudflare Workers AI, checks fields and input uniqueness, and retries malformed examples. Model output is data, never executed. Quotas are six design requests per IP per UTC hour and 32 per UTC day across the preview. Usage keys rotate daily. No server-side project database.
- Deploy using Wrangler with the included wrangler.toml. The static custom domain uses GitHub Pages from main /docs. The client always uses the Worker API.
- For an offline test, extract an experiment, install its dependencies in a Python 3.12 environment, then run python /path/to/test_kit.py from that directory.
- A twelve-row draft checks the training pipeline only. Require human label review and independent test data. Paid calls run from the user’s environment and require explicit opt-in.

The client bundles fflate (MIT, docs/fflate-LICENSE.txt). Fonts are Fraunces and JetBrains Mono from the Renaissance Labs site.

## Other training options
- Custom briefs train in the Worker. Two regularization settings are compared by four-fold cross-validation on the training rows, followed by refitting and measuring per-label binary log loss every four steps on both splits. The final four synthetic rows are excluded from model selection. No hosted inference endpoint is created.
- Browser training for demos, saved projects and corrections uses local word and character features with one-vs-rest kernel logistic training. The WebGPU compute pass fits coefficients (80 updates), with a JavaScript fallback. Inference and feature extraction use the CPU. The label vocabulary comes exclusively from training. Correct new predictions to add examples, then export weights and the Node inference script. Run node test-browser.mjs for the CPU regression suite.
- Laptop runs Qwen2.5-0.5B-Instruct on CUDA, Apple MPS or CPU. See docs/local/README.md. No remote model API is used by laptop.py.
- Tinker exports a hosted Inkling experiment using the user's own Tinker account. The separate managed pilot uses Stripe test mode.
- The optional Save on device action stores project inputs and labels in localStorage. Only the initial custom brief is sent for AI design. The included demos, edits, browser predictions and corrections do not call the designer.
