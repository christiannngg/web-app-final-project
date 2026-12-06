import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StudyCard, StudyQueue } from "../api";
import { AppRoutes } from "../App";
import { ToastRegion } from "../components/ui/ToastRegion";
import {
  failure,
  fakeApi,
  reply,
  resetStores,
  signedIn,
  toastMessages,
} from "../test/fakeApi";

// The stylesheet as text, to check things the test DOM can't show (motion, line breaks).
const studyCss = readFileSync(
  resolve(process.cwd(), "src/components/study/Study.module.css"), // tests run from frontend/
  "utf8",
);

const DUE = "GET /study/due/";
const REVIEW = "POST /study/review/";

const card = (id: number, over: Partial<StudyCard> = {}): StudyCard => ({
  id,
  deck: 1,
  deck_title: "Spanish",
  front: `front ${id}`,
  back: `back ${id}`,
  hint: "",
  is_new: true,
  due_at: null,
  ...over,
});

const queue = (cards: StudyCard[], over: Partial<StudyQueue> = {}): StudyQueue => ({
  cards,
  counts: {
    due: 0,
    new: cards.length,
    total_cards: cards.length,
    new_introduced_today: 0,
    new_per_day: 20,
  },
  next_due_at: null,
  timezone: "UTC",
  ...over,
});

const result = (quality = 4) => ({
  card: 1,
  quality,
  ease: 2.5,
  interval_days: 1,
  repetitions: 1,
  due_at: "2026-12-08T00:00:00Z",
  replayed: false,
});

const allDone = queue([], { next_due_at: "2099-01-01T00:00:00Z" });

function renderAt(path = "/study") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <ToastRegion />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const progress = () => screen.getByRole("progressbar");
const rateButton = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label}`) });

beforeEach(() => {
  resetStores();
  signedIn();
});
afterEach(() => vi.unstubAllGlobals());

describe("studying", () => {
  it("shows the front, turns with Space, and rates with the number keys", async () => {
    const api = fakeApi({
      [DUE]: [() => reply(200, queue([card(1), card(2)])), () => reply(200, allDone)],
      [REVIEW]: () => reply(201, result()),
    });
    const user = renderAt();

    expect(await screen.findByText("front 1")).toBeInTheDocument();
    expect(screen.getByText("Card 1 of 2")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Good/ })).not.toBeInTheDocument();

    await user.keyboard("3"); // too early: the answer hasn't been seen
    expect(api.count(REVIEW)).toBe(0);

    await user.keyboard(" ");
    expect(screen.getByRole("status")).toHaveTextContent("Answer: back 1");
    expect(rateButton("Good")).toBeInTheDocument();

    await user.keyboard("3");
    expect(await screen.findByText("front 2")).toBeInTheDocument();
    expect(api.calls.filter((c) => c.route === REVIEW)[0].body).toMatchObject({
      card: 1,
      quality: 4,
      client_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    expect(screen.getByText("Card 2 of 2")).toBeInTheDocument();
    expect(progress()).toHaveAttribute("aria-valuenow", "1");
  });

  it("sends the right quality for each button", async () => {
    const api = fakeApi({
      [DUE]: [() => reply(200, queue([1, 2, 3, 4].map((n) => card(n)))), () => reply(200, allDone)],
      [REVIEW]: () => reply(201, result()),
    });
    const user = renderAt();
    await screen.findByText("front 1");

    // Card 1 gets Again, so it comes back at the end and is answered once more (Good).
    for (const key of ["1", "2", "3", "4", "3"]) {
      await user.keyboard(" ");
      await user.keyboard(key);
    }
    await screen.findByRole("heading", { name: "Session complete" });

    const sent = api.calls.filter((c) => c.route === REVIEW).map((c) => c.body);
    expect(sent.map((b) => (b as { quality: number }).quality)).toEqual([1, 3, 4, 5, 4]);
    expect(sent.map((b) => (b as { card: number }).card)).toEqual([1, 2, 3, 4, 1]);
  });

  it("works with the mouse: Show answer, then a rating button", async () => {
    fakeApi({
      [DUE]: [() => reply(200, queue([card(1), card(2)])), () => reply(200, allDone)],
      [REVIEW]: () => reply(201, result()),
    });
    const user = renderAt();

    await user.click(await screen.findByRole("button", { name: "Show answer" }));
    await user.click(rateButton("Easy"));

    expect(await screen.findByText("front 2")).toBeInTheDocument();
  });

  it("brings a failed card back before the session ends, and finishes it only when passed", async () => {
    const api = fakeApi({
      [DUE]: [() => reply(200, queue([card(1), card(2)])), () => reply(200, allDone)],
      [REVIEW]: () => reply(201, result()),
    });
    const user = renderAt();
    await screen.findByText("front 1");

    await user.keyboard(" 1"); // card 1: Again
    expect(await screen.findByText("front 2")).toBeInTheDocument();
    expect(progress()).toHaveAttribute("aria-valuenow", "0"); // nothing finished yet

    await user.keyboard(" 3"); // card 2: Good
    expect(await screen.findByText("front 1")).toBeInTheDocument(); // card 1 is back
    expect(screen.getByText("Card 2 of 2")).toBeInTheDocument();

    await user.keyboard(" 2"); // card 1: Hard (a pass)
    expect(await screen.findByRole("heading", { name: "Session complete" })).toBeInTheDocument();
    expect(api.count(REVIEW)).toBe(3);
    expect(screen.getByText("67%")).toBeInTheDocument(); // 2 of 3 answers were passes
  });

  it("shows hints only when asked", async () => {
    fakeApi({ [DUE]: () => reply(200, queue([card(1, { hint: "starts with b" })])) });
    const user = renderAt();
    await screen.findByText("front 1");
    expect(screen.queryByText(/starts with b/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show hint" }));

    expect(screen.getByText("Hint: starts with b")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show answer" })).toBeInTheDocument(); // not flipped
  });

  it("shows card text as text, never as markup", async () => {
    fakeApi({
      [DUE]: () =>
        reply(200, queue([card(1, { front: "<script>alert(1)</script>", back: "<img src=x onerror=alert(2)>" })])),
    });
    const { container } = { container: document.body };
    renderAt();

    expect(await screen.findByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  it("keeps the line breaks in a card", async () => {
    fakeApi({ [DUE]: () => reply(200, queue([card(1, { back: "perdón\ndisculpe" })])) });
    renderAt();
    await screen.findByText("front 1");
    expect(screen.getAllByText((_, el) => el?.textContent === "perdón\ndisculpe").length).toBeGreaterThan(0);
    expect(studyCss).toContain("white-space: pre-wrap");
  });

  it("studies one deck when the address names it", async () => {
    const api = fakeApi({ "GET /study/due/?deck=7": () => reply(200, queue([card(1)])) });
    renderAt("/decks/7/study");

    expect(await screen.findByRole("heading", { name: "Spanish" })).toBeInTheDocument();
    expect(api.count("GET /study/due/?deck=7")).toBe(1);
  });
});

describe("turning the card", () => {
  it("only turns when asked to (no motion for people who prefer less)", () => {
    expect(studyCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[^}]*\.card[^}]*transition: none/s);
  });
});

describe("when the answers can't be saved", () => {
  it("keeps the rating, says so, and sends the same answer again on retry", async () => {
    let tries = 0;
    const api = fakeApi({
      [DUE]: [() => reply(200, queue([card(1), card(2)])), () => reply(200, allDone)],
      [REVIEW]: () => {
        tries += 1;
        if (tries === 1) throw new TypeError("Failed to fetch"); // no connection
        return reply(201, result());
      },
    });
    const user = renderAt();
    await screen.findByText("front 1");

    await user.keyboard(" 3");

    // The session carries on, but the unsaved answer is flagged.
    expect(await screen.findByText("front 2")).toBeInTheDocument();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("1 answer isn't saved yet");

    await user.click(within(alert).getByRole("button", { name: "Try saving again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());

    const sent = api.calls.filter((c) => c.route === REVIEW).map((c) => c.body as { client_id: string });
    expect(sent).toHaveLength(2);
    expect(sent[1].client_id).toBe(sent[0].client_id); // the server can tell it is the same answer
  });

  it("keeps answers in order when several are waiting", async () => {
    let online = false;
    const api = fakeApi({
      [DUE]: [() => reply(200, queue([card(1), card(2), card(3)])), () => reply(200, allDone)],
      [REVIEW]: () => {
        if (!online) throw new TypeError("Failed to fetch");
        return reply(201, result());
      },
    });
    const user = renderAt();
    await screen.findByText("front 1");
    await user.keyboard(" 3");
    await screen.findByText("front 2");
    await user.keyboard(" 4");
    await screen.findByText("front 3");
    expect(await screen.findByRole("alert")).toHaveTextContent("2 answers aren't saved yet");

    online = true;
    await user.click(screen.getByRole("button", { name: "Try saving again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());

    const cards = api.calls.filter((c) => c.route === REVIEW).map((c) => (c.body as { card: number }).card);
    expect(cards.slice(-2)).toEqual([1, 2]); // sent from the start, in the order given
  });

  it("waits for the last answers before saying the session is done", async () => {
    let online = false;
    fakeApi({
      [DUE]: [() => reply(200, queue([card(1)])), () => reply(200, allDone)],
      [REVIEW]: () => {
        if (!online) throw new TypeError("Failed to fetch");
        return reply(201, result());
      },
    });
    const user = renderAt();
    await screen.findByText("front 1");
    await user.keyboard(" 3");

    expect(await screen.findByRole("heading", { name: "Session complete" })).toBeInTheDocument();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Your last answers aren't saved yet");
    expect(screen.queryByText(/Come back/)).not.toBeInTheDocument();

    online = true;
    await user.click(within(alert).getByRole("button", { name: "Try saving again" }));
    expect(await screen.findByText(/Come back/)).toBeInTheDocument();
  });

  it("drops an answer the server will never accept, and says so", async () => {
    fakeApi({
      [DUE]: [() => reply(200, queue([card(1), card(2)])), () => reply(200, allDone)],
      [REVIEW]: [
        () => failure(404, "not_found"), // the card was deleted meanwhile
        () => reply(201, result()),
      ],
    });
    const user = renderAt();
    await screen.findByText("front 1");

    await user.keyboard(" 3");
    await screen.findByText("front 2");
    await user.keyboard(" 3");

    expect(await screen.findByRole("heading", { name: "Session complete" })).toBeInTheDocument();
    await waitFor(() =>
      expect(toastMessages().some((m) => m.startsWith("One of your answers couldn't be saved"))).toBe(true),
    );
    expect(screen.queryByRole("button", { name: "Try saving again" })).not.toBeInTheDocument();
  });

  it("asks before the tab is closed while answers are unsaved", async () => {
    fakeApi({
      [DUE]: () => reply(200, queue([card(1), card(2)])),
      [REVIEW]: () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const user = renderAt();
    await screen.findByText("front 1");
    await user.keyboard(" 3");
    await screen.findByRole("alert");

    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe("nothing to study", () => {
  it("says when to come back", async () => {
    fakeApi({ [DUE]: () => reply(200, queue([], { counts: { due: 0, new: 0, total_cards: 5, new_introduced_today: 0, new_per_day: 20 }, next_due_at: "2099-03-05T09:30:00Z" })) });
    renderAt();

    expect(await screen.findByRole("heading", { name: "Nothing due" })).toBeInTheDocument();
    expect(screen.getByText(/Come back .* at /)).toBeInTheDocument();
  });

  it("explains the daily cap on new cards", async () => {
    fakeApi({
      [DUE]: () =>
        reply(200, queue([], { counts: { due: 0, new: 0, total_cards: 30, new_introduced_today: 20, new_per_day: 20 }, next_due_at: "2099-03-05T09:30:00Z" })),
    });
    renderAt();
    expect(await screen.findByText(/You've started today's 20 new cards/)).toBeInTheDocument();
  });

  it("points to the deck when it has no cards", async () => {
    fakeApi({ "GET /study/due/?deck=3": () => reply(200, queue([], { counts: { due: 0, new: 0, total_cards: 0, new_introduced_today: 0, new_per_day: 20 } })) });
    renderAt("/decks/3/study");

    expect(await screen.findByRole("heading", { name: "No cards to study yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add cards to this deck" })).toHaveAttribute("href", "/decks/3");
  });

  it("shows the not-found page for a deck that isn't yours", async () => {
    fakeApi({ "GET /study/due/?deck=9": () => failure(404, "not_found") });
    renderAt("/decks/9/study");
    expect(await screen.findByRole("heading", { name: /not found/i })).toBeInTheDocument();
  });

  it("offers a retry when the queue can't be loaded", async () => {
    const api = fakeApi({ [DUE]: [() => failure(500, "error"), () => reply(200, queue([card(1)]))] });
    const user = renderAt();

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("front 1")).toBeInTheDocument();
    expect(api.count(DUE)).toBe(2);
  });
});

describe("when the session is over", () => {
  it("offers to study more when cards are still waiting", async () => {
    fakeApi({
      [DUE]: [
        () => reply(200, queue([card(1)])),
        () => reply(200, queue([card(9)], { counts: { due: 4, new: 2, total_cards: 9, new_introduced_today: 1, new_per_day: 20 } })),
      ],
      [REVIEW]: () => reply(201, result()),
    });
    const user = renderAt();
    await screen.findByText("front 1");
    await user.keyboard(" 3");

    expect(await screen.findByText(/4 cards are still due and 2 new to start/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Study more" })).toBeInTheDocument();
  });
});
