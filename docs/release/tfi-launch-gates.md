# TFI subscriber launch gates

The SQL candidate in this directory adds separate tables for personal bets, expiring entitlements, and a database switch that starts disabled. It deliberately sits outside the automatic migration directory. It leaves editorial picks, the public scoreboard, and existing billing alone.

## Before enabling
1. Record the current production deployment and confirm rollback access. Keep a protected preview.
2. Finish browser acceptance with two test accounts on the same browser: research, save, grade, ROI, CSV download, sign out, and check account isolation after switching. Visually check public, Tablet, Broadcast, and OBS.
3. Bind a verified Whop identity to the correct authenticated account. Use the exact authorized analytics product ID and sandbox credentials to prove entitled, nonmember, and revoked behavior. A trusted backend may issue short-lived entitlement rows only after server-side verification. Remove rows on verified revocation. Until that integration is proven, leave the switch off. Browser clients have read-only access to their own entitlement state.
4. After separate production approval, apply the additive candidate with the switch off. Verify direct database policies using test identities, then enable only after the approved entitlement service and production UI are verified.

## Disable and roll back
- Turn off the tracker at the database layer: `update public.tfi_tracker_release set enabled = false where singleton;`
- Check a previously entitled account is blocked from direct reads, inserts, grades, and CSV. Any export endpoint must use the user's database authorization, so the same switch applies.
- If the release affected another route, restore the recorded prior deployment and smoke-test Live Scores. Leave personal bets intact. Do not remove tables just to roll back the UI.

## Historical Premium record
The November 12 commit e66b14e explicitly calls 66–32 owner-reported. The November 8 website table shows 64–32. The later Main Premium database sample adds 10 wins, 6 losses and 1 push for November 13–29, which reconciles to the website's 76–38–1. Neither outcome metadata nor the owner correction establishes posting time or price for every pick in the baseline. Keep the aggregate out of verified case-study claims while reconciling the dated publication archive. Record the original published timestamp, price, event, grading, and any stake evidence before reporting an ROI.
