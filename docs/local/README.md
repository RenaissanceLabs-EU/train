# Train on your laptop

This pack runs Qwen2.5-0.5B-Instruct with PyTorch and PEFT. No Tinker account or hosted training credits. First use downloads software and model files from PyPI, Python distribution mirrors and Hugging Face. Your examples stay on this machine when using laptop.py. The optional online designer used before downloading the pack is separate.

## Setup
Unzip into a writable folder and open a terminal there. Install uv from https://docs.astral.sh/uv/getting-started/installation/ if needed. Use macOS on Apple silicon, or a supported Linux or Windows computer with Python 3.12. Allow 16 GB of RAM and 12 GB free disk as a starting estimate. A recent NVIDIA GPU or Apple silicon is recommended. CPU works more slowly. NVIDIA requires compatible drivers and PyTorch. The actual device and available memory are checked when the script starts. Package setup can consume several gigabytes before the first check.

    uv run --python 3.12 laptop.py check
    uv run --python 3.12 laptop.py generate

If using an existing Python 3.12 virtual environment instead, install requirements.txt with pip and replace “uv run --python 3.12” with “python”. The shared run.py module contains the scoring helpers. Use laptop.py for all local commands.

## Review and train
Generate writes paraphrases of training rows to runs/NUMBER/candidates.jsonl. Labels are inherited and can be wrong. Check meaning, remove near-duplicates and copy only accepted lines into a new reviewed.jsonl in the project folder. Use one of these commands, with or without the additional data.

    uv run --python 3.12 laptop.py train --extra reviewed.jsonl
    uv run --python 3.12 laptop.py train

Train evaluates the base model, fits one epoch of rank 8 LoRA on query and value projections using assistant tokens only, saves the adapter and evaluates the same four synthetic validation cases. Inspect base.json and adapted.json in the printed run folder. “exact” counts fully correct JSON objects, ignoring key order. Non-JSON responses fail. Four synthetic cases only test the pipeline. Evaluate on an independent, human-reviewed set before use. If GPU memory runs out, close other applications or append --cpu.

## Try the adapter
Replace NUMBER with the training run directory and enter a new input when prompted. Keep experiment.json unchanged.

    uv run --python 3.12 laptop.py predict --adapter runs/NUMBER/adapter

Treat run folders as private. They contain data snapshots, metrics and model artifacts. The adapter needs the original Qwen model. Model card and license at https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct
