# Production delivery

A successful `CI` completion for a push to `main` triggers `.github/workflows/production-delivery.yml` through `workflow_run`. After secret scanning, it calls `production-runtime-sync.yml` in public `tsilva/.github`. That entry point calls the trusted OIDC workflow at a reviewed full commit SHA. The privileged job checks out only the shared implementation, rechecks the same latest main commit's already successful CI, and syncs its fixed Production allowlist. The separate `production-sentry-fleet-prebuilt.yml` entry point builds the exact commit, stages its prebuilt artifact on Vercel, verifies that deployment, then promotes it to production. Vercel's automatic Git deployments remain disabled so they cannot race synchronization.

Automatic delivery accepts only successful main-push CI from this repository,
for the same SHA as the delivery run and the current head of `main`. The CI
workflow path, immutable repository IDs, run ID and rerun attempt are checked
again against GitHub before secret access. Failed, cancelled, forked, stale or
superseded runs cannot deploy. Manual and secret-change relay dispatches remain
available, but fail immediately if the latest exact-commit CI is not already
successful. CI artifacts and caches are not imported into the trusted sync job.

Infisical remains the source of application secrets. The shared GitHub reader has Viewer access to the assigned production vaults, and the completed rollout requires its server-side OIDC policy to match the exact approved reusable workflow revision, caller repository IDs, owner ID, main branch and Production context. The trusted `apps.json` selects the source vault and destination from the immutable caller repository ID; app files and inputs cannot change that mapping. The reader itself can access all assigned vaults inside the trusted job. The Infisical reader token stays in the trusted job, which sends the allowlisted values only to their configured Production destination. The Vercel deployment credential remains in this repository's GitHub Production environment.

The shared [trust contract](https://github.com/tsilva/.github/blob/main/.github/actions/production-delivery/README.md) explains how the SHA-pinned entry points and the immutable OIDC workflow work together. Source/destination mappings, credential handling and boundary tests are maintained centrally; no app code executes in the privileged job.

The workflow does not run on pull requests or forks, export `.env` files, upload secret artifacts, delete secret variables, or change preview/development variables. All required source keys and destination targets are checked before writes. Failed CI or sync prevents deployment. Existing production remains live on failure.

Automatic secret-change delivery uses a standalone Cloudflare Worker with a private GitHub App, independent of application deployments. Each vault's signed General webhook is restricted to `prod`, `/`, and `secrets.modified`. The relay receives event metadata and never fetches application secrets. It verifies raw-body HMACs and timestamps, stores pending routing metadata durably, coalesces bursts and retries dispatches during GitHub outages. A per-repository installation token starts only the fixed entry workflow on `main`. The relay endpoint is `https://production-deployment-relay.tsilva-production-delivery.workers.dev/infisical`. Webhook activation and per-app live verification are required before calling the automatic path operational.

Use **Actions → Production delivery → Run workflow → main** to recover after fixing a failed workflow. A relay acknowledgement confirms durable acceptance, and a GitHub dispatch acknowledgement confirms only that the run was accepted. Neither confirms deployment success. There is no polling schedule. Deployment credentials expire after one year and need rotation before expiry.

Native Infisical syncs are disabled after this workflow has successfully replaced them. Updating a deployment credential in GitHub does not replace application keys in Infisical.

Review's Realtime rollout requires migration `0007_review_realtime_revisions`, Realtime enabled on the Production Neon branch, and that branch's `NEON_REALTIME_URL` and `NEON_REALTIME_SECRET` in the isolated production vault. The trusted shared delivery allowlist must include both keys before deployment; classify `NEON_REALTIME_URL` as public configuration and `NEON_REALTIME_SECRET` as a private Secret. Preserve separate values across environments and restrict Production's Realtime allowed origins to the deployed app origins. Setting up Development does not configure Production or authorize a deployment. See the [live Review update design and verification](local-development.md#live-review-updates).

Production and Preview call OpenRouter directly with their own server-only `OPENROUTER_API_KEY`. Production delivery reads this key only from this app’s isolated production Infisical project; it never copies a development key. Missing production keys fail closed. AgentBridge is used only for development. Production text requests use `deepseek/deepseek-v4.1-flash-1017` with low reasoning effort. Embedding requests retain their existing models and declared embedding spaces.

Production delivery classifies public settings through the pinned `configNames` list; all other allowlisted values remain write-only Secrets. Vercel’s Require Separate Values policy stays enabled: real Production secrets must differ from non-production values. Existing variables are updated by their exact Production IDs. A legacy Secret explicitly listed as public configuration is replaced only in Production because Vercel cannot convert it to Config in place; Preview and Development rows are preserved. Provider responses and credential values are never logged. A failed sync holds deployment; rerun delivery after fixing the named key at its source.

The Vercel Preview and Production application pools prefer `X25519MLKEM768`
for TLS key exchange and offer `X25519` as a fallback. The pool preserves the
connection URL's certificate and hostname verification settings. Local and CI
database connections without TLS continue to use their existing configuration.

## Staging a prebuilt deployment

The R2 build embeds the release ID in the Next.js server configuration.
Keep runtime deployment ID lookup disabled for this build. A cached homepage
can still work when dynamic routes fail to start. After promotion, check
signed-out requests to both `/sign-in` and `/sign-up` for HTTP 200, the Clerk
interface and no shared cache hits. Keep authentication and learner data private.

Use **Actions → Production delivery → Run workflow → main** with **stage_prebuilt** selected to build and verify a Vercel deployment while production domains keep serving the live release. Leave the option clear for a production delivery.

GitHub Actions seals the source maps from the exact Production build and removes them from the prebuilt deployment. The trusted shared upload job reads the central Sentry upload token from Infisical and confirms that Sentry processed the bundle before Production promotion. The build receives only public Sentry configuration.

The GitHub Production variable `VERCEL_PUBLIC_BUILD_OVERRIDES` holds the explicitly public build values whose Vercel rows are non-readable. Update the public copies when changing those frontend settings.

The pinned shared migration job reads only `DATABASE_URL_UNPOOLED` from Waxon
Production in Infisical through GitHub OIDC. Rotate it in Infisical. No GitHub
database secret is required. The job checks the exact main commit's Drizzle
journal and SQL against the [reviewed migration manifest](https://github.com/tsilva/.github/blob/82487b4b54ae7d5580711e3877f1d89965b866fa/.github/actions/production-delivery/README.md#waxon-database-migrations).
It verifies the ledger in a read-only transaction and applies reviewed pending
migrations before publication. For new migrations, review the SQL, extend the
shared manifest and authorize its new workflow SHA before adopting the matching
pin here. A missing baseline or divergent history stops delivery. Staging and
compilation receive no database credential.

The optional semantic-tag backfill remains a separate operator command.

## Documentation-only changes

CI still runs on `main`. Before automatic delivery, GitHub compares the candidate
with the previous successful automatic run. Changes confined to Markdown under
`docs/` and the root documentation files listed in the workflow skip deployment.
The check considers both names of a renamed file. Mixed changes, missing history,
divergent commits and comparisons of 300 or more files follow normal delivery.
Manual and secret-change dispatches still require successful CI and bypass this filter.

## Provider-managed Production bindings

The owner approved the following exceptions for this project's Production
environment on 2026-12-16. The integration owns provisioning and rotation.
Keep these bindings outside the Infisical sync. Review any new key or change
of scope separately. The approval covers only the names listed here.

### Neon

Vercel's Neon integration supplies these Production-only bindings. Treat the
entire set as private, including connection metadata bundled with credentials.
The application’s unprefixed database credentials remain under Infisical
delivery. The integration owns only the prefixed aliases below.

- `NEON_PROD_AWS_ACCESS_KEY_ID`
- `NEON_PROD_AWS_ENDPOINT_URL_S3`
- `NEON_PROD_AWS_REGION`
- `NEON_PROD_AWS_SECRET_ACCESS_KEY`
- `NEON_PROD_DATABASE_URL`
- `NEON_PROD_DATABASE_URL_UNPOOLED`
- `NEON_PROD_NEON_AI_GATEWAY_BASE_URL`
- `NEON_PROD_NEON_AI_GATEWAY_TOKEN`
- `NEON_PROD_NEON_DATA_API_URL`
- `NEON_PROD_NEON_PROJECT_ID`
- `NEON_PROD_PGDATABASE`
- `NEON_PROD_PGHOST`
- `NEON_PROD_PGHOST_UNPOOLED`
- `NEON_PROD_PGPASSWORD`
- `NEON_PROD_PGUSER`
- `NEON_PROD_POSTGRES_DATABASE`
- `NEON_PROD_POSTGRES_HOST`
- `NEON_PROD_POSTGRES_PASSWORD`
- `NEON_PROD_POSTGRES_PRISMA_URL`
- `NEON_PROD_POSTGRES_URL`
- `NEON_PROD_POSTGRES_URL_NON_POOLING`
- `NEON_PROD_POSTGRES_URL_NO_SSL`
- `NEON_PROD_POSTGRES_USER`

## Cloudflare delivery

The public page allowlist is `/`, `/privacy-policy`, `/terms-and-conditions`. Use a 24-hour Cloudflare
lifetime with browser revalidation only after enabling the shared cache contract.
Sessions, authentication, library, review, admin and API routes bypass shared caching.

Keep local and initial builds on the origin. Only the registered publisher sets
`NEXT_R2=true` to serve immutable Next bundles from `https://assets-waxon.tsilva.eu`.
Verify the staged release and every published object before promotion. After
promotion or rollback, purge only the application hostname and check the new
release marker, cache hits, asset URLs and private request bypasses.
