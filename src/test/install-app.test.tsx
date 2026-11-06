import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InstallApp } from "@/components/install-app";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function emitPrompt(outcome: "accepted" | "dismissed" = "accepted") {
  const event = new Event("beforeinstallprompt", { cancelable: true });
  const prompt = vi.fn().mockResolvedValue(undefined);
  Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome, platform: "web" }) });
  act(() => { window.dispatchEvent(event); });
  return { event, prompt };
}

describe("Home-screen installation", () => {
  it("does not offer installation until the browser allows it", () => {
    render(<InstallApp />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each(["accepted", "dismissed"] as const)("consumes the single-use prompt when %s", async (outcome) => {
    render(<InstallApp />);
    const { event, prompt } = emitPrompt(outcome);
    expect(event.defaultPrevented).toBe(true);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  });

  it("removes the offer after the app is installed", () => {
    render(<InstallApp />);
    emitPrompt();
    act(() => { window.dispatchEvent(new Event("appinstalled")); });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("does not prompt from standalone mode", () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
    render(<InstallApp />);
    const { event } = emitPrompt();
    expect(event.defaultPrevented).toBe(false);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("handles browser prompt failure without crashing", async () => {
    render(<InstallApp />);
    const { prompt } = emitPrompt();
    prompt.mockRejectedValue(new Error("unavailable"));
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.queryByRole("button")).toBeNull();
  });
});