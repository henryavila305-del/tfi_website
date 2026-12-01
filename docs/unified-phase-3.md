# Phase 3 hosted staging

Set Preview-only Vercel variables TFI_STAGING_SUPABASE_REF and TFI_STAGING_SUPABASE_KEY (publishable key). Use a dedicated Supabase staging project and apply the included migration there only. Disable public signup on staging and create two internal test users with admin-controlled app_metadata.tfi_tracker_staging = true. Do not use production refs or service credentials. Work from the Phase 3 preview, open an NFL matchup, log and grade a test bet, then export CSV. Repeat from a second account with the first account's bet ID for boundary checks. Browser tokens are held in memory and a page reload requires sign-in.

This staging gate uses Supabase test identities only. No Whop entitlement or real subscriber access is enabled by this code. The environment guard closes the hosted API on production and on unconfigured previews.
