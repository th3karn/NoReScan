# CodeRecall cloud and recovery

Local scanning, local teams, and the extension registry work without an account. Run `coderecall init` once in each project. To bypass cached file metadata, run `coderecall scan --force`.

## Backup compatibility

Run `coderecall backup vault.json` and enter the passphrase at the hidden prompt. Use `coderecall restore vault.json` inside an initialized workspace to merge the memory into that workspace. This restores indexed information only. Keep source files in version control. A restore replaces matching file snapshots and dependencies, retains unrelated files and skips duplicate decisions. Verify the result with a forced scan.

For unattended use, inject NORESCAN_BACKUP_PASSPHRASE from a secret manager or set NORESCAN_BACKUP_KEYRING=1 to read a previously provisioned credential. Use the generic password service “CodeRecall Backup” on macOS, the Secret Service attribute service=norescan-backup on Linux, or a SecretManagement entry named CodeRecallBackup on Windows. The environment passphrase takes precedence. The old --passphrase option has been removed.

For an older archive, supply the original passphrase explicitly. If the archive used the prior CLI default, retrieve that value from the original release in a trusted environment. Treat the archive as exposed. Restore in a clean workspace, rescan from the matching checkout and create a fresh backup with a new unique secret. Verify the replacement before retiring the old file.

## Optional Supabase deployment

Apply both SQL migrations in order on a staging project with Supabase Auth. Use a separate project from Orbit. The CLI requires NORESCAN_SUPABASE_URL and NORESCAN_SUPABASE_PUBLISHABLE_KEY. Set NORESCAN_TOKEN to a current Supabase user access token for `coderecall login`, then unset it. Never supply a service-role key to the client. Old simulated credentials are ignored. The new account file is cloud-v2.json in NORESCAN_HOME or ~/.norescan. Sign in again when a session expires.

Run `coderecall devices` to list devices and `norescan revoke-device ID` to block future registration of that device ID. Revoke compromised sessions in Supabase Auth separately.

## Billing staging checklist

Deploy norescan-billing with gateway JWT verification disabled for provider webhooks only. The handler checks user access tokens on checkout and cancellation, and requires a provider signature for webhook delivery. Keep the function's service-role credential on the server.

For each provider set PREFIX_API_KEY, PREFIX_WEBHOOK_SECRET, PREFIX_PRO_PRICE_ID and PREFIX_TEAM_PRICE_ID with PREFIX equal to STRIPE, PADDLE or RAZORPAY. Razorpay also requires RAZORPAY_KEY_ID and uses plan IDs for its price variables. Stripe requires CHECKOUT_SUCCESS_URL. Paddle defaults to sandbox. Use test credentials for the other two providers. Match the monthly prices to the displayed amounts before testing checkout.

Route subscription events to the function with ?webhook=stripe, ?webhook=paddle or ?webhook=razorpay. Check the provider's subscription metadata contains norescan_order. Test an active subscription, duplicate delivery, cancellation, expiration and an invalid signature. Confirm the resulting plan with `coderecall whoami`. Do not enable production checkout until these checks pass.

## Team collaboration

Use `coderecall team create Agency --cloud --seats 3` with a verified account and enough paid seats. The default without --cloud stays local. Use `coderecall team invite ID person@example.org --cloud` to reserve a seat. Share the organization ID directly with the invitee. No email is sent. The matching verified account runs `coderecall team accept ID`, then `coderecall team config ID --cloud`. Cloud membership does not upload the local repository.

## Releases

A manual release on main bumps all 13 packages, builds, tests and packs them, then pushes the version commit and tag. The workflow needs permission to push both refs. For partial publication, rerun the failed job for the same version or use its existing tag. Do not dispatch another bump to retry a partial release. Confirm trusted publishing is configured for every package before starting.
