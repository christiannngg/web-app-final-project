import { SHARING_OFF } from "../test/fakeApi";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CardHit, Deck, Page } from "../api";
import { AppRoutes } from "../App";
import { failure, deferred, fakeApi, reply, resetStores, signedIn } from "../test/fakeApi";

const deck = (id: number, title: string, over: Partial<Deck> = {}): Deck => ({
  id,
  title,
  description: "",
  folder: null,
  tags: [],
  card_count: 3,
  ...SHARING_OFF,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...over,
});

const hit = (id: number, front: string, over: Partial<CardHit> = {}): CardHit => ({
  id,
  deck: 1,
  deck_title: "Spanish",
  front,
  back: "back",
  hint: "",
  status: "new",
  due_at: null,
  ...over,
});

const page = <T,>(results: T[], over: Partial<Page<T>> = {}): Page<T> => ({
  count: results.length,
  page: 1,
  pages: 1,
  page_size: 20,
  results,
  ...over,
});

const none = <T,>() => page<T>([]);

const LIBRARY = [
  deck(1, "Spanish", { tags: ["beginner", "vocabulary"] }),
  deck(2, "Capitals", { tags: ["beginner", "geography"] }),
];

/** The pages a search screen always loads, plus whatever the test adds. */
const serve = (routes: Parameters<typeof fakeApi>[0]) =>
  fakeApi({
    "GET /decks/": () => reply(200, LIBRARY),
    "GET /folders/": () => reply(200, []),
    "GET /study/summary/": () => reply(200, { due: 0, new: 0, decks: [] }),
    ...routes,
  });

function renderAt(path = "/decks") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const searchBox = () => screen.getByRole("searchbox", { name: "Search decks and cards" });

beforeEach(() => {
  resetStores();
  signedIn();
});
afterEach(() => vi.unstubAllGlobals());

describe("searching", () => {
  it("waits for a pause in typing, then searches decks and cards", async () => {
    const api = serve({
      "GET /search/decks/?q=hola": () => reply(200, page([deck(1, "Spanish")])),
      "GET /search/cards/?q=hola": () => reply(200, page([hit(5, "hello"), hit(6, "goodbye")])),
    });
    const user = renderAt();
    await screen.findByRole("heading", { name: "Spanish" });

    await user.type(searchBox(), "hola");

    // Typing alone has not asked the server anything yet, and says it is working on it.
    expect(api.calls.filter((c) => c.route.startsWith("GET /search"))).toHaveLength(0);
    expect(screen.getByRole("status", { name: "" })).toBeTruthy();

    expect(await screen.findByRole("heading", { name: "Cards (2)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Decks (1)" })).toBeInTheDocument();
    expect(screen.getByText("1 deck and 2 cards found")).toBeInTheDocument();
    // One request for each list, however many keys were pressed.
    expect(api.count("GET /search/decks/?q=hola")).toBe(1);
    expect(api.count("GET /search/cards/?q=hola")).toBe(1);

    const cards = screen.getByRole("list", { name: "Matching cards" });
    expect(within(cards).getByText("hello")).toBeInTheDocument();
    expect(within(cards).getAllByRole("link", { name: "Spanish" })[0]).toHaveAttribute(
      "href",
      "/decks/1",
    );
  });

  it("filters by tag at once, and by study status", async () => {
    const api = serve({
      "GET /search/decks/?tag=beginner": () => reply(200, page(LIBRARY)),
      "GET /search/cards/?tag=beginner": () => reply(200, page([hit(5, "hello")])),
      "GET /search/decks/?tag=beginner&due=due": () => reply(200, page([LIBRARY[0]])),
      "GET /search/cards/?tag=beginner&due=due": () =>
        reply(200, page([hit(5, "hello", { status: "due" })])),
    });
    const user = renderAt();
    await screen.findByRole("heading", { name: "Spanish" });

    // The tag list is the tags on the person's decks, without repeats.
    const tag = screen.getByRole("combobox", { name: "Tag" });
    expect(within(tag).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Any tag",
      "beginner",
      "geography",
      "vocabulary",
    ]);

    await user.selectOptions(tag, "beginner");
    expect(await screen.findByRole("heading", { name: "Decks (2)" })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: "Study status" }), "due");
    expect(await screen.findByRole("heading", { name: "Decks (1)" })).toBeInTheDocument();
    const cards = screen.getByRole("list", { name: "Matching cards" });
    expect(within(cards).getByText("Due today")).toBeInTheDocument();
    expect(api.count("GET /search/cards/?tag=beginner&due=due")).toBe(1);
  });

  it("starts from the address: a shared or reloaded search is already filled in", async () => {
    serve({
      "GET /search/decks/?q=hola&tag=vocabulary&folder=none&due=new": () => reply(200, page([LIBRARY[0]])),
      "GET /search/cards/?q=hola&tag=vocabulary&folder=none&due=new": () => reply(200, none()),
    });
    renderAt("/decks?q=hola&tag=vocabulary&folder=none&due=new");

    expect(await screen.findByRole("heading", { name: "Decks (1)" })).toBeInTheDocument();
    expect(searchBox()).toHaveValue("hola");
    expect(screen.getByRole("combobox", { name: "Tag" })).toHaveValue("vocabulary");
    expect(screen.getByRole("combobox", { name: "Study status" })).toHaveValue("new");
  });

  it("ignores a study status it doesn't know", async () => {
    serve({});
    renderAt("/decks?due=whenever");

    expect(await screen.findByRole("list", { name: "Decks" })).toBeInTheDocument(); // not a search
    expect(screen.getByRole("combobox", { name: "Study status" })).toHaveValue("");
  });

  it("only offers search when there are decks to search", async () => {
    serve({ "GET /decks/": () => reply(200, []) });
    renderAt();

    await screen.findByText(/You don't have any decks yet/);
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("shows card text as text, never as markup", async () => {
    serve({
      "GET /search/decks/?q=script": () => reply(200, none()),
      "GET /search/cards/?q=script": () =>
        reply(200, page([hit(5, "<script>alert(1)</script>", { back: "<img src=x onerror=alert(2)>" })])),
    });
    const user = renderAt();
    await screen.findByRole("heading", { name: "Spanish" });
    await user.type(searchBox(), "script");

    expect(await screen.findByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
    expect(document.querySelector("img")).toBeNull();
  });

  it("sends special characters and injection strings as plain text", async () => {
    const api = serve({
      "GET /search/decks/?q=%27+OR+1%3D1+--": () => reply(200, none()),
      "GET /search/cards/?q=%27+OR+1%3D1+--": () => reply(200, none()),
    });
    const user = renderAt();
    await screen.findByRole("heading", { name: "Spanish" });

    await user.type(searchBox(), "' OR 1=1 --");

    await screen.findByText("No results");
    expect(api.count("GET /search/cards/?q=%27+OR+1%3D1+--")).toBe(1); // encoded, not spliced in
  });
});

describe("pages of results", () => {
  it("moves through the cards one page at a time, without touching the decks", async () => {
    const api = serve({
      "GET /search/decks/?q=card": () => reply(200, page([LIBRARY[0]])),
      "GET /search/cards/?q=card": () =>
        reply(200, page([hit(1, "card 1")], { count: 45, pages: 3, page: 1 })),
      "GET /search/cards/?q=card&page=2": () =>
        reply(200, page([hit(21, "card 21")], { count: 45, pages: 3, page: 2 })),
    });
    const user = renderAt("/decks?q=card");

    const pager = await screen.findByRole("navigation", { name: "Card results" });
    expect(within(pager).getByText("Page 1 of 3")).toBeInTheDocument();
    expect(within(pager).getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.queryByRole("navigation", { name: "Deck results" })).not.toBeInTheDocument();

    await user.click(within(pager).getByRole("button", { name: "Next" }));

    expect(await screen.findByText("card 21")).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Card results" })).getByText("Page 2 of 3")).toBeInTheDocument();
    expect(api.count("GET /search/decks/?q=card")).toBe(1); // the decks were not asked again
  });
});

describe("nothing found", () => {
  it("says so, and Clear filters brings back the whole list", async () => {
    serve({
      "GET /search/decks/?q=zzz&tag=beginner": () => reply(200, none()),
      "GET /search/cards/?q=zzz&tag=beginner": () => reply(200, none()),
    });
    const user = renderAt("/decks?q=zzz&tag=beginner");

    expect(await screen.findByText(/No decks or cards match/)).toHaveTextContent("“zzz”");
    await user.click(screen.getByRole("button", { name: "Clear filters" }));

    expect(await screen.findByRole("list", { name: "Decks" })).toBeInTheDocument();
    expect(searchBox()).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Tag" })).toHaveValue("");
  });

  it("explains a search that is only filters", async () => {
    serve({
      "GET /search/decks/?due=later": () => reply(200, none()),
      "GET /search/cards/?due=later": () => reply(200, none()),
    });
    renderAt("/decks?due=later");

    expect(await screen.findByText(/No decks or cards match those filters/)).toBeInTheDocument();
  });
});

describe("when search goes wrong", () => {
  it("shows the problem and tries again", async () => {
    const api = serve({
      "GET /search/decks/?q=hola": [() => failure(500, "error"), () => reply(200, page([LIBRARY[0]]))],
      "GET /search/cards/?q=hola": () => reply(200, none()),
    });
    const user = renderAt("/decks?q=hola");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong on our side");
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("heading", { name: "Decks (1)" })).toBeInTheDocument();
    expect(api.count("GET /search/decks/?q=hola")).toBe(2);
  });

  it("shows only the newest search when answers arrive out of order", async () => {
    const slow = deferred();
    serve({
      "GET /search/decks/?tag=geography": slow.handler,
      "GET /search/cards/?tag=geography": () => reply(200, none()),
      "GET /search/decks/?tag=vocabulary": () => reply(200, page([LIBRARY[0]])),
      "GET /search/cards/?tag=vocabulary": () => reply(200, none()),
    });
    const user = renderAt();
    await screen.findByRole("heading", { name: "Spanish" });
    const tag = screen.getByRole("combobox", { name: "Tag" });

    await user.selectOptions(tag, "geography"); // the slow one
    await user.selectOptions(tag, "vocabulary"); // asked later, answered first
    expect(await screen.findByRole("heading", { name: "Decks (1)" })).toBeInTheDocument();

    slow.release(reply(200, page([LIBRARY[1]]))); // the old answer finally arrives
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.getByRole("heading", { name: "Decks (1)" })).toBeInTheDocument();
    const decks = screen.getByRole("list", { name: "Matching decks" });
    expect(within(decks).getByRole("link", { name: "Spanish" })).toBeInTheDocument();
    expect(within(decks).queryByRole("link", { name: "Capitals" })).not.toBeInTheDocument();
  });
});

describe("deck results", () => {
  it("link to the deck and to its study session", async () => {
    serve({
      "GET /search/decks/?q=span": () => reply(200, page([LIBRARY[0]])),
      "GET /search/cards/?q=span": () => reply(200, none()),
      "GET /study/summary/": () =>
        reply(200, { due: 2, new: 1, decks: [{ deck: 1, due: 2, new: 1 }] }),
    });
    renderAt("/decks?q=span");

    const decks = await screen.findByRole("list", { name: "Matching decks" });
    expect(within(decks).getByRole("link", { name: "Spanish" })).toHaveAttribute("href", "/decks/1");
    expect(within(decks).getByRole("link", { name: "Study Spanish" })).toHaveAttribute(
      "href",
      "/decks/1/study",
    );
    await waitFor(() => expect(within(decks).getByText(/2 due · 1 new/)).toBeInTheDocument());
  });
});
