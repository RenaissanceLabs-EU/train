# Renaissance Train

[Experiment designer](https://train.renaissancelabs.eu/) for classification and structured extraction. Describe a task to train a classifier and test predictions immediately. Download the weights with an offline browser preview and a Node script. Python experiments are available under Advanced options. It never receives Tinker credentials.

- docs/ contains the static client, plus a pinned [Tinker kit](docs/kit/README.md). Serve over HTTP. The hosted agent accepts only approved browser origins. Booking changes has a local worked example.
- worker.js designs experiments via Cloudflare Workers AI, checks fields and input uniqueness, and retries malformed examples. Model output is data, never executed. Quotas are six design requests per IP per UTC hour and 32 per UTC day across the preview. Usage keys rotate daily. No server-side project database.
- Deploy using Wrangler with the included wrangler.toml. The static custom domain uses GitHub Pages from main /docs. The client always uses the Worker API.
- For an offline test, extract an experiment, install its dependencies in a Python 3.12 environment, then run python /path/to/test_kit.py from that directory.
- A twelve-row draft checks the training pipeline only. Require human label review and independent test data. Paid calls run from the user’s environment and require explicit opt-in.

The client bundles fflate (MIT, docs/fflate-LICENSE.txt). Fonts are Fraunces and JetBrains Mono from the Renaissance Labs site.

## Three training options
- Custom briefs train in the Worker. Two regularization settings are compared by four-fold cross-validation on the training rows, followed by refitting and measuring per-label binary log loss every four steps on both splits. The final four synthetic rows are excluded from model selection. No hosted inference endpoint is created.
- Browser training for demos, saved projects and corrections uses local word and character features with one-vs-rest kernel logistic training. The WebGPU compute pass fits coefficients (80 updates), with a JavaScript fallback. Inference and feature extraction use the CPU. The label vocabulary comes exclusively from training. Correct new predictions to add examples, then export weights and the Node inference script. Run node test-browser.mjs for the CPU regression suite.
- Laptop runs Qwen2.5-0.5B-Instruct on CUDA, Apple MPS or CPU. See docs/local/README.md. No remote model API is used by laptop.py.
- Tinker exports a hosted Inkling experiment using the user's own Tinker account. No Renaissance credit sales or hosted billing.
- The optional Save on device action stores project inputs and labels in localStorage. Only the initial custom brief is sent for AI design. The included demos, edits, browser predictions and corrections do not call the designer.
