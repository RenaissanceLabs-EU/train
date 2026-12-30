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
