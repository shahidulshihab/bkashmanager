import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { FileText, LoaderCircle, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { readStatementFiles } from "@/lib/client-pdf";
import { importStatement } from "@/lib/ledger.functions";
import { mapStatementRow, recentEntries, type StatementEntry } from "@/lib/statement";

const money = (v: number) =>
  new Intl.NumberFormat("en-BD", {
    style: "currency",
    currency: "BDT",
    maximumFractionDigits: 2,
  }).format(v);
const when = (v: string) =>
  new Intl.DateTimeFormat("en-BD", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Dhaka",
  }).format(new Date(v));

export function StatementImport({
  knownTrxIds,
  onImported,
}: {
  knownTrxIds: Set<string>;
  onImported: () => void;
}) {
  const save = useServerFn(importStatement);
  const [files, setFiles] = useState<File[]>([]);
  const [entries, setEntries] = useState<StatementEntry[]>([]);
  const [lastWeekOnly, setLastWeekOnly] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState("");

  const read = async () => {
    setBusy(true);
    setStatusText("Reading statement…");
    setError("");
    try {
      const rows = await readStatementFiles(files, (msg) => setStatusText(msg));
      const all: StatementEntry[] = [];
      for (const row of rows) {
        const entry = mapStatementRow(row);
        if (entry) all.push(entry);
      }
      const unique = [...new Map(all.map((e) => [e.trxId, e])).values()].sort((a, b) =>
        a.transactionTime.localeCompare(b.transactionTime),
      );
      if (!unique.length) throw new Error("No transactions were found in this statement.");
      setEntries(unique);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
      setStatusText("");
    }
  };

  const shown = lastWeekOnly ? recentEntries(entries) : entries;
  const fresh = shown.filter((e) => !knownTrxIds.has(e.trxId));
  const latest = entries.at(-1);

  const doImport = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await save({ data: { entries: fresh } });
      toast.success(
        `Added ${r.added} transactions${r.skipped ? `, ${r.skipped} already saved` : ""}${r.failed ? `, ${r.failed} failed` : ""}.`,
      );
      setEntries([]);
      setFiles([]);
      onImported();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-6 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div>
        <p className="font-semibold">Import bKash statement</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Upload statement screenshots or the PDF. Parsed directly on your device — no AI credits
          needed.
        </p>
      </div>
      <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-input bg-background p-4 text-center">
        <FileText className="size-6 text-primary" />
        <span className="font-medium">
          {files.length ? `${files.length} file(s) selected` : "Choose screenshots or PDF"}
        </span>
        <span className="text-xs text-muted-foreground">
          JPG, PNG, WebP or PDF · up to 10 MB each
        </span>
        <input
          type="file"
          multiple
          accept="image/*,application/pdf"
          className="sr-only"
          aria-label="Upload bKash statement"
          onChange={(ev) => {
            setFiles(Array.from(ev.target.files ?? []));
            setEntries([]);
            setError("");
            ev.target.value = "";
          }}
        />
      </label>
      <Button
        type="button"
        onClick={() => void read()}
        disabled={!files.length || busy}
        className="h-[52px] w-full"
      >
        {busy && !entries.length ? (
          <>
            <LoaderCircle className="size-4 animate-spin" />
            {statusText || "Reading statement…"}
          </>
        ) : (
          <>
            <Sparkles className="size-4" />
            Read statement
          </>
        )}
      </Button>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {entries.length > 0 && (
        <>
          {latest?.bkashBalance != null && (
            <div className="rounded-lg bg-primary p-4 text-primary-foreground">
              <p className="text-xs opacity-80">Current balance from statement</p>
              <p className="text-2xl font-bold">{money(latest.bkashBalance)}</p>
              <p className="text-xs opacity-80">as of {when(latest.transactionTime)}</p>
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">Last 7 days only</span>
            <Switch
              checked={lastWeekOnly}
              onCheckedChange={setLastWeekOnly}
              aria-label="Last 7 days only"
            />
          </div>
          <ul className="max-h-80 divide-y divide-border overflow-auto rounded-lg border border-border">
            {[...shown].reverse().map((e) => {
              const dup = knownTrxIds.has(e.trxId);
              return (
                <li
                  key={e.trxId}
                  className={`flex items-center justify-between gap-3 p-3 text-sm ${dup ? "opacity-50" : ""}`}
                >
                  <div className="min-w-0">
                    <p className="font-medium capitalize">
                      {e.type.replace("_", " ")}
                      {dup && " · already saved"}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {when(e.transactionTime)} · {e.rawPhoneNumber ?? ""} · {e.trxId}
                    </p>
                  </div>
                  <div className="text-right">
                    <p
                      className={
                        e.type === "received" ? "font-semibold text-primary" : "font-semibold"
                      }
                    >
                      {e.type === "received" ? "+" : "−"}
                      {money(e.amount)}
                    </p>
                    {e.bkashBalance != null && (
                      <p className="text-xs text-muted-foreground">Bal {money(e.bkashBalance)}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <Button
            type="button"
            onClick={() => void doImport()}
            disabled={!fresh.length || busy}
            className="h-[52px] w-full"
          >
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : null}
            Save {fresh.length} new transactions
          </Button>
        </>
      )}
    </div>
  );
}
