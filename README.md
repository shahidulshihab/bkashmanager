# Mangebkash

Build a 100% mobile-first bKash Custodial Money Manager and Ledger web app ("bKash Ledger") with Lovable Cloud backend (Supabase PostgreSQL + Lovable AI for multimodal vision OCR).
### Problem & Core Concept:
The user operates a bKash account holding money belonging to various third parties (clients/owners), not themselves.
- Money arrives from or is sent to various numbers, but those phone numbers are usually NOT the actual money owners (e.g., paid by a random customer or agent).
- Every transaction needs to be parsed, stored with its raw bKash details, and mapped to an "Actual Owner / Client".
- The app must track running balances: total bKash balance, how much belongs to each person, and how much belongs to the user (personal funds or commission).
### 1. Mobile-First UI / UX Guidelines:
- Designed strictly for one-handed mobile phone usage: 100% responsive, bottom navigation bar (Home, Add / Scan, Clients, History), touch-friendly cards, high contrast, clean typography.
- Theme: Clean financial UI with bKash-inspired rose/magenta accents (#E2136E), slate gray neutrals, green for inflows, and red/coral for outflows.
- Large touch targets (minimum 48px), pull-down / sheet modals for quick editing, and instant visual feedback.
### 2. Transaction Capture & Parsing:
Provide a quick two-tab capture screen:
A. Text / SMS Parsing:
- Textarea with a prominent "Paste SMS" button.
- Regex and smart parser supporting standard bKash SMS formats:
  * Inflows: "You have received Tk [amount] from [number]. Fee Tk [fee]. Balance Tk [balance]. TrxID [trxId] at [datetime]"
  * Outflows: "You have sent Tk [amount] to [number] / Cash Out Tk [amount] to [number]. Fee Tk [fee]. Balance Tk [balance]. TrxID [trxId] at [datetime]"
- Instantly auto-populates: Amount, Type (Received / Sent / Cash Out), From/To Phone Number, TrxID, Fee, New bKash Balance, Date & Time.
B. Screenshot / Photo Upload (OCR via Lovable AI):
- Camera capture or photo upload from mobile gallery.
- Processes bKash app confirmation screens (supports both Bengali & English):
  * "সেন্ড মানি" / Send Money
  * "ক্যাশ ইন" / Cash In
  * "ক্যাশ আউট" / Cash Out
  * Extracts: TrxID (ট্রানজেকশন আইডি), Amount (সর্বমোট), Recipient/Sender (প্রেরক / প্রাপক), Time/Date (সময়), Reference (রেফারেন্স).
- Returns extracted fields for instant confirmation before saving.
C. Duplicate Prevention & Validation:
- TrxID must be strictly unique in the database. If a user pastes or uploads a TrxID that already exists, immediately warn: "TrxID already recorded on [Date] for [Owner Name]".
### 3. Owner Assignment & Ledger Allocation:
Right after parsing (before or right after saving), show an "Assign Money Owner" prompt:
- Select from existing Clients / Owners (e.g., "Rahim", "Shihab Personal", "Client X") or "+ Quick Add New Owner".
- Field for "Actual Owner Phone" (distinct from the bKash sender/receiver number).
- Note / Purpose field (e.g., "Advance for goods", "Refund request").
- Option to split transaction between multiple owners if needed, or mark as "My Money / Personal".
### 4. Database Schema (Lovable Cloud / PostgreSQL):
- `clients`:
  * id, name, phone, notes, created_at
- `transactions`:
  * id, client_id (FK to clients, nullable if unassigned)
  * type: enum ('received', 'send_money', 'cash_out', 'payment')
  * amount: numeric(12,2)
  * fee: numeric(8,2) default 0
  * bkash_balance: numeric(12,2) nullable
  * trx_id: text unique not null
  * raw_phone_number: text (the number in the SMS/screenshot)
  * transaction_time: timestamp with time zone
  * reference: text nullable
  * raw_input_text: text nullable
  * receipt_image_url: text nullable
  * is_personal: boolean default false
  * status: enum ('settled', 'pending_return', 'disputed')
  * created_at, updated_at
### 5. Core Screens & Views:
1. Dashboard:
   - Top Summary Cards: Total Money in bKash, Total Belonging to Others (Holdings), My Personal Balance / Share.
   - Quick Filter: "Unassigned Transactions" badge requiring immediate owner mapping.
   - Recent Activity stream with one-tap client attribution.
2. Clients / Ledger:
   - List of all owners with current net balance owed / holding.
   - Click into any client to see their complete statement: chronological list of money received on their behalf, money returned/sent to them, and net payable/receivable.
   - Export client statement as summary text (ready to copy and send via WhatsApp/SMS).
3. Transaction History:
   - Search by TrxID, Phone Number, or Client Name.
   - Filter by Date, Type (Received / Sent), or Status.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://bkashmanager.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/a059f912-9272-4fa3-9f4c-550f6e35e35a).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
