# RUDI recipe photos

The existing recipe text provider is unchanged. The optional image component issues one bounded FLUX.1 Schnell request when a detailed recipe is first opened. Suggestions and old saved recipes never generate images. Successful JPEGs are cached by a keyed hash of the dish under one SQLite Durable Object; RUDI stores only the reference with a saved recipe. Model failures and exhausted quota leave the full recipe usable.

## Configuration

- Deploy this Worker with its AI and SQLite Durable Object bindings into the existing personal RUDI Cloudflare account. No new R2 bucket or paid model is needed.
- Store a new random secret of at least 32 characters as `RECIPE_PHOTO_SECRET` on the Worker and as `RUDI_RECIPE_PHOTO_SECRET` in Vercel. Use the same value in both places. Keep it out of source, logs, screenshots and browser.
- Vercel `RUDI_RECIPE_PHOTO_URL` is the Worker HTTPS origin, with no route suffix. If either Vercel variable is missing, the UI continues to show text-only recipes.
- `RECIPE_PHOTO_DAILY_CAP` accepts 0–8 attempts per UTC day (default 8), including failures. Setting it to 0 stops new generations without hiding cached images. SQLite reserves the daily allowance globally before launching the model and coalesces concurrent requests for the same dish. Attempts that fail have a two-minute shared cooldown. Images older than 180 days are pruned when new images are generated. Maximum JPEG size is 1.5 MiB and the oldest images are evicted if their combined data exceeds 384 MiB.

- An optional Vercel-only `RUDI_RECIPE_PHOTO_TEST_UNTIL` may hold a UTC ISO timestamp ending in Z or an epoch in milliseconds. It activates only when expiry is no more than one hour ahead, only for the authenticated Рустам account, and only with a valid generation ticket. The Worker receives the expiry but never the actor. The extra attempts are limited to a separate 42 per UTC day (50 total maximum with regular attempts); the normal allowance and Cloudflare's own Free limits are not changed. The override expires automatically.

## Non-generating smoke check

POST `/recipe-photo` with `{"key":"0000000000000000000000000000000000000000000000000000000000000000"}` and the configured Authorization Bearer secret. On an empty cache it returns 404, without calling the model. The same request without authorization returns 401. In RUDI the browser never receives this secret, and the proxy requires an authenticated RUDI session.

Only the generated dish title and up to seven ingredient **names** go to the model. The user's profile, raw input, recipe steps and quantities are not forwarded. The generation ticket is authenticated, actor-bound and valid for 10 minutes; saved recipes store only an opaque image reference, not a ticket. Pictures are labeled as AI illustrations.
