import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppRoutes } from "../App";
import {
  ADMIN,
  ALICE,
  failure,
  fakeApi,
  reply,
  resetStores,
  signedIn,
  signedOutVisitor,
} from "../test/fakeApi";

const SUMMARY = "GET /moderation/summary/";
const QUEUE = "GET /moderation/reports/?status=open";
const noReports = () => reply(200, { total: 0, reports: [] });
const totals = () => reply(200, { users: 12, admins: 2 });

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const heading = (name: RegExp) => screen.findByRole("heading", { level: 1, name });
const navLink = () => screen.queryByRole("link", { name: "Moderation" });

beforeEach(resetStores);
afterEach(() => vi.unstubAllGlobals());

describe("the admin role", () => {
  it("shows admins the link, the empty state and the totals", async () => {
    signedIn("a1", ADMIN);
    fakeApi({ [SUMMARY]: totals, [QUEUE]: noReports });
    renderAt("/moderation");
    expect(navLink()).toBeInTheDocument();
    expect(screen.getByText(/loading account totals/i)).toBeInTheDocument();
    expect(await screen.findByText("12")).toBeInTheDocument();
    expect(screen.getByText(/no open reports/i)).toBeInTheDocument();
  });

  it("hides the page from learners without calling the API", async () => {
    signedIn("a1", ALICE);
    const server = fakeApi({});
    renderAt("/moderation");
    expect(await heading(/don't have access/i)).toBeInTheDocument();
    expect(navLink()).not.toBeInTheDocument();
    expect(server.calls).toHaveLength(0);
  });

  it("asks visitors to log in", async () => {
    signedOutVisitor();
    renderAt("/moderation");
    expect(await heading(/log in/i)).toBeInTheDocument();
    expect(navLink()).not.toBeInTheDocument();
  });

  it("trusts the API if the role was removed after logging in", async () => {
    signedIn("a1", ADMIN);
    fakeApi({
      [SUMMARY]: [() => failure(403, "permission_denied"), totals],
      [QUEUE]: [() => failure(403, "permission_denied"), noReports],
    });
    const user = renderAt("/moderation");
    const alerts = await screen.findAllByRole("alert");
    expect(alerts[0]).toHaveTextContent(/don't have permission/i);
    expect(screen.queryByText(/no open reports/i)).not.toBeInTheDocument();
    for (const button of screen.getAllByRole("button", { name: /try again/i })) {
      await user.click(button);
    }
    expect(await screen.findByText("12")).toBeInTheDocument();
    expect(await screen.findByText(/no open reports/i)).toBeInTheDocument();
  });
});
