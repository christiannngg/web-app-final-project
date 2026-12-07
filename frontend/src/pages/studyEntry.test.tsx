import { SHARING_OFF } from "../test/fakeApi";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Deck } from "../api";
import { AppRoutes } from "../App";
import { failure, fakeApi, reply, resetStores, signedIn } from "../test/fakeApi";

const deck = (over: Partial<Deck> = {}): Deck => ({
  id: 1,
  title: "Biology",
  description: "",
  folder: null,
  tags: [],
  card_count: 4,
  ...SHARING_OFF,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...over,
});

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  resetStores();
  signedIn();
});
afterEach(() => vi.unstubAllGlobals());

describe("getting to a study session", () => {
  it("shows what is due on each deck and a link to study it", async () => {
    fakeApi({
      "GET /decks/": () =>
        reply(200, [deck(), deck({ id: 2, title: "Chemistry" }), deck({ id: 3, title: "Empty", card_count: 0 })]),
      "GET /folders/": () => reply(200, []),
      "GET /study/summary/": () =>
        reply(200, {
          due: 3,
          new: 2,
          decks: [
            { deck: 1, due: 3, new: 1 },
            { deck: 2, due: 0, new: 0 },
          ],
        }),
    });
    renderAt("/decks");

    const biology = (await screen.findByRole("heading", { name: "Biology" })).closest("li")!;
    expect(within(biology).getByText("4 cards · 3 due · 1 new")).toBeInTheDocument();
    expect(within(biology).getByRole("link", { name: "Study Biology" })).toHaveAttribute(
      "href",
      "/decks/1/study",
    );
    const chemistry = screen.getByRole("heading", { name: "Chemistry" }).closest("li")!;
    expect(within(chemistry).getByText("4 cards · Caught up")).toBeInTheDocument();
    const empty = screen.getByRole("heading", { name: "Empty" }).closest("li")!;
    expect(within(empty).queryByRole("link", { name: /Study/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Study all due (5)" })).toHaveAttribute("href", "/study");
  });

  it("hides the study-all button when there is nothing to study", async () => {
    fakeApi({
      "GET /decks/": () => reply(200, [deck()]),
      "GET /folders/": () => reply(200, []),
      "GET /study/summary/": () =>
        reply(200, { due: 0, new: 0, decks: [{ deck: 1, due: 0, new: 0 }] }),
    });
    renderAt("/decks");

    await screen.findByRole("heading", { name: "Biology" });
    expect(screen.queryByRole("link", { name: /Study all due/ })).not.toBeInTheDocument();
  });

  it("still lists the decks when the study counts can't be loaded", async () => {
    fakeApi({
      "GET /decks/": () => reply(200, [deck()]),
      "GET /folders/": () => reply(200, []),
      "GET /study/summary/": () => failure(500, "error"),
    });
    renderAt("/decks");

    const biology = (await screen.findByRole("heading", { name: "Biology" })).closest("li")!;
    expect(within(biology).getByText("4 cards")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("has a study button on the deck page", async () => {
    fakeApi({
      "GET /decks/1/": () => reply(200, deck()),
      "GET /folders/": () => reply(200, []),
      "GET /decks/1/cards/": () => reply(200, []),
    });
    renderAt("/decks/1");

    expect(await screen.findByRole("link", { name: "Study this deck" })).toHaveAttribute(
      "href",
      "/decks/1/study",
    );
  });
});
