# bKash Ledger implementation plan

## Build
- Replace the placeholder at `/` with a mobile-first bKash Ledger experience: dashboard, transaction capture, client ledgers, history, and one-handed bottom navigation.
- Support SMS parsing and Bengali/English receipt-photo extraction. Show extracted fields for review before saving; keep the supplied screenshot as a parsing reference, not as an automatic financial record.
- Capture owner assignment, actual-owner phone, purpose, personal funds, split allocations, unassigned transactions, statuses, duplicate TrxID warnings, search/filters, and copyable client statements.
- Use a signed-in account for private ledger data. Provide email/password, Google, and Lovable sign-in through Lovable Cloud; preserve email confirmation defaults.

## Cloud data and receipt storage
- Create `clients`, `transactions`, and `transaction_allocations` tables. Keep all rows scoped to the authenticated user with explicit grants and RLS policies; make `trx_id` globally unique. Store raw SMS/receipt details and private receipt object paths.
- Use the allocations table for multiple owners, personal money, and partial assignments; compute dashboards and client balances from transaction direction and allocations.
- Create a private receipt bucket and owner-folder storage policies. Regenerate the generated database types after schema changes.

## Files and implementation
- `src/routes/index.tsx`: app shell, dashboard, bottom navigation, sign-in state, and page views.
- `src/lib/ledger.functions.ts`: validated authenticated reads/writes for clients, transactions, and allocations.
- `src/lib/ledger-parser.ts`: pure SMS parsing, Bengali/English field normalization, and duplicate/error helpers.
- `src/routes/api/receipt-ocr.ts`: authenticated, server-side Lovable AI image extraction returning validated draft fields.
- `src/styles.css`: bKash-inspired semantic tokens and mobile-first presentation.
- `src/test/ledger-parser.test.ts`: concrete tests for the supplied SMS formats and duplicate-relevant TrxID parsing.
- `AGENTS.md`: record the durable architecture decision for the Cloud-backed, user-scoped ledger.

## Verification
- Run the parser tests and verify the mobile and desktop preview, including SMS entry, image review, allocation controls, client statements, and history filters.
- Check the current build/runtime logs and each content route's unique title, description, Open Graph, and Twitter metadata.
