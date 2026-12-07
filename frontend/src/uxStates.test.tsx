/**
 * Sprint 6 audit: the loading, error and empty state inventory, kept as a test.
 * Every page that loads data must show that it is waiting, say plainly what went wrong (with a
 * way to try again) and, when there is nothing to show, say so instead of leaving a blank page.
 */
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppRoutes } from "./App";
import { ADMIN, ALICE, failure, reply, resetStores, signedIn } from "./test/fakeApi";

const PAGES = [
  { path: "/decks", name: "deck list", user: ALICE },
  { path: "/decks/1", name: "deck page", user: ALICE },
  { path: "/progress", name: "progress", user: ALICE },
  { path: "/generate", name: "generate", user: ALICE },
  { path: "/study", name: "study", user: ALICE },
  { path: "/moderation", name: "moderation queue", user: ADMIN },
  { path: "/s/abcDEF123456", name: "public deck", user: ALICE },
];

type Mode = "pending" | "error" | "empty";

function stub(mode: Mode) {
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    const path = url.replace(/^\/api/, "");
    if (path.startsWith("/notices/")) return Promise.resolve(reply(200, []));
    if (mode === "pending") return new Promise<Response>(() => undefined); // never answers
    if (mode === "error") return Promise.resolve(failure(500, "server_error"));
    // empty: the shapes the API sends when there is nothing yet
    if (path.startsWith("/ai/status/"))
      return Promise.resolve(
        reply(200, { available: true, daily_quota: 20, remaining_today: 20, max_input_chars: 8000, min_input_chars: 20, max_cards: 20 }),
      );
    if (/^\/decks\/\d+\/$/.test(path) && init.method === "GET")
      return Promise.resolve(failure(404, "not_found"));
    if (path.startsWith("/decks/shared/")) return Promise.resolve(failure(404, "not_found"));
    if (path.startsWith("/study/due/"))
      return Promise.resolve(
        reply(200, {
          cards: [],
          counts: { due: 0, new: 0, total_cards: 0, new_introduced_today: 0, new_per_day: 10 },
          next_due_at: null,
          timezone: "UTC",
        }),
      );
    if (path.startsWith("/study/stats/"))
      return Promise.resolve(
        reply(200, {
          timezone: "UTC",
          today: "2026-12-07",
          days: [],
          window: { days: 30, reviews: 0, correct: 0, accuracy: null, days_studied: 0 },
          all_time: { reviews: 0, correct: 0, accuracy: null, days_studied: 0 },
          streak: { current: 0, longest: 0, studied_today: false },
          maturity: { new: 0, learning: 0, mature: 0, total: 0 },
          goal: { daily_goal: 20, reviewed_today: 0, met: false },
          has_reviews: false,
        }),
      );
    if (path.startsWith("/moderation/reports/")) return Promise.resolve(reply(200, { total: 0, reports: [] }));
    if (path.startsWith("/moderation/summary/")) return Promise.resolve(reply(200, { users: 1, admins: 1 }));
    return Promise.resolve(reply(200, []));
  });
}

function visit(path: string, user: typeof ALICE) {
  signedIn("t", user);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

beforeEach(() => resetStores());
afterEach(() => vi.unstubAllGlobals());

describe.each(PAGES)("$name ($path)", ({ path, user }) => {
  it("shows that it is loading while it waits", async () => {
    stub("pending");
    visit(path, user);
    await waitFor(() => {
      const waiting =
        document.querySelector("[aria-busy='true']") ??
        screen.queryByRole("progressbar") ??
        screen.queryByRole("status", { name: /loading/i }) ??
        screen.queryByText(/loading/i);
      expect(waiting).not.toBeNull();
    });
  });

  it("says what went wrong, in plain words, and offers another try", async () => {
    stub("error");
    visit(path, user);
    const alerts = await screen.findAllByRole("alert");
    for (const alert of alerts) {
      expect(alert.textContent ?? "").not.toMatch(/\b(500|undefined|null|exception|stack|TypeError)\b/i);
      expect((alert.textContent ?? "").length).toBeGreaterThan(15);
    }
    expect(screen.getAllByRole("button", { name: /try again|retry/i }).length).toBeGreaterThan(0);
  });

  it("never leaves a blank page when there is nothing to show", async () => {
    stub("empty");
    const view = visit(path, user);
    await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
    await screen.findByRole("main");
    expect((view.container.querySelector("main")?.textContent ?? "").trim().length).toBeGreaterThan(20);
  });
});
