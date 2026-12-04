import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppRoutes } from "../App";
import { ToastRegion } from "../components/ui/ToastRegion";
import {
  ALICE,
  deferred,
  failure,
  fakeApi,
  reply,
  resetStores,
  session,
  signedIn,
  signedOutVisitor,
} from "../test/fakeApi";
import { EXPIRED_MESSAGE, useAuthStore } from "../stores/authStore";

const ME = "GET /me/";
const LOGIN = "POST /auth/login/";
const REGISTER = "POST /auth/register/";

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <ToastRegion />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const heading = (name: RegExp) => screen.findByRole("heading", { level: 1, name });
const email = () => screen.getByLabelText("Email");
const password = () => screen.getByLabelText("Password");
const submit = (name: string) => screen.getByRole("button", { name });

beforeEach(resetStores);
afterEach(() => vi.unstubAllGlobals());

describe("protected routes", () => {
  it("waits for the session check instead of flashing the login page", () => {
    renderAt("/account");
    expect(screen.getByRole("status")).toHaveTextContent(/checking your session/i);
    expect(screen.queryByRole("heading", { name: /log in/i })).not.toBeInTheDocument();
  });

  it("sends visitors to login, then back to the page they wanted", async () => {
    signedOutVisitor();
    fakeApi({ [LOGIN]: () => reply(200, session("a1")), [ME]: () => reply(200, ALICE) });
    const user = renderAt("/account");
    expect(await heading(/log in/i)).toBeInTheDocument();
    await user.type(email(), ALICE.email);
    await user.type(password(), "correct-horse-battery");
    await user.click(submit("Log in"));
    expect(await heading(/your account/i)).toBeInTheDocument();
    expect(await screen.findByText(ALICE.email)).toBeInTheDocument();
  });

  it("offers a retry when the session can't be checked", async () => {
    useAuthStore.setState({ status: "unavailable" });
    fakeApi({
      "POST /auth/refresh/": () => reply(200, session("a1")),
      [ME]: () => reply(200, ALICE),
    });
    const user = renderAt("/account");
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText(ALICE.email)).toBeInTheDocument();
  });

  it("redirects to login with a message when the session expires", async () => {
    signedIn("old");
    fakeApi({
      [ME]: () => failure(401, "token_not_valid"),
      "POST /auth/refresh/": () => failure(401, "session_expired"),
    });
    renderAt("/account");
    expect(await heading(/log in/i)).toBeInTheDocument();
    expect(screen.getByText(EXPIRED_MESSAGE)).toBeInTheDocument();
  });

  it("explains why when the saved session is rejected on page load", async () => {
    fakeApi({ "POST /auth/refresh/": () => failure(401, "session_expired") });
    renderAt("/account");
    await act(() => useAuthStore.getState().restore());
    expect(await heading(/log in/i)).toBeInTheDocument();
    expect(screen.getByText(EXPIRED_MESSAGE)).toBeInTheDocument();
  });

  it("shows a loading state, then a retryable error", async () => {
    signedIn();
    fakeApi({ [ME]: [() => reply(500), () => reply(200, ALICE)] });
    const user = renderAt("/account");
    expect(screen.getByText(/loading your account/i)).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent(/our side/i);
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText(ALICE.email)).toBeInTheDocument();
  });

  it("never leaves the page loading if the API keeps refusing a fresh token", async () => {
    signedIn("old");
    fakeApi({
      [ME]: () => failure(401, "token_not_valid"),
      "POST /auth/refresh/": () => reply(200, session("new")),
    });
    renderAt("/account");
    expect(await screen.findByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("keeps signed-in users away from the login page", async () => {
    signedIn();
    fakeApi({ [ME]: () => reply(200, ALICE) });
    renderAt("/login");
    expect(await heading(/your account/i)).toBeInTheDocument();
  });
});

describe("navigation", () => {
  it("shows the right links for visitors", () => {
    signedOutVisitor();
    renderAt("/");
    expect(screen.getByRole("link", { name: "Sign up" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Log out" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Account" })).not.toBeInTheDocument();
  });

  it("logs out to the login page, and the next login starts fresh", async () => {
    signedIn();
    fakeApi({
      [ME]: () => reply(200, ALICE),
      "POST /auth/logout/": () => reply(204),
    });
    const user = renderAt("/account");
    await user.click(screen.getByRole("button", { name: "Log out" }));
    expect(await heading(/log in/i)).toBeInTheDocument();
    expect(screen.getByText("You've logged out.")).toBeInTheDocument();
    expect(useAuthStore.getState().signedOut).toBe(true);
  });

  it("says so when logging out fails", async () => {
    signedIn();
    fakeApi({ "POST /auth/logout/": () => reply(500) });
    const user = renderAt("/");
    await user.click(screen.getByRole("button", { name: "Log out" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/still logged in/i);
    expect(screen.getByRole("button", { name: "Log out" })).toBeEnabled();
  });
});

describe("login form", () => {
  beforeEach(signedOutVisitor);

  it("shows inline errors, focuses the first one and calls nothing", async () => {
    const server = fakeApi({});
    const user = renderAt("/login");
    await user.click(submit("Log in"));
    expect(email()).toHaveAccessibleDescription("Enter your email address.");
    expect(password()).toHaveAccessibleDescription("Enter your password.");
    expect(email()).toHaveAttribute("aria-invalid", "true");
    expect(email()).toHaveFocus();
    await user.type(email(), "a");
    expect(email()).not.toHaveAttribute("aria-invalid");
    expect(server.calls).toHaveLength(0);
  });

  it("announces wrong credentials", async () => {
    fakeApi({ [LOGIN]: () => failure(401, "invalid_credentials") });
    const user = renderAt("/login");
    await user.type(email(), ALICE.email);
    await user.type(password(), "wrong");
    await user.click(submit("Log in"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/email or password isn't right/i);
    expect(alert).toHaveFocus();
    expect(password()).toHaveValue("wrong");
  });

  it("explains rate limiting", async () => {
    fakeApi({ [LOGIN]: () => failure(429, "throttled") });
    const user = renderAt("/login");
    await user.type(email(), ALICE.email);
    await user.type(password(), "wrong");
    await user.click(submit("Log in"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/too quickly/i);
  });

  it("can't be submitted twice while waiting", async () => {
    const slow = deferred();
    const server = fakeApi({ [LOGIN]: slow.handler, [ME]: () => reply(200, ALICE) });
    const user = renderAt("/login");
    await user.type(email(), ALICE.email);
    await user.type(password(), "pw{Enter}");
    expect(screen.getByRole("button", { name: /log in/i })).toBeDisabled();
    await user.type(password(), "{Enter}");
    expect(server.count(LOGIN)).toBe(1);
    slow.release(reply(200, session("a1")));
    expect(await heading(/your account/i)).toBeInTheDocument();
  });

  it("lets the user reveal the password", async () => {
    const user = renderAt("/login");
    expect(password()).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password()).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password()).toHaveAttribute("type", "password");
  });
});

describe("register form", () => {
  beforeEach(signedOutVisitor);

  async function fill(user: ReturnType<typeof userEvent.setup>, pw: string, confirm = pw) {
    await user.type(email(), "  new@example.com ");
    await user.type(password(), pw);
    await user.type(screen.getByLabelText("Confirm password"), confirm);
    await user.click(submit("Sign up"));
  }

  it("checks length and matching before calling the API", async () => {
    const server = fakeApi({});
    const user = renderAt("/register");
    await fill(user, "short", "different");
    expect(password()).toHaveAccessibleDescription(/use at least 10 characters\./i);
    expect(screen.getByLabelText("Confirm password")).toHaveAccessibleDescription(/don't match/i);
    expect(password()).toHaveFocus();
    expect(server.calls).toHaveLength(0);
  });

  it("shows the server's field errors inline", async () => {
    fakeApi({
      [REGISTER]: () =>
        failure(400, "invalid", {
          email: ["An account with this email already exists."],
          password: ["This password is too common."],
        }),
    });
    const user = renderAt("/register");
    await fill(user, "password1234");
    expect(await screen.findByText(/already exists/i)).toBeInTheDocument();
    expect(password()).toHaveAccessibleDescription(/too common/i);
    expect(email()).toHaveFocus();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("creates the account and sends the email, password and the browser's timezone", async () => {
    const server = fakeApi({
      [REGISTER]: () => reply(201, session("a1")),
      [ME]: () => reply(200, ALICE),
    });
    const user = renderAt("/register");
    await fill(user, "correct-horse-battery");
    expect(await heading(/your account/i)).toBeInTheDocument();
    expect(server.calls[0].body).toEqual({
      email: "new@example.com",
      password: "correct-horse-battery",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  });
});
