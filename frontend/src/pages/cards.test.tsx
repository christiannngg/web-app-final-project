import { SHARING_OFF } from "../test/fakeApi";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Card } from "../api";
import { AppRoutes } from "../App";
import { ToastRegion } from "../components/ui/ToastRegion";
import {
  deferred,
  failure,
  fakeApi,
  reply,
  resetStores,
  signedIn,
  toastMessages,
} from "../test/fakeApi";

const DECK = "GET /decks/1/";
const LIST = "GET /decks/1/cards/";
const CREATE = "POST /decks/1/cards/";
const BULK = "POST /decks/1/cards/bulk/";
const ORDER = "PUT /decks/1/cards/order/";
const SAVE = "PATCH /decks/1/cards/11/";
const DELETE = "DELETE /decks/1/cards/11/";

const stamp = "2026-12-01T00:00:00Z";
const deck = {
  id: 1,
  title: "Spanish",
  description: "",
  folder: null,
  tags: [],
  card_count: 0,
  ...SHARING_OFF,
  created_at: stamp,
  updated_at: stamp,
};
const card = (id: number, front: string, over: Partial<Card> = {}): Card => ({
  id,
  front,
  back: `${front} back`,
  hint: "",
  created_at: stamp,
  updated_at: stamp,
  ...over,
});
const THREE = [card(11, "uno"), card(12, "dos"), card(13, "tres")];

function open(routes: Parameters<typeof fakeApi>[0]) {
  const api = fakeApi({
    [DECK]: () => reply(200, deck),
    "GET /folders/": () => reply(200, []),
    ...routes,
  });
  render(
    <MemoryRouter initialEntries={["/decks/1"]}>
      <AppRoutes />
      <ToastRegion />
    </MemoryRouter>,
  );
  return { api, user: userEvent.setup() };
}

const button = (name: string) => screen.getByRole("button", { name });
const dialog = () => screen.getByRole("dialog");
const loaded = (n: number) => screen.findByRole("heading", { name: `Cards (${n})` });
const fronts = () =>
  within(screen.getByRole("list", { name: "Cards in order" }))
    .getAllByRole("listitem")
    .map((item) => item.querySelector("dd")!.textContent);

beforeEach(() => {
  resetStores();
  signedIn();
});
afterEach(() => vi.unstubAllGlobals());

describe("cards on the deck page", () => {
  it("adds the first card from the empty state", async () => {
    const { api, user } = open({
      [LIST]: () => reply(200, []),
      [CREATE]: () => reply(201, card(11, "uno")),
    });
    await loaded(0);

    await user.click(button("Add card"));
    expect(screen.getByLabelText("Front")).toHaveFocus();
    await user.type(screen.getByLabelText("Front"), " uno ");
    await user.type(screen.getByLabelText("Back"), "one");
    await user.click(within(dialog()).getByRole("button", { name: "Add card" }));

    await loaded(1);
    expect(fronts()).toEqual(["uno"]);
    expect(api.calls.find((c) => c.route === CREATE)?.body).toEqual({
      front: "uno",
      back: "one",
      hint: "",
    });
    expect(toastMessages()).toContain("Card added.");
  });

  it("requires a front and a back", async () => {
    const { api, user } = open({ [LIST]: () => reply(200, []) });
    await loaded(0);

    await user.click(button("Add card"));
    await user.click(within(dialog()).getByRole("button", { name: "Add card" }));

    expect(screen.getByText("Write the front of the card.")).toBeInTheDocument();
    expect(screen.getByText("Write the back of the card.")).toBeInTheDocument();
    expect(api.count(CREATE)).toBe(0);
  });

  it("renders a <script> card as inert text", async () => {
    const script = "<script>alert(1)</script>";
    open({
      [LIST]: () =>
        reply(200, [card(11, script, { back: "<img src=x onerror=alert(2)>", hint: "<b>h</b>" })]),
    });
    await loaded(1);

    expect(screen.getByText(script)).toBeInTheDocument();
    expect(screen.getByText("<img src=x onerror=alert(2)>")).toBeInTheDocument();
    expect(document.querySelector("main script, main img, main dd b")).toBeNull();
  });

  it("edits and deletes a card", async () => {
    const { user } = open({
      [LIST]: () => reply(200, THREE),
      [SAVE]: () => reply(200, card(11, "UNO")),
      [DELETE]: () => reply(204),
    });
    await loaded(3);

    await user.click(button("Edit card 1"));
    await user.clear(screen.getByLabelText("Front"));
    await user.type(screen.getByLabelText("Front"), "UNO");
    await user.click(button("Save card"));
    expect(await screen.findByText("UNO")).toBeInTheDocument();

    await user.click(button("Delete card 1"));
    await user.click(within(dialog()).getByRole("button", { name: "Delete card" }));

    await loaded(2);
    expect(fronts()).toEqual(["dos", "tres"]);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Cards (2)" })).toHaveFocus());
  });

  it("previews pasted cards and saves nothing until every line is good", async () => {
    const { api, user } = open({
      [LIST]: () => reply(200, []),
      [BULK]: () => reply(201, [card(11, "uno"), card(12, "dos")]),
    });
    await loaded(0);
    await user.click(button("Add many"));
    const box = screen.getByLabelText("Cards, one per line");

    await user.click(box);
    await user.paste("uno | one\nbroken");
    expect(screen.getByRole("region", { name: "Preview" })).toHaveTextContent("uno — one");
    expect(screen.getByRole("list", { name: "Problems" })).toHaveTextContent("Line 2:");
    expect(button("Add 1 card")).toBeDisabled();

    await user.clear(box);
    await user.paste("uno | one\ndos | two | a pair");
    await user.click(button("Add 2 cards"));

    await loaded(2);
    expect(api.calls.find((c) => c.route === BULK)?.body).toEqual({
      cards: [
        { front: "uno", back: "one", hint: "" },
        { front: "dos", back: "two", hint: "a pair" },
      ],
    });
  });

  it("keeps the pasted text and shows the server's reason if saving is refused", async () => {
    const { user } = open({
      [LIST]: () => reply(200, []),
      [BULK]: () => failure(400, "invalid", { cards: ["Card 1: Too long."] }),
    });
    await loaded(0);
    await user.click(button("Add many"));
    await user.click(screen.getByLabelText("Cards, one per line"));
    await user.paste("uno | one");

    await user.click(button("Add 1 card"));

    expect(await screen.findByText("Card 1: Too long.")).toBeInTheDocument();
    expect(screen.getByLabelText("Cards, one per line")).toHaveValue("uno | one");
  });
});

describe("reordering", () => {
  it("moves a card with the buttons, keeps focus and sends every id", async () => {
    const { api, user } = open({ [LIST]: () => reply(200, THREE), [ORDER]: () => reply(204) });
    await loaded(3);

    await user.click(button("Move card 2 up"));

    expect(fronts()).toEqual(["dos", "uno", "tres"]);
    // The same card is now first, and its button still has focus.
    expect(button("Move card 1 up")).toHaveFocus();
    expect(button("Move card 1 up")).toHaveAttribute("aria-disabled", "true");
    expect(await screen.findByText("Order saved.")).toBeInTheDocument();
    expect(api.calls.find((c) => c.route === ORDER)?.body).toEqual({ ids: [12, 11, 13] });

    await user.click(button("Move card 1 up")); // already at the top
    expect(api.count(ORDER)).toBe(1);
  });

  it("sends quick successive moves one after another", async () => {
    const first = deferred();
    const { api, user } = open({
      [LIST]: () => reply(200, THREE),
      [ORDER]: [first.handler, () => reply(204)],
    });
    await loaded(3);

    await user.click(button("Move card 1 down"));
    await user.click(button("Move card 2 down"));
    expect(api.count(ORDER)).toBe(1);
    expect(screen.getByText("Saving the new order…")).toBeInTheDocument();

    first.release(reply(204));

    expect(await screen.findByText("Order saved.")).toBeInTheDocument();
    expect(api.calls.filter((c) => c.route === ORDER).map((c) => c.body)).toEqual([
      { ids: [12, 11, 13] },
      { ids: [12, 13, 11] },
    ]);
  });

  it("goes back to the saved order when saving fails", async () => {
    const { user } = open({
      [LIST]: () => reply(200, THREE),
      [ORDER]: () => failure(500, "error"),
    });
    await loaded(3);

    await user.click(button("Move card 1 down"));

    await waitFor(() => expect(fronts()).toEqual(["uno", "dos", "tres"]));
    expect(toastMessages().join()).toContain("The new order wasn't saved.");
  });

  it("gives every card a drag handle", async () => {
    open({ [LIST]: () => reply(200, THREE) });
    await loaded(3);

    expect(button("Drag card 1 to reorder")).toHaveAttribute("aria-roledescription", "sortable");
    expect(button("Drag card 3 to reorder")).toBeInTheDocument();
  });
});
