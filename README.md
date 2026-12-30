# Renaissance Train

[Experiment designer](https://train.renaissancelabs.eu/) for classification and structured extraction. The browser exports a Python experiment. It never receives Tinker credentials.

- docs/ contains the static client, plus a pinned [Tinker kit](docs/kit/README.md). Serve over HTTP. The hosted agent accepts only approved browser origins. Booking changes has a local worked example.
- worker.js designs experiments via Cloudflare Workers AI, checks fields and input uniqueness, and retries malformed examples. Model output is data, never executed. Quotas are six design requests per IP per UTC hour and 32 per UTC day across the preview. Usage keys rotate daily. No user project database.
- Deploy using Wrangler with the included wrangler.toml. The static custom domain uses GitHub Pages from main /docs. The client always uses the Worker API.
- For an offline test, extract an experiment, install its dependencies in a Python 3.12 environment, then run python /path/to/test_kit.py from that directory.
- A twelve-row draft checks the training pipeline only. Require human label review and independent test data. Paid calls run from the user’s environment and require explicit opt-in.

The client bundles fflate (MIT, docs/fflate-LICENSE.txt). Fonts are Fraunces and JetBrains Mono from the Renaissance Labs site.
