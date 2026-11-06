import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function InstallApp() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)");
    const isInstalled = () => standalone.matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const onPrompt = (event: Event) => {
      if (isInstalled()) return;
      event.preventDefault();
      setError("");
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => { setInstallPrompt(null); setError(""); };
    const onDisplayChange = () => { if (isInstalled()) onInstalled(); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    standalone.addEventListener("change", onDisplayChange);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      standalone.removeEventListener("change", onDisplayChange);
    };
  }, []);

  const install = async () => {
    if (!installPrompt || busy) return;
    setBusy(true);
    setError("");
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch {
      setError("Installation couldn’t open. Try your browser’s Add to Home Screen menu.");
    } finally {
      // Browser prompt events are single-use, including after dismissal.
      setInstallPrompt(null);
      setBusy(false);
    }
  };

  if (!installPrompt && !error) return null;

  return (
    <div className="flex min-w-0 flex-col items-end gap-1">
      {installPrompt && <Button type="button" variant="ghost" size="sm" className="min-h-11 shrink-0 px-2 text-muted-foreground" disabled={busy} onClick={() => void install()}>
        <Download aria-hidden="true" />Install App
      </Button>}
      {error && <p role="alert" className="max-w-48 text-xs text-destructive">{error}</p>}
    </div>
  );
}