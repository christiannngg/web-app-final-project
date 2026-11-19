import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { toast, useToastStore } from "./toastStore";

beforeEach(() => {
  vi.useFakeTimers();
  useToastStore.getState().clear();
});
afterEach(() => vi.useRealTimers());

describe("toast store", () => {
  it("adds a toast and auto-dismisses it", () => {
    toast.success("Saved", 1000);
    expect(useToastStore.getState().toasts).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it("can be dismissed manually", () => {
    const id = toast.error("Nope");
    useToastStore.getState().dismiss(id);
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it("keeps at most 4 toasts, dropping the oldest", () => {
    for (let i = 1; i <= 6; i++) toast.info(`m${i}`);
    const msgs = useToastStore.getState().toasts.map((t) => t.message);
    expect(msgs).toEqual(["m3", "m4", "m5", "m6"]);
  });
});
