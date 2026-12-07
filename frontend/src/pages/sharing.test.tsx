import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Deck, PublicDeck } from "../api";
import { AppRoutes } from "../App";
import { ToastRegion } from "../components/ui/ToastRegion";
import {
  ALICE,
  SHARING_OFF,
  failure,
  fakeApi,
  reply,
  resetStores,
  signedIn,
  signedOutVisitor,
} from "../test/fakeApi";

const deck = (over: Partial<Deck> = {}): Deck => ({
  id: 1,
  title: "Spanish",
  description: "",
  folder: null,
  tags: [],
  card_count: 2,
  ...SHARING_OFF,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...over,
});

const PUBLIC = "GET /decks/shared/abc123/";
const publicDeck = (over: Partial<PublicDeck> = {}): PublicDeck => ({
  title: "Spanish basics",
  description: "Everyday words",
  tags: ["beginner"],
  author: "Ana",
  card_count: 2,
  cards: [
    { front: "hello", back: "hola", hint: "greeting" },
    { front: "water", back: "agua", hint: "" },
  ],
  updated_at: "2026-12-01T00:00:00Z",
  viewer: { signed_in: false, is_owner: false, clone_id: null },
  ...over,
});
const asViewer = (viewer: Partial<PublicDeck["viewer"]>) =>
  publicDeck({ viewer: { signed_in: true, is_owner: false, clone_id: null, ...viewer } });

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <ToastRegion />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

/** What the deck page loads. */
const deckPage = (d: Deck, extra: Parameters<typeof fakeApi>[0] = {}) =>
  fakeApi({
    "GET /decks/1/": () => reply(200, d),
    "GET /folders/": () => reply(200, []),
    "GET /decks/1/cards/": () => reply(200, []),
    ...extra,
  });

beforeEach(resetStores);
afterEach(() => {
  vi.unstubAllGlobals();
  document.head.querySelectorAll("meta[property^='og:']").forEach((m) => m.remove());
});

describe("sharing a deck", () => {
  beforeEach(() => signedIn());

  it("asks first, then shows the public link", async () => {
    const api = deckPage(deck(), {
      "POST /decks/1/share/": () =>
        reply(200, deck({ is_public: true, share_slug: "abc123" })),
    });
    const user = renderAt("/decks/1");

    await user.click(await screen.findByRole("button", { name: "Share deck…" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Your email is never shown/)).toBeInTheDocument();
    expect(api.count("POST /decks/1/share/")).toBe(0);

    await user.click(within(dialog).getByRole("button", { name: "Make public" }));

    const link = await screen.findByRole("textbox", { name: "Public link" });
    expect(link).toHaveValue(`${window.location.origin}/s/abc123`);
    expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument();
  });

  it("can't share an empty deck", async () => {
    deckPage(deck({ card_count: 0 }));
    renderAt("/decks/1");

    expect(await screen.findByRole("button", { name: "Share deck…" })).toBeDisabled();
  });

  it("revokes the link after a warning", async () => {
    const api = deckPage(deck({ is_public: true, share_slug: "abc123" }), {
      "DELETE /decks/1/share/": () => reply(200, deck()),
    });
    const user = renderAt("/decks/1");

    await user.click(await screen.findByRole("button", { name: "Stop sharing" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(/stop working for good/);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Stop sharing" }));

    expect(await screen.findByText(/This deck is private/)).toBeInTheDocument();
    expect(api.count("DELETE /decks/1/share/")).toBe(1);
    expect(screen.queryByRole("textbox", { name: "Public link" })).not.toBeInTheDocument();
  });

  it("explains an admin's block instead of offering to share", async () => {
    deckPage(deck({ sharing_locked: true, sharing_note: "This is spam." }));
    renderAt("/decks/1");

    expect(await screen.findByRole("alert")).toHaveTextContent("Reason: This is spam.");
    expect(screen.queryByRole("button", { name: "Share deck…" })).not.toBeInTheDocument();
  });

  it("says where a copy came from", async () => {
    deckPage(deck({ attribution: "Spanish basics by Ana" }));
    renderAt("/decks/1");

    expect(await screen.findByText(/Copied from Spanish basics by Ana/)).toBeInTheDocument();
  });
});

describe("the public page", () => {
  it("works for a visitor who is logged out and offers log in or sign up", async () => {
    signedOutVisitor();
    const api = fakeApi({ [PUBLIC]: () => reply(200, publicDeck()) });
    renderAt("/s/abc123");

    expect(await screen.findByRole("heading", { level: 1, name: "Spanish basics" })).toBeVisible();
    expect(screen.getByText(/Shared by Ana · 2 cards/)).toBeInTheDocument();
    const cards = within(screen.getByRole("list", { name: "Cards in this deck" }));
    expect(cards.getByText("hola")).toBeInTheDocument();
    expect(cards.getByText("Hint: greeting")).toBeInTheDocument();
    const main = within(screen.getByRole("main"));
    expect(main.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");
    expect(main.getByRole("link", { name: "sign up" })).toHaveAttribute("href", "/register");
    expect(screen.queryByRole("button", { name: /Copy to my decks|Report/ })).not.toBeInTheDocument();
    expect(api.calls.map((c) => c.route)).toEqual([PUBLIC]);
  });

  it("sets the Open Graph title and takes it down again", async () => {
    signedOutVisitor();
    fakeApi({ [PUBLIC]: () => reply(200, publicDeck()) });
    renderAt("/s/abc123");
    await screen.findByRole("heading", { level: 1, name: "Spanish basics" });

    const og = (p: string) =>
      document.head.querySelector(`meta[property="${p}"]`)?.getAttribute("content");
    expect(og("og:title")).toBe("Spanish basics");
    expect(og("og:description")).toBe("Everyday words");
    expect(document.title).toContain("Spanish basics");
  });

  it("shows text from a deck as text, never as markup", async () => {
    signedOutVisitor();
    fakeApi({
      [PUBLIC]: () =>
        reply(
          200,
          publicDeck({
            title: "<script>alert(1)</script>",
            cards: [{ front: "<img src=x onerror=alert(2)>", back: "b", hint: "" }],
          }),
        ),
    });
    renderAt("/s/abc123");

    expect(await screen.findByText("<img src=x onerror=alert(2)>")).toBeInTheDocument();
    expect(document.querySelector("main script, main img")).toBeNull();
  });

  it("says plainly when a link doesn't work", async () => {
    signedOutVisitor();
    fakeApi({ [PUBLIC]: () => failure(404, "not_found") });
    renderAt("/s/abc123");

    expect(await screen.findByRole("heading", { name: "This link doesn't work" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("offers a retry when the server fails", async () => {
    signedOutVisitor();
    fakeApi({ [PUBLIC]: [() => failure(500, "server_error"), () => reply(200, publicDeck())] });
    const user = renderAt("/s/abc123");

    await user.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { level: 1, name: "Spanish basics" })).toBeVisible();
  });

  it("shows a skeleton while loading", async () => {
    signedOutVisitor();
    fakeApi({ [PUBLIC]: () => new Promise<Response>(() => undefined) });
    renderAt("/s/abc123");

    expect(await screen.findByText(/Loading the shared deck/)).toBeInTheDocument();
  });
});

describe("copying and reporting", () => {
  beforeEach(() => signedIn("a1", ALICE));

  it("copies the deck into my library and opens it", async () => {
    const api = fakeApi({
      [PUBLIC]: () => reply(200, asViewer({})),
      "POST /decks/shared/abc123/clone/": () =>
        reply(201, { deck: deck({ id: 9, attribution: "Spanish basics by Ana" }), already_cloned: false }),
      "GET /decks/9/": () => reply(200, deck({ id: 9, attribution: "Spanish basics by Ana" })),
      "GET /folders/": () => reply(200, []),
      "GET /decks/9/cards/": () => reply(200, []),
    });
    const user = renderAt("/s/abc123");

    await user.click(await screen.findByRole("button", { name: "Copy to my decks" }));

    expect(await screen.findByText(/Copied from Spanish basics by Ana/)).toBeInTheDocument();
    expect(screen.getByText("Copied to your decks.")).toBeInTheDocument();
    expect(api.count("POST /decks/shared/abc123/clone/")).toBe(1);
  });

  it("points to the copy I already have", async () => {
    fakeApi({ [PUBLIC]: () => reply(200, asViewer({ clone_id: 7 })) });
    renderAt("/s/abc123");

    expect(await screen.findByRole("link", { name: /You have a copy/ })).toHaveAttribute(
      "href",
      "/decks/7",
    );
    expect(screen.queryByRole("button", { name: "Copy to my decks" })).not.toBeInTheDocument();
  });

  it("shows the owner their own deck, with no copy or report buttons", async () => {
    fakeApi({ [PUBLIC]: () => reply(200, asViewer({ is_owner: true })) });
    renderAt("/s/abc123");

    expect(await screen.findByText(/This is your deck/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy|Report/ })).not.toBeInTheDocument();
  });

  it("tells me when copying fails", async () => {
    fakeApi({
      [PUBLIC]: () => reply(200, asViewer({})),
      "POST /decks/shared/abc123/clone/": () => failure(404, "not_found"),
    });
    const user = renderAt("/s/abc123");

    await user.click(await screen.findByRole("button", { name: "Copy to my decks" }));

    expect(await screen.findByText(/couldn't find/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy to my decks" })).toBeEnabled();
  });

  it("reports a deck with a reason", async () => {
    const api = fakeApi({
      [PUBLIC]: () => reply(200, asViewer({})),
      "POST /decks/shared/abc123/report/": () => reply(201, { reported: true }),
    });
    const user = renderAt("/s/abc123");

    await user.click(await screen.findByRole("button", { name: "Report this deck" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Send report" }));
    expect(within(dialog).getByText("Choose a reason.")).toBeInTheDocument();
    expect(api.count("POST /decks/shared/abc123/report/")).toBe(0);

    await user.selectOptions(within(dialog).getByLabelText("Reason"), "Spam or advertising");
    await user.type(within(dialog).getByLabelText(/Details/), "  buy now  ");
    await user.click(within(dialog).getByRole("button", { name: "Send report" }));

    expect(await screen.findByText("Thanks. An admin will take a look.")).toBeInTheDocument();
    expect(api.calls.find((c) => c.route.startsWith("POST"))!.body).toEqual({
      reason: "spam",
      details: "buy now",
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the server's message if I already reported it", async () => {
    fakeApi({
      [PUBLIC]: () => reply(200, asViewer({})),
      "POST /decks/shared/abc123/report/": () =>
        failure(400, "invalid", { non_field_errors: ["You've already reported this deck."] }),
    });
    const user = renderAt("/s/abc123");
    await user.click(await screen.findByRole("button", { name: "Report this deck" }));
    const dialog = screen.getByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("Reason"), "Something else");

    await user.click(within(dialog).getByRole("button", { name: "Send report" }));

    expect(await within(dialog).findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("notices", () => {
  it("shows a message about my deck and lets me dismiss it", async () => {
    signedIn();
    const api = fakeApi({
      "GET /notices/": () =>
        reply(200, [
          {
            id: 4,
            kind: "deck_unpublished",
            message: "An admin unpublished your deck “Spanish”. Reason: spam",
            deck: 1,
            created_at: "2026-12-07T00:00:00Z",
          },
        ]),
      "POST /notices/4/dismiss/": () => reply(204),
      "GET /study/stats/": () => failure(500, "x"),
    });
    const user = renderAt("/");

    const notice = await screen.findByText(/An admin unpublished your deck/);
    expect(within(notice.closest("div")!).getByRole("link", { name: "Open the deck" })).toHaveAttribute(
      "href",
      "/decks/1",
    );
    await user.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(screen.queryByText(/An admin unpublished your deck/)).not.toBeInTheDocument();
    expect(api.count("POST /notices/4/dismiss/")).toBe(1);
  });

  it("doesn't ask visitors for notices", async () => {
    signedOutVisitor();
    const api = fakeApi({});
    renderAt("/");

    await screen.findByRole("heading", { level: 1 });
    expect(api.calls).toHaveLength(0);
  });
});
