import { SHARING_OFF } from "../test/fakeApi";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Deck, Folder } from "../api";
import { AppRoutes } from "../App";
import { ToastRegion } from "../components/ui/ToastRegion";
import { failure, fakeApi, reply, resetStores, signedIn, toastMessages } from "../test/fakeApi";

const DECKS = "GET /decks/";
const FOLDERS = "GET /folders/";
const NEW_FOLDER = "POST /folders/";
const RENAME = "PATCH /folders/7/";
const REMOVE = "DELETE /folders/7/";
const NEW_DECK = "POST /decks/";
const SAVE_DECK = "PATCH /decks/1/";
const ONE = "GET /decks/1/";
const CARDS = "GET /decks/1/cards/";

const stamp = "2026-12-01T00:00:00Z";
const deck = (over: Partial<Deck> = {}): Deck => ({
  id: 1,
  title: "Biology",
  description: "",
  folder: null,
  tags: [],
  card_count: 0,
  ...SHARING_OFF,
  created_at: stamp,
  updated_at: stamp,
  ...over,
});
const folder = (id: number, name: string, deck_count = 0): Folder => ({
  id,
  name,
  deck_count,
  created_at: stamp,
});

const SCHOOL = folder(7, "School", 2);
const WORK = folder(8, "Work", 0);
const DECK_LIST = [
  deck({ id: 1, title: "Biology", folder: 7, tags: ["exam", "science"] }),
  deck({ id: 2, title: "Chemistry", folder: 7 }),
  deck({ id: 3, title: "Cooking" }),
];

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
const sidebar = () => screen.getByRole("navigation", { name: "Folders" });
const decksShown = () =>
  within(screen.getByRole("list", { name: "Decks" }))
    .getAllByRole("heading", { level: 2 })
    .map((h) => h.textContent);

beforeEach(() => {
  resetStores();
  signedIn();
});
afterEach(() => vi.unstubAllGlobals());

describe("folder tree", () => {
  it("lists the folders with their deck counts, and Unfiled", async () => {
    fakeApi({
      [DECKS]: () => reply(200, DECK_LIST),
      [FOLDERS]: () => reply(200, [SCHOOL, WORK]),
    });
    renderAt();

    await screen.findByRole("heading", { name: "Your decks" });
    const links = within(sidebar())
      .getAllByRole("link")
      .map((a) => a.textContent);
    expect(links).toEqual(["All decks3", "School2", "Work0", "Unfiled1"]);
    expect(decksShown()).toEqual(["Biology", "Chemistry", "Cooking"]);
  });

  it("opens a folder to show its decks, or says it is empty", async () => {
    fakeApi({
      [DECKS]: () => reply(200, DECK_LIST),
      [FOLDERS]: () => reply(200, [SCHOOL, WORK]),
    });
    const user = renderAt();
    await screen.findByRole("heading", { name: "Your decks" });

    const toggle = button("Show decks in School");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(button("Hide decks in School")).toHaveAttribute("aria-expanded", "true");
    expect(within(sidebar()).getByRole("link", { name: "Chemistry" })).toHaveAttribute(
      "href",
      "/decks/2",
    );

    await user.click(button("Show decks in Work"));
    expect(within(sidebar()).getByText("This folder is empty.")).toBeInTheDocument();

    await user.click(button("Hide decks in School"));
    expect(within(sidebar()).queryByRole("link", { name: "Chemistry" })).not.toBeInTheDocument();
  });

  it("filters the list by folder and by unfiled", async () => {
    fakeApi({
      [DECKS]: () => reply(200, DECK_LIST),
      [FOLDERS]: () => reply(200, [SCHOOL, WORK]),
    });
    const user = renderAt();
    await screen.findByRole("heading", { name: "Your decks" });

    await user.click(within(sidebar()).getByRole("link", { name: /^School/ }));
    expect(screen.getByRole("heading", { level: 1, name: "School" })).toBeInTheDocument();
    expect(decksShown()).toEqual(["Biology", "Chemistry"]);
    expect(within(sidebar()).getByRole("link", { name: /^School/ })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await user.click(within(sidebar()).getByRole("link", { name: /^Unfiled/ }));
    expect(screen.getByRole("heading", { level: 1, name: "Unfiled decks" })).toBeInTheDocument();
    expect(decksShown()).toEqual(["Cooking"]);
  });

  it("shows an empty folder with a way to add a deck to it", async () => {
    const api = fakeApi({
      [DECKS]: () => reply(200, DECK_LIST),
      [FOLDERS]: () => reply(200, [SCHOOL, WORK]),
      [NEW_DECK]: () => reply(201, deck({ id: 9, title: "Report", folder: 8 })),
    });
    const user = renderAt("/decks?folder=8");

    expect(await screen.findByText(/This folder is empty\. Add a deck/)).toBeInTheDocument();
    await user.click(button("Create a deck in this folder"));
    expect(screen.getByLabelText("Folder")).toHaveValue("Work");
    await user.type(screen.getByLabelText("Title"), "Report");
    await user.click(button("Create deck"));

    const list = await screen.findByRole("list", { name: "Decks" });
    expect(within(list).getByRole("link", { name: "Report" })).toBeInTheDocument();
    expect(api.calls.find((c) => c.route === NEW_DECK)?.body).toMatchObject({ folder: 8 });
  });

  it("offers a deck in the new folder even when there are no decks at all", async () => {
    fakeApi({ [DECKS]: () => reply(200, []), [FOLDERS]: () => reply(200, [WORK]) });
    renderAt("/decks?folder=8");

    expect(await screen.findByText(/This folder is empty\. Add a deck/)).toBeInTheDocument();
    expect(button("Create a deck in this folder")).toBeInTheDocument();
    expect(screen.queryByText(/You don't have any decks yet/)).not.toBeInTheDocument();
  });

  it("says so when the folder isn't there, without asking the API about it", async () => {
    fakeApi({ [DECKS]: () => reply(200, DECK_LIST), [FOLDERS]: () => reply(200, [SCHOOL]) });
    renderAt("/decks?folder=99");

    expect(await screen.findByRole("heading", { name: "Folder not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Show all decks" })).toHaveAttribute("href", "/decks");
    expect(screen.queryByRole("list", { name: "Decks" })).not.toBeInTheDocument();
  });

  it("treats a garbled folder address as not found", async () => {
    fakeApi({ [DECKS]: () => reply(200, DECK_LIST), [FOLDERS]: () => reply(200, [SCHOOL]) });
    renderAt("/decks?folder=%3Cscript%3E");

    expect(await screen.findByRole("heading", { name: "Folder not found" })).toBeInTheDocument();
  });
});

describe("managing folders", () => {
  it("creates a folder and opens it", async () => {
    const api = fakeApi({
      [DECKS]: () => reply(200, DECK_LIST),
      [FOLDERS]: () => reply(200, [SCHOOL]),
      [NEW_FOLDER]: () => reply(201, folder(8, "Work")),
    });
    const user = renderAt();
    await screen.findByRole("heading", { name: "Your decks" });

    await user.click(button("New folder"));
    expect(screen.getByLabelText("Name")).toHaveFocus();
    await user.type(screen.getByLabelText("Name"), "  Work ");
    await user.click(button("Create folder"));

    expect(await screen.findByRole("heading", { level: 1, name: "Work" })).toBeInTheDocument();
    expect(api.calls.find((c) => c.route === NEW_FOLDER)?.body).toEqual({ name: "Work" });
    expect(toastMessages()).toContain("Folder created.");
    expect(within(sidebar()).getByRole("link", { name: /^Work/ })).toBeInTheDocument();
  });

  it("checks the name and shows the server's complaint next to it", async () => {
    fakeApi({
      [DECKS]: () => reply(200, DECK_LIST),
      [FOLDERS]: () => reply(200, [SCHOOL]),
      [NEW_FOLDER]: () =>
        failure(400, "invalid", { name: ["You already have a folder with this name."] }),
    });
    const user = renderAt();
    await screen.findByRole("heading", { name: "Your decks" });

    await user.click(button("New folder"));
    await user.click(button("Create folder"));
    expect(await screen.findByText("Give your folder a name.")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Name"), "school");
    await user.click(button("Create folder"));

    expect(
      await screen.findByText("You already have a folder with this name."),
    ).toBeInTheDocument();
    expect(dialog()).toBeInTheDocument();
  });

  it("renames a folder", async () => {
    const api = fakeApi({
      [DECKS]: () => reply(200, DECK_LIST),
      [FOLDERS]: () => reply(200, [SCHOOL]),
      [RENAME]: () => reply(200, folder(7, "Classes", 2)),
    });
    const user = renderAt("/decks?folder=7");

    await user.click(await screen.findByRole("button", { name: "Rename folder" }));
    expect(screen.getByLabelText("Name")).toHaveValue("School");
    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "Classes");
    await user.click(button("Save name"));

    expect(await screen.findByRole("heading", { level: 1, name: "Classes" })).toBeInTheDocument();
    expect(api.calls.find((c) => c.route === RENAME)?.body).toEqual({ name: "Classes" });
  });

  it("deletes a folder, keeping its decks as unfiled", async () => {
    fakeApi({
      [DECKS]: () => reply(200, DECK_LIST),
      [FOLDERS]: () => reply(200, [SCHOOL, WORK]),
      [REMOVE]: () => reply(204),
    });
    const user = renderAt("/decks?folder=7");

    await user.click(await screen.findByRole("button", { name: "Delete folder" }));
    expect(dialog()).toHaveTextContent("Its 2 decks are not deleted; they move to Unfiled.");
    expect(within(dialog()).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(within(dialog()).getByRole("button", { name: "Delete folder" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Your decks" }),
    ).toBeInTheDocument();
    expect(decksShown()).toEqual(["Biology", "Chemistry", "Cooking"]);
    expect(within(sidebar()).queryByRole("link", { name: /^School/ })).not.toBeInTheDocument();
    expect(within(sidebar()).getByRole("link", { name: /^Unfiled/ })).toHaveTextContent("3");
    expect(toastMessages()).toContain("Folder deleted.");
  });
});

describe("tags", () => {
  const open = () =>
    fakeApi({
      [DECKS]: () => reply(200, DECK_LIST),
      [FOLDERS]: () => reply(200, [SCHOOL, WORK]),
      [NEW_DECK]: () => reply(201, deck({ id: 9, title: "New" })),
      [SAVE_DECK]: () => reply(200, DECK_LIST[0]),
    });

  it("shows each deck's tags as text", async () => {
    fakeApi({
      [DECKS]: () => reply(200, [deck({ tags: ["<script>alert(1)</script>"] })]),
      [FOLDERS]: () => reply(200, []),
    });
    renderAt();

    const chips = await screen.findByRole("list", { name: "Tags on Biology" });
    expect(within(chips).getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
  });

  it("adds tags with Enter or a comma, without saving the form", async () => {
    const api = open();
    const user = renderAt();
    await user.click(await screen.findByRole("button", { name: "New deck" }));

    await user.type(screen.getByLabelText("Title"), "New");
    await user.type(screen.getByLabelText("Tags"), "first{Enter}");
    expect(api.count(NEW_DECK)).toBe(0);
    await user.type(screen.getByLabelText("Tags"), "second, Third  tag,");
    await user.type(screen.getByLabelText("Tags"), "FIRST{Enter}"); // repeat, any capitals

    const chips = within(dialog()).getByRole("list", { name: "Tags on this deck" });
    expect(
      within(chips)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["first×", "second×", "Third tag×"]);
    expect(screen.getByLabelText("Tags")).toHaveValue("");
  });

  it("removes a tag from the keyboard and returns to the text box", async () => {
    open();
    const user = renderAt();
    await user.click(await screen.findByRole("button", { name: "Edit Biology" }));

    expect(within(dialog()).getAllByRole("listitem")).toHaveLength(2);
    await user.click(screen.getByLabelText("Tags"));
    await user.tab({ shift: true }); // back to the last chip's remove button
    await user.tab({ shift: true });
    expect(button("Remove tag exam")).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(
      within(dialog())
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["science×"]);
    expect(screen.getByLabelText("Tags")).toHaveFocus();
  });

  it("includes a tag typed but not yet added when the deck is saved", async () => {
    const api = open();
    const user = renderAt();
    await user.click(await screen.findByRole("button", { name: "New deck" }));

    await user.type(screen.getByLabelText("Title"), "New");
    await user.selectOptions(screen.getByLabelText("Folder"), "Work");
    await user.type(screen.getByLabelText("Tags"), "last-minute");
    await user.click(button("Create deck"));

    await screen.findByRole("link", { name: "New" });
    expect(api.calls.find((c) => c.route === NEW_DECK)?.body).toEqual({
      title: "New",
      description: "",
      folder: 8,
      tags: ["last-minute"],
    });
  });

  it("sends the folder and tags when editing, and can clear the folder", async () => {
    const api = open();
    const user = renderAt();
    await user.click(await screen.findByRole("button", { name: "Edit Biology" }));

    expect(screen.getByLabelText("Folder")).toHaveValue("School");
    await user.selectOptions(screen.getByLabelText("Folder"), "No folder");
    await user.click(button("Remove tag science"));
    await user.click(button("Save deck"));

    await screen.findByRole("heading", { name: "Your decks" });
    expect(api.calls.find((c) => c.route === SAVE_DECK)?.body).toEqual({
      title: "Biology",
      description: "",
      folder: null,
      tags: ["exam"],
    });
  });

  it("allows ten tags and refuses an eleventh", async () => {
    const api = open();
    const user = renderAt();
    await user.click(await screen.findByRole("button", { name: "New deck" }));

    await user.type(screen.getByLabelText("Title"), "New");
    await user.type(screen.getByLabelText("Tags"), "1,2,3,4,5,6,7,8,9,10,");
    expect(within(dialog()).getAllByRole("listitem")).toHaveLength(10);
    await user.type(screen.getByLabelText("Tags"), "11{Enter}");

    expect(screen.getByText("A deck can have up to 10 tags.")).toBeInTheDocument();
    expect(screen.getByLabelText("Tags")).toHaveAttribute("aria-invalid", "true");
    await user.click(button("Create deck")); // the leftover text still counts
    expect(api.count(NEW_DECK)).toBe(0);
    expect(screen.getAllByText("A deck can have up to 10 tags.").length).toBeGreaterThan(0);
  });

  it("refuses a tag that is too long", async () => {
    open();
    const user = renderAt();
    await user.click(await screen.findByRole("button", { name: "New deck" }));

    await user.type(screen.getByLabelText("Tags"), `${"x".repeat(31)}{Enter}`);

    expect(screen.getByText("Tags can be up to 30 characters.")).toBeInTheDocument();
  });
});

describe("deck page", () => {
  it("shows the deck's folder and tags", async () => {
    fakeApi({
      [ONE]: () => reply(200, DECK_LIST[0]),
      [CARDS]: () => reply(200, []),
      [FOLDERS]: () => reply(200, [SCHOOL]),
    });
    renderAt("/decks/1");

    expect(await screen.findByRole("link", { name: "School" })).toHaveAttribute(
      "href",
      "/decks?folder=7",
    );
    const tags = screen.getByRole("list", { name: "Tags" });
    expect(
      within(tags)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["exam", "science"]);
  });
});
