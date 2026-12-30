# Private managed pilot

The Cloudflare Worker manages invitations, checkout and the queue. An outbound-only Python process runs the public CLI on a trusted host. No inbound port or GPU is required. This pilot accepts **only Stripe test credentials**. Tinker calls still cost real money.

1. Install Node 20+, run `npm ci`, build with `python3 build_cli.py`, and deploy with `npx wrangler deploy`. Serve the pilot on the same origin as the Worker. Set TRAIN_URL on the runner if self-hosting. The free designer's browser origin allowlist in worker.js also needs your origin when self-hosting.
2. In Stripe test mode register the HTTPS endpoint `/api/pilot/webhook` for `checkout.session.completed`. Use `npx wrangler secret put STRIPE_SECRET_KEY` with the test secret and `npx wrangler secret put STRIPE_WEBHOOK_SECRET` with that endpoint's signing secret. Checkout is card only. A signed paid €10 test session grants 10 test credits once. Redirects grant nothing.
3. Generate an independent random 32-byte value per invite. Give the raw key privately to its holder. Store only comma-separated SHA-256 hex digests with `npx wrangler secret put PILOT_HASHES`. Remove a digest to revoke access. A key is the entire account credential. The browser stores it in sessionStorage until sign-out or tab closure.
4. Generate a separate high-entropy runner token with `openssl rand -hex 32`. Store the same value with `npx wrangler secret put RUNNER_KEY` and in the runner environment as RUNNER_KEY. Keep all secrets out of source, logs and docs/. Never use a pilot key as the runner token.
5. On an always-on trusted Python 3.12 host install `python -m pip install -r docs/kit/requirements.txt` in a virtual environment. Set TINKER_API_KEY only on that host. Verify the account supports Inkling-2-Small and check provider spending limits. Start one supervised process with `python docs/train.pyz serve --approve`. This authorizes real training and sampling for the invited pilot. The host polls the queue and reports a heartbeat. Stop the process to pause new compute.
6. Verify test checkout, webhook delivery, the first training job, a fresh inference and project export before inviting others. Use [Stripe test cards](https://docs.stripe.com/testing). The Worker refuses live keys. Going live requires separate pricing, authentication, payment reconciliation and retention decisions.

Generate an invite locally in a private terminal.

```sh
python3 -c 'import secrets,hashlib; k=secrets.token_hex(32); print("Private invite",k); print("Digest",hashlib.sha256(k.encode()).hexdigest())'
```

## Operating limits

Default per invitation is three training attempts including failures, 10 predictions per successful job and 40 prediction attempts overall. PILOT_MAX_RUNS may override the training limit. A supervised job reserves 3 test credits. A supervised plus RL experiment reserves 5 even if no rewards vary. These test values are illustrative. No live payment is accepted.

The durable ledger serializes debit and enqueue. One job per invitation may be active at once. Queued and training jobs expire after one hour each, inference after five minutes. Failure or expiry restores credits or the prediction allowance once. The service never automatically resubmits an expired job. Expiration cannot reverse provider costs already incurred. Monitor the provider account.

Briefs, generated examples, results, model paths, test messages, receipts and hashed account identifiers persist in the pilot Durable Object. There is no automatic deletion schedule. Use fictional data only. Job files are temporary on the runner. Tinker retains provider-side checkpoints under the operator account. The preview uses the selected sampler through the authenticated queue. It is not a public model endpoint.
