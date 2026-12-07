import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AiStatus } from "../api";
import { AppRoutes } from "../App";
import { ToastRegion } from "../components/ui/ToastRegion";
import { SHARING_OFF, failure, fakeApi, reply, resetStores, signedIn } from "../test/fakeApi";

const STATUS = "GET /ai/status/";
const GENERATE = "POST /ai/cards/";
const DECKS = "GET /decks/";
const NOTES = "Mitochondria make most of the cell's energy. The nucleus holds the DNA.";

const status = (over: Partial<AiStatus> = {}): AiStatus => ({
  available: true,
  daily_quota: 20,
  remaining_today: 18,
  max_input_chars: 8000,
  min_input_chars: 20,
  max_cards: 20,
  ...over,
});
const suggestions = () =>
  reply(200, {
    cards: [
      { front: "What makes energy?", back: "Mitochondria", hint: "" },
      { front: "Where is DNA?", back: "The nucleus", hint: "think core" },
      { front: "What builds proteins?", back: "Ribosomes", hint: "" },
    ],
    remaining_today: 17,
    daily_quota: 20,
  });
const biology = {
  id: 2,
  title: "Biology",
  description: "",
  folder: null,
  tags: [],
  card_count: 0,
  ...SHARING_OFF,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};

function setup(routes: Parameters<typeof fakeApi>[0] = {}) {
  return fakeApi({
    [STATUS]: () => reply(200, status()),
    [DECKS]: () => reply(200, [biology]),
    ...routes,
  });
}

function renderAt(path = "/generate") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <ToastRegion />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

async function paste(user: ReturnType<typeof userEvent.setup>, text = NOTES) {
  const box = await screen.findByLabelText("Your notes");
  await user.click(box);
  await user.paste(text);
}

beforeEach(() => {
  resetStores();
  signedIn();
});
afterEach(() => vi.unstubAllGlobals());

describe("generating cards from notes", () => {
  it("shows the limits and how many generations are left", async () => {
    setup();
    renderAt();

    expect(await screen.findByText("18 of 20 generations left today.")).toBeInTheDocument();
    expect(screen.getByText("0 / 8,000 characters")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate cards" })).toBeDisabled();
  });

  it("counts characters and blocks notes that are too long", async () => {
    setup();
    const user = renderAt();

    await paste(user, "x".repeat(8001));

    expect(screen.getByText("8,001 / 8,000 characters")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate cards" })).toBeDisabled();
    expect(screen.getByText(/Paste a section at a time/)).toBeInTheDocument();
  });

  it("turns notes into suggestions that I edit, accept or reject, then saves only the accepted", async () => {
    const api = setup({
      [GENERATE]: suggestions,
      "POST /decks/": () => reply(201, { ...biology, id: 5, title: "Cells" }),
      "POST /decks/5/cards/bulk/": () => reply(201, []),
      "GET /decks/5/": () => reply(200, { ...biology, id: 5, title: "Cells" }),
      "GET /folders/": () => reply(200, []),
      "GET /decks/5/cards/": () => reply(200, []),
    });
    const user = renderAt();
    await paste(user);

    await user.click(screen.getByRole("button", { name: "Generate cards" }));

    const list = await screen.findByRole("list", { name: "Suggested cards" });
    expect(api.calls.find((c) => c.route === GENERATE)!.body).toEqual({ notes: NOTES, count: 10 });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("0 accepted, 0 rejected, 3 not decided")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save accepted cards" })).toBeDisabled();

    await user.clear(screen.getByLabelText("Back 1"));
    await user.type(screen.getByLabelText("Back 1"), "The mitochondria");
    await user.click(screen.getByRole("button", { name: "Accept suggestion 1" }));
    await user.click(screen.getByRole("button", { name: "Reject suggestion 2" }));
    await user.click(screen.getByRole("button", { name: "Accept suggestion 3" }));
    expect(screen.getByText("2 accepted, 1 rejected, 0 not decided")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Save accepted cards to"), "A new deck…");
    await user.type(screen.getByLabelText("New deck title"), "Cells");
    await user.click(screen.getByRole("button", { name: "Save 2 cards" }));

    await waitFor(() => expect(api.count("POST /decks/5/cards/bulk/")).toBe(1));
    expect(api.calls.find((c) => c.route === "POST /decks/")!.body).toMatchObject({ title: "Cells" });
    expect(api.calls.find((c) => c.route === "POST /decks/5/cards/bulk/")!.body).toEqual({
      cards: [
        { front: "What makes energy?", back: "The mitochondria", hint: "" },
        { front: "What builds proteins?", back: "Ribosomes", hint: "" },
      ],
    });
    expect(await screen.findByText("Added 2 cards to “Cells”.")).toBeInTheDocument();
  });

  it("adds to a deck I already have, chosen from the deck's own page", async () => {
    const api = setup({
      [GENERATE]: suggestions,
      "POST /decks/2/cards/bulk/": () => reply(201, []),
      "GET /decks/2/": () => reply(200, biology),
      "GET /folders/": () => reply(200, []),
      "GET /decks/2/cards/": () => reply(200, []),
    });
    const user = renderAt("/generate?deck=2");
    await paste(user);
    await user.click(screen.getByRole("button", { name: "Generate cards" }));

    await user.click(await screen.findByRole("button", { name: "Accept all" }));
    expect(screen.getByLabelText("Save accepted cards to")).toHaveValue("Biology");
    await user.click(screen.getByRole("button", { name: "Save 3 cards" }));

    await waitFor(() => expect(api.count("POST /decks/2/cards/bulk/")).toBe(1));
    expect(api.count("POST /decks/")).toBe(0);
  });

  it("shows a skeleton and lets me cancel without losing my notes", async () => {
    setup({
      [GENERATE]: (init) =>
        new Promise<Response>((_, reject) =>
          init.signal!.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          ),
        ),
    });
    const user = renderAt();
    await paste(user);
    await user.click(screen.getByRole("button", { name: "Generate cards" }));

    expect(await screen.findByRole("progressbar", { name: "Generating cards" })).toBeVisible();
    expect(screen.getByText(/Waiting for suggestions/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(await screen.findByText(/Cancelled. Your notes are still here/)).toBeInTheDocument();
    expect(screen.getByLabelText("Your notes")).toHaveValue(NOTES);
  });

  it.each([
    [429, "ai_quota", /used today's AI generations/],
    [504, "ai_timeout", /took too long/],
    [502, "ai_bad_output", /couldn't be used/],
    [503, "ai_unavailable", /isn't available right now/],
  ])("explains a %s (%s) and keeps my notes for another try", async (code, name, message) => {
    setup({ [GENERATE]: () => failure(code, name) });
    const user = renderAt();
    await paste(user);

    await user.click(screen.getByRole("button", { name: "Generate cards" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText("Your notes")).toHaveValue(NOTES);
    expect(screen.getByRole("button", { name: "Generate cards" })).toBeEnabled();
  });

  it("points to adding cards by hand if the AI isn't set up", async () => {
    const api = setup();
    api.calls.length = 0;
    vi.unstubAllGlobals();
    fakeApi({
      [STATUS]: () => reply(200, status({ available: false })),
      [DECKS]: () => reply(200, []),
    });
    renderAt();

    expect(await screen.findByRole("alert")).toHaveTextContent(/add cards by hand/);
    expect(screen.queryByLabelText("Your notes")).not.toBeInTheDocument();
  });

  it("stops me when I've used all of today's generations", async () => {
    setup({ [STATUS]: () => reply(200, status({ remaining_today: 0 })) });
    const user = renderAt();
    await paste(user);

    expect(screen.getByText(/You've used all 20 generations for today/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate cards" })).toBeDisabled();
  });

  it("won't save an accepted card I emptied, and says which", async () => {
    const api = setup({ [GENERATE]: suggestions });
    const user = renderAt();
    await paste(user);
    await user.click(screen.getByRole("button", { name: "Generate cards" }));
    await user.click(await screen.findByRole("button", { name: "Accept suggestion 1" }));
    await user.clear(screen.getByLabelText("Front 1"));

    await user.selectOptions(screen.getByLabelText("Save accepted cards to"), "Biology");
    await user.click(screen.getByRole("button", { name: "Save 1 card" }));

    expect(await screen.findByText("Write the front of the card.")).toBeInTheDocument();
    expect(api.count("POST /decks/2/cards/bulk/")).toBe(0);
  });

  it("keeps the new deck if saving the cards fails, and doesn't make a second one on retry", async () => {
    const api = setup({
      [GENERATE]: suggestions,
      "POST /decks/": () => reply(201, { ...biology, id: 5, title: "Cells" }),
      "POST /decks/5/cards/bulk/": [
        () => failure(500, "server_error"),
        () => reply(201, []),
      ],
      "GET /decks/5/": () => reply(200, { ...biology, id: 5, title: "Cells" }),
      "GET /folders/": () => reply(200, []),
      "GET /decks/5/cards/": () => reply(200, []),
    });
    const user = renderAt();
    await paste(user);
    await user.click(screen.getByRole("button", { name: "Generate cards" }));
    await user.click(await screen.findByRole("button", { name: "Accept suggestion 1" }));
    await user.selectOptions(screen.getByLabelText("Save accepted cards to"), "A new deck…");
    await user.type(screen.getByLabelText("New deck title"), "Cells");

    await user.click(screen.getByRole("button", { name: "Save 1 card" }));
    expect(await screen.findByText(/Nothing was saved/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save 1 card" }));

    await waitFor(() => expect(api.count("POST /decks/5/cards/bulk/")).toBe(2));
    expect(api.count("POST /decks/")).toBe(1);
  });

  it("shows suggested text as text, never as markup", async () => {
    setup({
      [GENERATE]: () =>
        reply(200, {
          cards: [{ front: "<script>alert(1)</script>", back: "<img src=x onerror=alert(2)>", hint: "" }],
          remaining_today: 1,
          daily_quota: 20,
        }),
    });
    const user = renderAt();
    await paste(user);

    await user.click(screen.getByRole("button", { name: "Generate cards" }));

    expect(await screen.findByLabelText("Front 1")).toHaveValue("<script>alert(1)</script>");
    expect(document.querySelector("main script, main img")).toBeNull();
  });

  it("lets me go back to my notes from the review", async () => {
    setup({ [GENERATE]: suggestions });
    const user = renderAt();
    await paste(user);
    await user.click(screen.getByRole("button", { name: "Generate cards" }));

    await user.click(await screen.findByRole("button", { name: "Back to my notes" }));

    expect(screen.getByLabelText("Your notes")).toHaveValue(NOTES);
  });
});
