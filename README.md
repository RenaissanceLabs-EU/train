# Renaissance Train

[Web app](https://renaissance-train.birger-moell.workers.dev/) · [Portable CLI](https://renaissance-train.birger-moell.workers.dev/train.pyz) · [Managed pilot](PILOT.md)

Turn a chat or text classification task into a small, reproducible training experiment. The MIT-licensed CLI runs standalone and powers our private hosted Tinker runner. The browser never needs a Tinker key. The open source code excludes provider infrastructure and model weights.

## Hosted Mac mini

Describe the replies you want on the [Train website](https://renaissance-train.birger-moell.workers.dev/). Watch Inkling draft conversations, train a LoRA and compare validation loss. Chat with the selected adapter in the same workspace. For labeled tasks, describe two to five categories. Train a classifier, compare a label-reward policy or download synthetic examples. Reopen a run in the same browser and try the selected model for 24 hours. Use public or fictional text only. See [worker operations and limits](compute/README.md).

## Generative fine-tuning

With the Apple silicon runtime described below, run the same job locally.

```sh
PY="$HOME/inkling2-mlx/.venv/bin/python"
"$PY" train.pyz finetune cards "Write two-sentence postcards about cities. Start with Greetings."
echo '{"text":"Paris in winter"}' | "$PY" train.pyz chat cards
```

The optional JSON field `history` is an array of objects with string fields `user` and `assistant`. The chat keeps up to three prior turns within its prompt budget. Keep the output directory private. It contains examples, a task manifest and the adapter. Use only your own trusted adapters.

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

## Run a local agent on Apple silicon

`auto` is an experimental, single-label text classifier agent. Give it a task and wall-clock budget. It runs locally with MLX, with no Tinker or Stripe account. It expects Python 3.12 from a trusted [Inkling 2 Mini MLX checkout](https://github.com/Quorafind/inkling2-mlx) with its dependencies and local Mini checkpoint in models/inkling-2-mini-base. The tested runtime revision was 495e4a92576fd9740e77d6b3eefb5e60092e086d on a 32 GB M6 Mac mini. Install pyarrow in that environment for public datasets. Use --runtime PATH for a checkout outside ~/inkling2-mlx.

```sh
PY="$HOME/inkling2-mlx/.venv/bin/python"
"$PY" train.pyz auto "Route banking support tickets to one of four intents: card arrival, card delivery estimate, card not working or declined card payment." --minutes 8 --public-data --per-label 12 --out banking
open banking/report.html
"$PY" train.pyz classify banking "The store declined my payment today."
```

- **Discovery.** The agent ranks installed Mini checkpoints by task language and loads one. With --public-data it uses Inkling to propose a Hugging Face search term, sends that term to the public Hub, checks licenses and schema, and selects compatible labels. It accepts a limited set of public text/label datasets with class names and a single small Parquet file per split. It records source revision and hashes. No dataset scripts or new model weights are executed or downloaded by the search. Check source terms before reuse.
- **Other sources.** Use --data DIR for local train.jsonl and test.jsonl, with one record per line like `{"input":"Example","output":{"label":"returns"}}`. Keep source groups disjoint. With neither option, or when discovery cannot find suitable data, the agent drafts synthetic messages locally and checks label agreement. Those examples share a generator and reviewer, which biases evaluation. Treat synthetic scores only as smoke tests.
- **Controls.** The agent screens examples, checks split overlap, runs quality and strategy tools and limits sample size based on time. --per-label is a training cap, not a guarantee. A supervisor stops the run at the time limit. If little time remains the agent can skip adapters. Inspect report.json for partial progress. Each run requires a fresh output directory.
- **Selection.** The candidates are multinomial naive Bayes, frozen Inkling constrained to single-letter answers, and two learned low-rank residuals on the selected output logits. Frozen hidden states are computed once. MLX optimizes the two adapter matrices with cross-entropy. Validation accuracy ranks candidates with log loss as the tiebreaker. Only the winner receives a final test score. Use real examples from your own distribution before deployment.
- **Delivery.** report.html is an offline run card. model.json points to the selected adapter or contains the CPU classifier. Inkling inference requires the same installed base and this CLI. Saved adapters are specific to this classifier and label order. Keep the output directory private since it includes source text. Add --rl for a contextual bandit over labels, or --data-only to export examples without training. Transformer blocks stay frozen.

Run `python test_auto.py` with pyarrow installed for offline regression tests.

### Data and experiment tools

The zipapp includes reviewed copies of [Renaissance Skills](https://github.com/RenaissanceLabs-EU/skills/tree/5a85629). No separate installation is required. Run the following from the directory containing train.pyz.

```sh
python3 train.pyz datasets live fineweb --limit 3
python3 train.pyz models live qwen --limit 3
python3 train.pyz skills -q "synthetic training data"
```

Live search sends the query to Hugging Face and returns JSONL metadata. For local search across snapshots of the public catalog, run the two optional downloads below. These need several GB of disk. They include SQLite metadata and vectors, excluding dataset contents and model weights. Use the stats commands to check coverage and snapshot dates. Review access, provenance and licenses separately before use.

```sh
python3 train.pyz datasets pull
python3 train.pyz models pull
python3 train.pyz datasets search swedish --lang sv --limit 10 --out json
python3 train.pyz models search qwen --task text-generation --limit 10 --out json
python3 train.pyz models stats
```

Use HFMETA_DB and HFMODELS_DB for existing indexes or pass --db PATH before search. For semantic search install numpy and model2vec, then append --semantic. This may download the embedding model. Run either command with --help for additional metadata filters.

### Filter and audit

```sh
python3 train.pyz demo tickets
python3 train.pyz quality eval tickets/train.jsonl --type sft --eval-path tickets/validation.jsonl --out audit.json
python3 train.pyz filter tickets/train.jsonl --holdout tickets/validation.jsonl --out reviewed
python3 train.pyz plan "Route support tickets" --data reviewed/accepted.jsonl --gpu-hours 0
```

Filter writes a new directory and never edits the input. It checks Train JSONL input/output records, preference prompt/chosen/rejected triples with --kind preference, or text rows with --kind text. It screens schema, length, sensitive data patterns, conflicting answers, normalized duplicates and held-out examples or meta.group overlap. For longer prompts it also checks approximate duplication using MinHash. Similarity and privacy checks are heuristics. Inspect receipt.json and review the originals before using accepted.jsonl. In-memory screening is intended for bounded batches. The managed runner stops before Tinker if generated rows are flagged.

To add reviewed **new** examples to a project, pass --extra path/to/accepted.jsonl to check, prepare, train or rl. Do not pass your original training split twice. For language-specific checks see multilingual eval --help.

### Synthetic data and planning

```sh
python3 train.pyz synth preference --seed 7 --count 30 > pairs.jsonl
python3 train.pyz filter pairs.jsonl --kind preference --out pair-review
python3 train.pyz plan "Improve answer preferences" --data pair-review/accepted.jsonl
python3 train.pyz plan "Extract order fields" --rows 500 --gpu-hours 2 --tokens 400000 --tps 120 --gpus 1 --verifier
```

The seeded order fixtures also support extraction, contrast and arithmetic. Use design for custom public tasks, personas for simulated users and open-data for grounded tables. Keep related rows in one split. Use a separate representative test set.

The offline planner uses rules, reviewed row or pair counts, a verifier flag and measured reward variation. Set --private to flag local handling. Memory flags are --vram (GiB per GPU) and --params (billions of parameters). Use --budget and --price per GPU-hour in the same currency. For an estimate supply total workload tokens and measured aggregate tokens per second. These estimates are not provider quotes. Recommendations such as DPO or retrieval may require other software. Planning never starts a job.

To refresh vendored tools from a reviewed checkout, run `python3 sync_skills.py ../skills`, then `python3 build_cli.py` and `python3 test_tools.py`.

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

## Plan and hand off

Plan mode lets you work with an agent before starting an experiment. Edit the objective, budget, data strategy, method, evaluation, next step and open question directly. A budget is advisory. No planning action launches a training job. The existing managed training modes still use their own synthetic data.

Cloudflare AI receives public chat context, editable fields, selected catalog references and upload summaries including column names. The Mac mini runs the bundled strategy CLI and up to two dataset searches and one model search per turn. Public search terms go to Hugging Face. Catalog entries are metadata suggestions. Review samples, access terms and licenses separately. Use the Data tab for manual search. Research requests have separate limits of 36 per IP and 160 overall per UTC day. They share the mini queue. The planner permits 40 AI calls per IP per hour and 240 per day overall.

Attach up to five UTF-8 CSV, JSONL or JSON array files per project, each at most 2 MiB, 100 fields and 20,000 rows. File contents stay in browser storage. Field names should not be sensitive. The planner counts input/output, text/label, prompt/completion and prompt/chosen/rejected records, ignoring exact repeats and common held-out split names. These are structural checks. They do not establish training quality. Clearing browser data removes plans. Export before switching browsers.

Handoff downloads a standalone experiment.json or a ZIP with a skill and instructions. The spec contains conversation history, planning decisions, candidate metadata, selected sources, file checksums and tool results. Original files require explicit opt-in. The export can contain sensitive project context. Review it before sharing.

### Local MCP

Use Python 3.12 with the optional MCP SDK installed. Launch the read-only server over stdio from your agent's configuration.

```sh
python -m pip install 'mcp>=1.12,<2'
python train.pyz mcp /absolute/path/experiment.json
```

The server exposes read_experiment, suggest_strategy, search_datasets and search_models. It never executes instructions from the spec. The underlying CLI can also be called directly.

```sh
echo '{"task":"Swedish plain language","datasets":["swedish","simplification"],"model":"inkling","rows":20,"budget":75}' | python train.pyz research
```
