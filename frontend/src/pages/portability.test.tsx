import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ImportReport } from "../api";
import { AppRoutes } from "../App";
import { csvName } from "../lib/download";
import {
  deferred,
  failure,
  fakeApi,
  reply,
  resetStores,
  signedIn,
  toastMessages,
} from "../test/fakeApi";

const PREVIEW = "POST /import/decks/preview/";
const COMMIT = "POST /import/decks/";

const report = (over: Partial<ImportReport> = {}): ImportReport => ({
  ok: true,
  committed: false,
  rows: 3,
  totals: { decks: 2, cards: 3, new_folders: ["Languages"] },
  decks: [
    {
      title: "Spanish",
      final_title: "Spanish (2)",
      renamed: true,
      description: "",
      folder: "Languages",
      tags: [],
      card_count: 2,
      sample: [{ front: "hello", back: "hola", hint: "" }],
    },
    {
      title: "Capitals",
      final_title: "Capitals",
      renamed: false,
      description: "",
      folder: null,
      tags: [],
      card_count: 1,
      sample: [],
    },
  ],
  errors: [],
  error_count: 0,
  warnings: [],
  ...over,
});

const BAD = report({
  ok: false,
  errors: [
    { row: 3, column: "front", message: "Write the front of the card." },
    { row: null, column: null, message: "The file has a header but no cards." },
  ],
  error_count: 7,
});

const csv = (name = "decks.csv", body = "deck,front,back\nA,q,a\n") =>
  new File([body], name, { type: "text/csv" });

function renderAt(path = "/import") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
  return userEvent.setup({ applyAccept: false });
}

beforeEach(() => {
  resetStores();
  signedIn();
});
afterEach(() => vi.unstubAllGlobals());

describe("importing", () => {
  it("previews first, saves nothing until confirmed, then imports", async () => {
    const api = fakeApi({
      [PREVIEW]: () => reply(200, report()),
      [COMMIT]: () =>
        reply(
          200,
          report({
            committed: true,
            totals: { decks: 2, cards: 3, new_folders: [] },
          }),
        ),
    });
    const user = renderAt();

    await user.upload(await screen.findByLabelText("CSV file"), csv());

    expect(
      await screen.findByText(/This will add 2 decks with 3 cards/),
    ).toBeInTheDocument();
    expect(screen.getByText(/you already have “Spanish”/)).toBeInTheDocument();
    expect(api.count(COMMIT)).toBe(0);
    const sent = api.calls[0].body as FormData;
    expect((sent.get("file") as File).name).toBe("decks.csv");

    await user.click(screen.getByRole("button", { name: "Import 3 cards" }));

    expect(
      await screen.findByText(/Imported 2 decks with 3 cards/),
    ).toBeInTheDocument();
    expect(toastMessages()).toContain("Imported 3 cards.");
    expect(
      screen.getByRole("link", { name: "Go to your decks" }),
    ).toHaveAttribute("href", "/decks");
  });

  it("lists the problems by row and offers no import button", async () => {
    fakeApi({ [PREVIEW]: () => reply(200, BAD) });
    const user = renderAt();

    await user.upload(await screen.findByLabelText("CSV file"), csv());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "7 problems found",
    );
    expect(
      screen.getByText("Row 3, front: Write the front of the card."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("File: The file has a header but no cards."),
    ).toBeInTheDocument();
    expect(screen.getByText(/and 5 more problems/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Import/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Choose another file" }),
    ).toBeInTheDocument();
  });

  it("turns away a wrong type or a huge file without sending it", async () => {
    const api = fakeApi({});
    const user = renderAt();
    const input = await screen.findByLabelText("CSV file");

    await user.upload(input, new File(["x"], "deck.xlsx"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Choose a .csv file",
    );

    await user.upload(input, csv("big.csv", "x".repeat(2 * 1024 * 1024 + 1)));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The limit is 2.0 MB",
    );
    expect(api.calls).toHaveLength(0);
  });

  it("shows a progress bar while the file is being checked and imported", async () => {
    const check = deferred();
    const save = deferred();
    fakeApi({ [PREVIEW]: check.handler, [COMMIT]: save.handler });
    const user = renderAt();

    await user.upload(await screen.findByLabelText("CSV file"), csv());
    expect(
      await screen.findByRole("progressbar", { name: "Checking the file" }),
    ).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("decks.csv");

    check.release(reply(200, report()));
    await user.click(
      await screen.findByRole("button", { name: "Import 3 cards" }),
    );
    expect(
      await screen.findByRole("progressbar", { name: "Importing" }),
    ).toBeVisible();

    save.release(reply(200, report({ committed: true })));
    expect(await screen.findByText(/Imported 2 decks/)).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("explains a refused file (too large for the server)", async () => {
    fakeApi({ [PREVIEW]: () => failure(413, "file_too_large") });
    const user = renderAt();

    await user.upload(await screen.findByLabelText("CSV file"), csv());

    expect(await screen.findByRole("alert")).toHaveTextContent(/too large/i);
    expect(screen.getByLabelText("CSV file")).toBeInTheDocument();
  });

  it("goes back to the preview with the new report if the import was refused", async () => {
    fakeApi({
      [PREVIEW]: () => reply(200, report()),
      [COMMIT]: () => reply(200, BAD),
    });
    const user = renderAt();
    await user.upload(await screen.findByLabelText("CSV file"), csv());

    await user.click(
      await screen.findByRole("button", { name: "Import 3 cards" }),
    );

    expect(await screen.findByText(/7 problems found/)).toBeInTheDocument();
  });

  it("lets you pick a different file after a preview", async () => {
    fakeApi({ [PREVIEW]: () => reply(200, report()) });
    const user = renderAt();
    await user.upload(await screen.findByLabelText("CSV file"), csv());

    await user.click(
      await screen.findByRole("button", { name: "Choose another file" }),
    );

    expect(screen.queryByText(/This will add/)).not.toBeInTheDocument();
  });
});

describe("exporting", () => {
  beforeEach(() => {
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  it("downloads every deck from the import page", async () => {
    const api = fakeApi({
      "GET /export/decks/": () =>
        new Response("deck,front,back\r\n", {
          headers: { "Content-Type": "text/csv" },
        }),
    });
    const user = renderAt();

    await user.click(
      await screen.findByRole("button", { name: "Export all decks" }),
    );

    await waitFor(() =>
      expect(toastMessages()).toContain("Exported all your decks."),
    );
    expect(api.count("GET /export/decks/")).toBe(1);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  });

  it("downloads one deck from its page", async () => {
    const api = fakeApi({
      "GET /decks/1/": () =>
        reply(200, {
          id: 1,
          title: "Spanish",
          description: "",
          folder: null,
          tags: [],
          card_count: 0,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        }),
      "GET /folders/": () => reply(200, []),
      "GET /decks/1/cards/": () => reply(200, []),
      "GET /export/decks/?deck=1": () => new Response("x", { status: 200 }),
    });
    const user = renderAt("/decks/1");

    await user.click(await screen.findByRole("button", { name: "Export CSV" }));

    await waitFor(() =>
      expect(toastMessages()).toContain("Exported “Spanish”."),
    );
    expect(api.count("GET /export/decks/?deck=1")).toBe(1);
  });

  it("says so when the export fails", async () => {
    fakeApi({ "GET /export/decks/": () => failure(500, "server_error") });
    const user = renderAt();

    await user.click(
      await screen.findByRole("button", { name: "Export all decks" }),
    );

    await waitFor(() => expect(toastMessages().length).toBe(1));
    expect(toastMessages()[0]).not.toMatch(/Exported/);
  });
});

describe("csvName", () => {
  it("makes a plain file name from a title", () => {
    const day = new Date("2026-12-07T10:00:00Z");
    expect(csvName("Español: ¿Qué tal? / ../etc", day)).toBe(
      "espanol-que-tal-etc-2026-12-07.csv",
    );
    expect(csvName("日本語", day)).toBe("decks-2026-12-07.csv");
    expect(csvName(undefined, day)).toBe("decks-2026-12-07.csv");
  });
});
