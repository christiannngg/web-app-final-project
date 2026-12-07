import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReportDetail, ReportRow } from "../api";
import { AppRoutes } from "../App";
import { ToastRegion } from "../components/ui/ToastRegion";
import { ADMIN, failure, fakeApi, reply, resetStores, signedIn } from "../test/fakeApi";

const SUMMARY = "GET /moderation/summary/";
const OPEN = "GET /moderation/reports/?status=open";
const ALL = "GET /moderation/reports/?status=all";
const DETAIL = "GET /moderation/reports/3/";

const row = (over: Partial<ReportRow> = {}): ReportRow => ({
  id: 3,
  reason: "spam",
  reason_label: "Spam or advertising",
  details: "buy now",
  status: "open",
  created_at: "2026-12-06T10:00:00Z",
  reporter: "reporter@example.com",
  resolved_at: null,
  resolved_by: null,
  resolution_note: "",
  deck: {
    id: 1,
    title: "Spanish",
    owner: "owner@example.com",
    is_public: true,
    sharing_locked: false,
    card_count: 2,
  },
  ...over,
});
const detail = (over: Partial<ReportDetail> = {}): ReportDetail => ({
  ...row(),
  cards: [
    { front: "hello", back: "hola", hint: "" },
    { front: "<b>x</b>", back: "y", hint: "" },
  ],
  other_open_reports: 1,
  ...over,
});

function serve(routes: Parameters<typeof fakeApi>[0] = {}) {
  return fakeApi({
    [SUMMARY]: () => reply(200, { users: 5, admins: 1 }),
    [OPEN]: () => reply(200, { total: 1, reports: [row()] }),
    [DETAIL]: () => reply(200, detail()),
    ...routes,
  });
}

function renderAt() {
  render(
    <MemoryRouter initialEntries={["/moderation"]}>
      <AppRoutes />
      <ToastRegion />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  resetStores();
  signedIn("a1", ADMIN);
});
afterEach(() => vi.unstubAllGlobals());

describe("the moderation queue", () => {
  it("lists open reports and opens one with the deck's cards", async () => {
    serve();
    const user = renderAt();

    expect(await screen.findByRole("rowheader", { name: "Spanish" })).toBeInTheDocument();
    expect(screen.getByRole("table")).toHaveTextContent("1 report");
    await user.click(screen.getByRole("button", { name: "Review report on Spanish" }));

    const panel = await screen.findByRole("region", { name: /Report on “Spanish”/ });
    expect(within(panel).getByText("owner@example.com")).toBeInTheDocument();
    expect(within(panel).getByText("buy now")).toBeInTheDocument();
    expect(within(panel).getByText("1 more open on this deck")).toBeInTheDocument();
    expect(within(panel).getByText("<b>x</b> → y")).toBeInTheDocument(); // text, not markup
  });

  it("dismisses a report with an optional note, then refreshes the list", async () => {
    const api = serve({
      "POST /moderation/reports/3/dismiss/": () => reply(200, row({ status: "dismissed" })),
      [OPEN]: [
        () => reply(200, { total: 1, reports: [row()] }),
        () => reply(200, { total: 0, reports: [] }),
      ],
    });
    const user = renderAt();
    await user.click(await screen.findByRole("button", { name: "Review report on Spanish" }));
    await user.click(await screen.findByRole("button", { name: "Dismiss report" }));

    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Note/), "Looks fine");
    await user.click(within(dialog).getByRole("button", { name: "Dismiss" }));

    expect(await screen.findByText(/No open reports/)).toBeInTheDocument();
    expect(api.calls.find((c) => c.route.startsWith("POST"))!.body).toEqual({ note: "Looks fine" });
    expect(screen.getByText("Report dismissed.")).toBeInTheDocument();
  });

  it("unpublishes a deck with a note for the owner", async () => {
    const api = serve({
      "POST /moderation/reports/3/unpublish/": () => reply(200, row({ status: "actioned" })),
      [OPEN]: [
        () => reply(200, { total: 1, reports: [row()] }),
        () => reply(200, { total: 0, reports: [] }),
      ],
    });
    const user = renderAt();
    await user.click(await screen.findByRole("button", { name: "Review report on Spanish" }));
    await user.click(await screen.findByRole("button", { name: "Unpublish deck" }));

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/public link stops working at once/);
    await user.type(within(dialog).getByLabelText(/Note for the deck's owner/), "  Spam.  ");
    await user.click(within(dialog).getByRole("button", { name: "Unpublish" }));

    expect(await screen.findByText("Deck unpublished. The owner was told.")).toBeInTheDocument();
    expect(api.calls.find((c) => c.route.startsWith("POST"))!.body).toEqual({ note: "Spam." });
  });

  it("shows the server's complaint when the note is missing and keeps the dialog open", async () => {
    serve({
      "POST /moderation/reports/3/unpublish/": () => failure(400, "invalid", { note: ["x"] }),
    });
    const user = renderAt();
    await user.click(await screen.findByRole("button", { name: "Review report on Spanish" }));
    await user.click(await screen.findByRole("button", { name: "Unpublish deck" }));

    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Unpublish" }));

    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toBeInTheDocument();
  });

  it("handles a report someone else already dealt with", async () => {
    serve({
      "POST /moderation/reports/3/dismiss/": () => failure(409, "already_resolved"),
    });
    const user = renderAt();
    await user.click(await screen.findByRole("button", { name: "Review report on Spanish" }));
    await user.click(await screen.findByRole("button", { name: "Dismiss report" }));

    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Dismiss" }));

    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toBeInTheDocument();
  });

  it("offers to allow sharing again on a locked deck and has no actions on a settled report", async () => {
    const settled = row({
      status: "actioned",
      resolved_by: "admin@example.com",
      resolution_note: "Spam.",
      deck: { ...row().deck, is_public: false, sharing_locked: true },
    });
    const api = serve({
      [OPEN]: () => reply(200, { total: 1, reports: [settled] }),
      [DETAIL]: () => reply(200, detail({ ...settled, other_open_reports: 0 })),
      "POST /moderation/reports/3/restore/": () =>
        reply(200, { ...settled, deck: { ...settled.deck, sharing_locked: false } }),
    });
    const user = renderAt();
    await user.click(await screen.findByRole("button", { name: "Review report on Spanish" }));

    expect(await screen.findByText("admin@example.com")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dismiss report" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Unpublish deck" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Allow sharing again" }));

    expect(await screen.findByText("The owner can share the deck again.")).toBeInTheDocument();
    expect(api.count("POST /moderation/reports/3/restore/")).toBe(1);
  });

  it("switches between open, resolved and all reports", async () => {
    const api = serve({ [ALL]: () => reply(200, { total: 0, reports: [] }) });
    const user = renderAt();
    await screen.findByRole("rowheader", { name: "Spanish" });

    await user.selectOptions(screen.getByLabelText("Show"), "All");

    expect(await screen.findByText("No reports to show.")).toBeInTheDocument();
    expect(api.count(ALL)).toBe(1);
  });

  it("shows a skeleton and an error with retry", async () => {
    serve({ [OPEN]: [() => failure(500, "server_error"), () => reply(200, { total: 0, reports: [] })] });
    const user = renderAt();

    const alert = await screen.findByRole("alert");
    expect(alert).toBeInTheDocument();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByText(/No open reports/)).toBeInTheDocument();
  });
});
