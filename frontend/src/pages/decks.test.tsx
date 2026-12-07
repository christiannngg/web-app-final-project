import { SHARING_OFF } from "../test/fakeApi";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Deck } from "../api";
import { AppRoutes } from "../App";
import { ToastRegion } from "../components/ui/ToastRegion";
import {
  failure,
  fakeApi,
  reply,
  resetStores,
  signedIn,
  signedOutVisitor,
  toastMessages,
} from "../test/fakeApi";

const LIST = "GET /decks/";
const CREATE = "POST /decks/";
const ONE = "GET /decks/1/";
const SAVE = "PATCH /decks/1/";
const DELETE = "DELETE /decks/1/";
const CARDS = "GET /decks/1/cards/";
const FOLDERS = "GET /folders/";

const deck = (over: Partial<Deck> = {}): Deck => ({
  id: 1,
  title: "Biology",
  description: "Cells and tissues",
  folder: null,
  tags: [],
  card_count: 0,
  ...SHARING_OFF,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  ...over,
});

/** The API, with the (empty) folder list the pages also ask for. */
const serve = (routes: Parameters<typeof fakeApi>[0]) =>
  fakeApi({ [FOLDERS]: () => reply(200, []), ...routes });

function renderAt(path = "/decks") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <ToastRegion />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const button = (name: string) => screen.getByRole("button", { name });
const dialog = () => screen.getByRole("dialog");

beforeEach(() => {
  resetStores();
  signedIn();
});
afterEach(() => vi.unstubAllGlobals());

describe("deck list", () => {
  it("has an empty state that leads to creating a deck", async () => {
    const api = serve({
      [LIST]: () => reply(200, []),
      [CREATE]: () => reply(201, deck()),
    });
    const user = renderAt();

    await user.click(await screen.findByRole("button", { name: "Create your first deck" }));
    expect(screen.getByLabelText("Title")).toHaveFocus();
    await user.type(screen.getByLabelText("Title"), "  Biology ");
    await user.type(screen.getByLabelText("Description"), "Cells and tissues");
    await user.click(button("Create deck"));

    expect(await screen.findByRole("link", { name: "Biology" })).toHaveAttribute(
      "href",
      "/decks/1",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.calls.find((c) => c.route === CREATE)?.body).toEqual({
      title: "Biology",
      description: "Cells and tissues",
      folder: null,
      tags: [],
    });
    expect(toastMessages()).toContain("Deck created.");
  });

  it("shows titles containing markup as plain text", async () => {
    const title = "<script>alert(1)</script>";
    serve({ [LIST]: () => reply(200, [deck({ title, description: "<img src=x>" })]) });
    renderAt();

    expect(await screen.findByRole("link", { name: title })).toBeInTheDocument();
    expect(screen.getByText("<img src=x>")).toBeInTheDocument();
    expect(document.querySelector("main script, main img")).toBeNull();
  });

  it("checks the title before calling the API", async () => {
    const api = serve({ [LIST]: () => reply(200, [deck()]) });
    const user = renderAt();

    await user.click(await screen.findByRole("button", { name: "New deck" }));
    await user.click(button("Create deck"));

    expect(screen.getByText("Give your deck a title.")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveAttribute("aria-invalid", "true");
    expect(api.count(CREATE)).toBe(0);
  });

  it("shows the server's complaint next to the field and keeps what was typed", async () => {
    const taken = "You already have a deck with this title.";
    serve({
      [LIST]: () => reply(200, [deck()]),
      [CREATE]: () => failure(400, "invalid", { title: [taken] }),
    });
    const user = renderAt();

    await user.click(await screen.findByRole("button", { name: "New deck" }));
    await user.type(screen.getByLabelText("Title"), "biology");
    await user.click(button("Create deck"));

    expect(await screen.findByText(taken)).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("biology");
    expect(screen.getByLabelText("Title")).toHaveFocus();
  });

  it("edits a deck and returns focus to the button that opened the dialog", async () => {
    serve({
      [LIST]: () => reply(200, [deck()]),
      [SAVE]: () => reply(200, deck({ title: "Botany" })),
    });
    const user = renderAt();

    await user.click(await screen.findByRole("button", { name: "Edit Biology" }));
    await user.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    expect(button("Edit Biology")).toHaveFocus();

    await user.click(button("Edit Biology"));
    expect(screen.getByLabelText("Title")).toHaveValue("Biology");
    await user.clear(screen.getByLabelText("Title"));
    await user.type(screen.getByLabelText("Title"), "Botany");
    await user.click(button("Save deck"));

    expect(await screen.findByRole("link", { name: "Botany" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Biology" })).not.toBeInTheDocument();
  });

  it("deletes only after confirmation", async () => {
    const api = serve({
      [LIST]: () => reply(200, [deck()]),
      [DELETE]: () => reply(204),
    });
    const user = renderAt();

    await user.click(await screen.findByRole("button", { name: "Delete Biology" }));
    expect(within(dialog()).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    expect(api.count(DELETE)).toBe(0);

    await user.click(button("Delete Biology"));
    await user.click(within(dialog()).getByRole("button", { name: "Delete deck" }));

    expect(await screen.findByRole("button", { name: "Create your first deck" })).toBeVisible();
    await waitFor(() => expect(screen.getByRole("heading", { name: "Your decks" })).toHaveFocus());
    expect(toastMessages()).toContain("Deck deleted.");
  });

  it("keeps the confirmation open and says why when deleting fails", async () => {
    serve({
      [LIST]: () => reply(200, [deck()]),
      [DELETE]: () => failure(500, "error"),
    });
    const user = renderAt();

    await user.click(await screen.findByRole("button", { name: "Delete Biology" }));
    await user.click(within(dialog()).getByRole("button", { name: "Delete deck" }));

    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("went wrong");
    expect(screen.getByRole("link", { name: "Biology" })).toBeInTheDocument();
  });

  it("offers a retry when the list can't be loaded", async () => {
    serve({ [LIST]: [() => failure(500, "error"), () => reply(200, [deck()])] });
    const user = renderAt();

    await user.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("link", { name: "Biology" })).toBeInTheDocument();
  });

  it("is only for signed-in people", async () => {
    resetStores();
    signedOutVisitor();
    fakeApi({});
    renderAt();

    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
  });
});

describe("deck page", () => {
  it("shows the deck and returns to the list after deleting it", async () => {
    serve({
      [ONE]: () => reply(200, deck()),
      [CARDS]: () => reply(200, []),
      [DELETE]: () => reply(204),
      [LIST]: () => reply(200, []),
    });
    const user = renderAt("/decks/1");

    expect(await screen.findByRole("heading", { name: "Biology" })).toBeInTheDocument();
    await user.click(button("Delete deck"));
    await user.click(within(dialog()).getByRole("button", { name: "Delete deck" }));

    // Wait for the loaded list, not just the heading shown while it loads.
    expect(await screen.findByRole("button", { name: "Create your first deck" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Your decks" })).toBeInTheDocument();
  });

  it("says page not found for a deck that is missing or someone else's", async () => {
    serve({ [ONE]: () => failure(404, "not_found") });
    renderAt("/decks/1");

    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  });

  it("doesn't ask the API about an address that can't be a deck", async () => {
    const api = fakeApi({});
    renderAt("/decks/abc");

    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});
