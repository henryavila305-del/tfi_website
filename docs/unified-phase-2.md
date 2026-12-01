# TFI Phase 2 review

Run `npm run dev` from the repository root on Node.js 22+. Open http://127.0.0.1:4173/scores.html?sport=nfl. Open an NFL game, choose Research matchup, then Log a test bet. Use either of the two access keys printed by the local server. Submit a bet, select its grade, and export CSV. Close the tracker and reopen with the other key to compare accounts.

Run `node scripts/check-tracker-beta.mjs` from the repository root to verify the test-account boundaries without requiring a live ESPN slate.

The local server binds to loopback. Test keys are random per start and records are kept in process memory. Hosted previews display a closed tracker. The public research screen still identifies ESPN and the last feed check time. No AI explanation or real-member entitlement is enabled. A dedicated staging database and verified Whop test credentials/product mapping are required for a hosted subscriber beta.
