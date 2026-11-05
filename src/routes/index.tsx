import { createFileRoute } from "@tanstack/react-router";

import { LedgerApp } from "@/components/ledger-app";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "bKash Ledger — Custodial Money Manager" },
      {
        name: "description",
        content:
          "Track bKash transactions, assign money to its real owner, and keep every client balance in one private ledger.",
      },
      { property: "og:title", content: "bKash Ledger — Custodial Money Manager" },
      {
        property: "og:description",
        content: "A private, mobile-first ledger for tracking other people’s money held in bKash.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LedgerApp,
});
