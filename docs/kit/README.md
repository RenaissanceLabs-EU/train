# Renaissance Train
A bounded text-to-JSON research experiment, not a trained model. Review experiment.json and both splits. The supplied synthetic rows are a wiring test, not a generalization test.

## Local review
Use Python 3.12. Run commands from the extracted folder.
    python3 run.py check
    python3 -m venv .venv
    source .venv/bin/activate
    python -m pip install -r requirements.txt
    python run.py prepare

Check needs only Python. Prepare uses the Inkling renderer and may download tokenizer assets. The constant baseline predicts the most common complete training target. To score predictions from another system, write one flat JSON prediction per validation row in the same order, then run:
    python run.py score --predictions predictions.jsonl

## Tinker
Use https://tinker-docs.thinkingmachines.ai/ to confirm access, current prices and model availability. Set TINKER_API_KEY in your terminal environment only. Never paste secrets into the website. Each command below submits billable calls, independently. Tinker receives prompts, examples and/or tokenized training data. Use fictional or authorized data only.
    python run.py generate --approve
    python run.py baseline --approve
    python run.py train --approve
    python run.py rl --approve

Generate asks Inkling for four new training candidates without showing validation labels. Review all rows manually, remove near-duplicates and edit before using --extra runs/NUMBER/candidates.jsonl with train or rl. Train runs the base evaluation too. RL runs the entire supervised experiment again, then one optional group-centered policy update with exact JSON reward, four samples per input on up to eight training rows. Skip RL if multiple answers are acceptable or the grader is unreliable. No reward variation skips the step. No estimate here is a spending cap.

## Method
Edit the instructions before training. Each input must be unique, output a flat object with consistent string fields. The batch size is the largest divisor of the training row count up to four. Prefer multiples of four to reduce optimizer steps. One shuffled epoch, rank 16 LoRA, assistant-only cross entropy, Cookbook model-specific starting LR with linear decay. Max completion 256 tokens. Check token lengths before use. The sampler checkpoint paths in runs/ are hosted references, not local weights. Verify retention with Tinker. Compare base.json, sft.json and optional rl.json on the same validation examples. Inspect JSONL predictions for individual errors. Null denotes an unparsable result. Key order is ignored. Extra keys and changed string values fail exact match.

Before production, establish a rules or prompting baseline, agree on error costs and review labels independently. Split real examples by entity and time before generating variants. Never optimize on a final test set. Preserve an untouched test set and run it only after selection. Monitor abstentions and rare errors separately. A good result on four synthetic validation items is not evidence of deployment readiness.
