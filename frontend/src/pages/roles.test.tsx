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
    fakeApi({ [SUMMARY]: totals });
    renderAt("/moderation");
    expect(navLink()).toBeInTheDocument();
    expect(screen.getByText(/loading account totals/i)).toBeInTheDocument();
    expect(await screen.findByText("12")).toBeInTheDocument();
    expect(screen.getByText(/nothing to review yet/i)).toBeInTheDocument();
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
    fakeApi({ [SUMMARY]: [() => failure(403, "permission_denied"), totals] });
    const user = renderAt("/moderation");
    expect(await screen.findByRole("alert")).toHaveTextContent(/don't have permission/i);
    expect(screen.queryByText(/nothing to review yet/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("12")).toBeInTheDocument();
  });
});
