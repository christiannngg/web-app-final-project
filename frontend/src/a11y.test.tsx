/**
 * Sprint 6 audit: every page, and the dialogs and states inside it, must pass axe with no
 * violations. (jsdom can't measure colour contrast, so that is checked from the design tokens in
 * lib/contrast.test.ts.)
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";

import { AppRoutes } from "./App";
import { ToastRegion } from "./components/ui/ToastRegion";
import { ADMIN, ALICE, SHARING_OFF, failure, reply, resetStores, signedIn } from "./test/fakeApi";
import { signedOutVisitor } from "./test/fakeApi";

const deck = (id: number, over = {}) => ({
  id,
  title: `Deck ${id}`,
  description: "Everyday words",
  folder: null,
  tags: ["spanish"],
  card_count: 2,
  ...SHARING_OFF,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...over,
});
const card = (id: number) => ({
  id,
  front: `Front ${id}`,
  back: `Back ${id}`,
  hint: "a hint",
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
});
const studyCard = (id: number) => ({
  id,
  deck: 1,
  deck_title: "Deck 1",
  front: `Front ${id}`,
  back: `Back ${id}`,
  hint: "",
  is_new: id === 2,
  due_at: id === 2 ? null : "2026-12-06T00:00:00Z",
});
const day = (n: number) => ({
  date: `2026-12-${String(n).padStart(2, "0")}`,
  reviews: n % 4,
  correct: n % 3 === 0 ? 0 : n % 4,
});
const stats = (empty: boolean) => ({
  timezone: "UTC",
  today: "2026-12-07",
  days: Array.from({ length: 7 }, (_, i) => (empty ? { ...day(i + 1), reviews: 0, correct: 0 } : day(i + 1))),
  window: {
    days: 7,
    reviews: empty ? 0 : 12,
    correct: empty ? 0 : 9,
    accuracy: empty ? null : 0.75,
    days_studied: empty ? 0 : 5,
  },
  all_time: { reviews: empty ? 0 : 40, correct: empty ? 0 : 30, accuracy: empty ? null : 0.75, days_studied: empty ? 0 : 9 },
  streak: { current: empty ? 0 : 3, longest: empty ? 0 : 5, studied_today: !empty },
  maturity: { new: 4, learning: 3, mature: empty ? 0 : 2, total: empty ? 7 : 9 },
  goal: { daily_goal: 20, reviewed_today: empty ? 0 : 8, met: false },
  has_reviews: !empty,
});
const queue = (cards: number[]) => ({
  cards: cards.map(studyCard),
  counts: { due: cards.length, new: 1, total_cards: 4, new_introduced_today: 0, new_per_day: 10 },
  next_due_at: cards.length ? null : "2026-12-08T09:00:00Z",
  timezone: "UTC",
});
const report = (id: number, status = "open") => ({
  id,
  reason: "spam",
  reason_label: "Spam or advertising",
  details: "Selling things",
  status,
  created_at: "2026-12-06T10:00:00Z",
  reporter: "bob@example.com",
  resolved_at: null,
  resolved_by: null,
  resolution_note: "",
  deck: { id: 1, title: "Deck 1", owner: "alice@example.com", is_public: true, sharing_locked: false, card_count: 2 },
});
const publicDeck = (signed_in: boolean) => ({
  title: "Spanish basics",
  description: "Everyday words",
  tags: ["spanish"],
  author: "Ana",
  card_count: 2,
  cards: [
    { front: "hello", back: "hola", hint: "" },
    { front: "water", back: "agua", hint: "a la" },
  ],
  updated_at: "2026-12-06T10:00:00Z",
  viewer: { signed_in, is_owner: false, clone_id: null },
});

type Page = { empty?: boolean; visitor?: boolean };
const unexpected: string[] = [];

function stubApi({ empty = false, visitor = false }: Page = {}) {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = url.replace(/^\/api/, "");
    const route = `${init.method} ${path}`;
    const is = (re: RegExp) => re.test(route);
    if (is(/^GET \/notices\//)) return reply(200, []);
    if (is(/^GET \/me\/$/)) return reply(200, ALICE);
    if (is(/^GET \/ai\/status\//))
      return reply(200, { available: true, daily_quota: 20, remaining_today: 18, max_input_chars: 8000, min_input_chars: 20, max_cards: 20 });
    if (is(/^POST \/ai\/cards\//))
      return reply(200, { cards: [{ front: "Q1", back: "A1", hint: "" }, { front: "Q2", back: "A2", hint: "h" }], remaining_today: 17, daily_quota: 20 });
    if (is(/^GET \/decks\/$/)) return reply(200, empty ? [] : [deck(1), deck(2, { is_public: true, share_slug: "abcDEF123456" }), deck(3, { attribution: "Spanish by Ana" })]);
    if (is(/^GET \/folders\/$/)) return reply(200, empty ? [] : [{ id: 1, name: "School", deck_count: 0, created_at: "2026-12-01T00:00:00Z" }]);
    if (is(/^GET \/decks\/1\/$/)) return reply(200, deck(1));
    if (is(/^GET \/decks\/2\/$/)) return reply(200, deck(2, { is_public: true, share_slug: "abcDEF123456" }));
    if (is(/^GET \/decks\/\d+\/cards\//)) return reply(200, empty ? [] : [card(1), card(2)]);
    if (is(/^GET \/study\/summary\//)) return reply(200, { due: empty ? 0 : 2, new: empty ? 0 : 1, decks: [] });
    if (is(/^GET \/study\/due\//)) return reply(200, queue(empty ? [] : [1, 2]));
    if (is(/^GET \/study\/stats\//)) return reply(200, stats(empty));
    if (is(/^GET \/moderation\/summary\//)) return reply(200, { users: 4, admins: 1 });
    if (is(/^GET \/moderation\/reports\/\?/)) return reply(200, empty ? { total: 0, reports: [] } : { total: 1, reports: [report(1)] });
    if (is(/^GET \/moderation\/reports\/1\//))
      return reply(200, { ...report(1), cards: publicDeck(false).cards, other_open_reports: 0 });
    if (is(/^GET \/decks\/shared\/abcDEF123456\//)) return reply(200, publicDeck(!visitor));
    if (is(/^GET \/search\//)) return reply(200, { count: 0, page: 1, page_size: 20, results: [] });
    if (is(/^POST \/auth\/refresh\//)) return reply(204);
    unexpected.push(route);
    return failure(404, "not_found");
  });
}

const failures = (results: Awaited<ReturnType<typeof axe>>) =>
  results.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help}\n${v.nodes.map((n) => `  ${n.html}`).join("\n")}`,
  );

async function audit(container: HTMLElement) {
  const results = await axe(container, { rules: { "color-contrast": { enabled: false } } });
  expect(failures(results)).toEqual([]);
}

function open(path: string, page: Page = {}, as: "alice" | "admin" | "visitor" = "alice") {
  stubApi(page);
  if (as === "alice") signedIn("t", ALICE);
  else if (as === "admin") signedIn("t", ADMIN);
  else signedOutVisitor();
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <ToastRegion />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  resetStores();
  unexpected.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
  expect(unexpected, "the audit's fake API is missing these routes").toEqual([]);
});

const settled = async (heading: RegExp | string) =>
  waitFor(() => expect(screen.getAllByRole("heading", { name: heading }).length).toBeGreaterThan(0));

describe("pages pass axe", () => {
  it("home, signed in and signed out", async () => {
    const view = open("/");
    await waitFor(() => expect(screen.getAllByRole("heading").length).toBeGreaterThan(0));
    await screen.findByRole("main");
    await audit(view.container);
    view.unmount();

    const visitor = open("/", {}, "visitor");
    await screen.findByRole("main");
    await audit(visitor.container);
  });

  it.each([["/login"], ["/register"], ["/unsubscribe"], ["/unsubscribe?token=abc"], ["/nowhere"]])(
    "%s for a visitor",
    async (path) => {
      const view = open(path, {}, "visitor");
      await screen.findByRole("main");
      await audit(view.container);
    },
  );

  it.each([
    ["/decks", /decks/i],
    ["/decks/1", /deck 1/i],
    ["/progress", /progress/i],
    ["/import", /import/i],
    ["/generate", /generate/i],
    ["/account", /account|settings/i],
  ])("%s with data and when empty", async (path, heading) => {
    for (const empty of [false, true]) {
      const view = open(path, { empty });
      await settled(heading);
      await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
      await audit(view.container);
      view.unmount();
    }
  });

  it("the study session, before and after flipping, and with nothing due", async () => {
    const view = open("/study");
    const flip = await screen.findByRole("button", { name: /show answer|flip|reveal/i });
    await audit(view.container);
    await userEvent.click(flip);
    await screen.findByRole("button", { name: /good/i });
    await audit(view.container);
    view.unmount();

    const none = open("/study", { empty: true });
    await screen.findByRole("main");
    await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
    await audit(none.container);
  });

  it("the moderation queue and a report, and the page a non-admin sees", async () => {
    const view = open("/moderation", {}, "admin");
    await settled(/moderation/i);
    await screen.findByText(/Spam or advertising/);
    await audit(view.container);
    view.unmount();

    const forbidden = open("/moderation");
    await screen.findByRole("main");
    await audit(forbidden.container);
  });

  it("a public deck for a visitor and for a signed-in learner", async () => {
    const visitor = open("/s/abcDEF123456", { visitor: true }, "visitor");
    await screen.findByText("Spanish basics");
    await audit(visitor.container);
    visitor.unmount();

    const learner = open("/s/abcDEF123456");
    await screen.findByText("Spanish basics");
    await audit(learner.container);
  });

  it("a deck that does not exist", async () => {
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) =>
      `${init.method} ${url}`.includes("/notices/") ? reply(200, []) : failure(404, "not_found"),
    );
    signedIn("t", ALICE);
    const view = render(
      <MemoryRouter initialEntries={["/decks/99"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    await screen.findByRole("main");
    await waitFor(() => expect(document.querySelector("[aria-busy='true']")).toBeNull());
    await audit(view.container);
  });
});

describe("dialogs pass axe and manage focus", () => {
  async function openDialog(path: string, button: RegExp, page: Page = {}) {
    const view = open(path, page);
    const trigger = await screen.findByRole("button", { name: button });
    trigger.focus();
    await userEvent.click(trigger);
    const dialog = await screen.findByRole("dialog");
    return { view, trigger, dialog };
  }

  it.each([
    ["/decks", /new deck|create deck|add deck/i],
    ["/decks/1", /add card/i],
    ["/decks/1", /edit deck|^edit$/i],
    ["/decks/1", /delete deck|^delete$/i],
    ["/decks/1", /share/i],
  ])("%s: %s", async (path, button) => {
    const { view, trigger, dialog } = await openDialog(path, button);

    // focus moves into the dialog, and it has a name
    expect(dialog).toHaveAccessibleName();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await audit(view.container);

    // Escape makes the browser send "cancel": the dialog closes and focus goes back to the button
    // that opened it. (jsdom has no Escape handling of its own, so send the event it would send.)
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("is opened as a real modal dialog (the browser then traps Tab and makes the page inert)", async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    const { dialog } = await openDialog("/decks/1", /add card/i);

    expect(showModal).toHaveBeenCalled();
    expect(dialog.tagName).toBe("DIALOG");
    expect(dialog).toHaveAttribute("aria-labelledby");
    expect(within(dialog).getAllByRole("button").length).toBeGreaterThan(0);
    showModal.mockRestore();
  });
});
