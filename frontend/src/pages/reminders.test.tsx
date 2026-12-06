import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppRoutes } from "../App";
import { ToastRegion } from "../components/ui/ToastRegion";
import { hourFromLabel, hourLabel } from "../lib/accountRules";
import {
  ALICE,
  failure,
  fakeApi,
  reply,
  resetStores,
  signedIn,
  signedOutVisitor,
} from "../test/fakeApi";

vi.mock("../lib/timezone", async (original) => ({
  ...(await original<typeof import("../lib/timezone")>()),
  deviceTimezone: () => "Asia/Tokyo",
}));

const ME = "GET /me/";
const SAVE = "PATCH /me/";
const UNSUBSCRIBE = "POST /reminders/unsubscribe/";

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
      <ToastRegion />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  resetStores();
});
afterEach(() => vi.unstubAllGlobals());

describe("hour labels", () => {
  it.each([
    [0, "12:00 AM"],
    [7, "7:00 AM"],
    [12, "12:00 PM"],
    [18, "6:00 PM"],
    [23, "11:00 PM"],
  ])("%s is %s, both ways", (hour, label) => {
    expect(hourLabel(hour)).toBe(label);
    expect(hourFromLabel(label)).toBe(hour);
  });
  it("falls back to the default for an unknown label", () => {
    expect(hourFromLabel("teatime")).toBe(18);
  });
});

describe("reminder settings", () => {
  beforeEach(() => signedIn());

  it("are off to begin with, with no hour to choose", async () => {
    fakeApi({ [ME]: () => reply(200, ALICE) });
    renderAt("/account");

    const box = await screen.findByRole("checkbox", { name: "Email me a daily reminder" });
    expect(box).not.toBeChecked();
    expect(screen.queryByLabelText("Remind me at")).not.toBeInTheDocument();
  });

  it("opt in, choose an hour, and save", async () => {
    const api = fakeApi({
      [ME]: () => reply(200, ALICE),
      [SAVE]: () => reply(200, { ...ALICE, reminder_enabled: true, reminder_hour: 7 }),
    });
    const user = renderAt("/account");

    await user.click(await screen.findByRole("checkbox", { name: "Email me a daily reminder" }));
    const hour = screen.getByLabelText("Remind me at");
    expect(hour).toHaveValue("6:00 PM");
    expect(screen.getByText("In your timezone (UTC).")).toBeInTheDocument();
    await user.selectOptions(hour, "7:00 AM");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(api.count(SAVE)).toBe(1));
    expect(api.calls.find((c) => c.route === SAVE)?.body).toEqual({
      display_name: "",
      timezone: "UTC",
      daily_goal: 20,
      reminder_enabled: true,
      reminder_hour: 7,
    });
    expect(await screen.findByText("Settings saved.")).toBeInTheDocument();
  });

  it("show what is saved, and can be turned off again", async () => {
    const on = { ...ALICE, reminder_enabled: true, reminder_hour: 21 };
    const api = fakeApi({
      [ME]: () => reply(200, on),
      [SAVE]: () => reply(200, { ...on, reminder_enabled: false }),
    });
    const user = renderAt("/account");

    const box = await screen.findByRole("checkbox", { name: "Email me a daily reminder" });
    expect(box).toBeChecked();
    expect(screen.getByLabelText("Remind me at")).toHaveValue("9:00 PM");

    await user.click(box);
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(api.count(SAVE)).toBe(1));
    expect(api.calls.find((c) => c.route === SAVE)?.body).toMatchObject({
      reminder_enabled: false,
      reminder_hour: 21,
    });
  });

  it("do not enable the save button until something changes", async () => {
    fakeApi({ [ME]: () => reply(200, ALICE) });
    const user = renderAt("/account");

    const save = await screen.findByRole("button", { name: "Save changes" });
    expect(save).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "Email me a daily reminder" }));
    expect(save).toBeEnabled();
  });

  it("explain when they are sent, in the hint read with the checkbox", async () => {
    fakeApi({ [ME]: () => reply(200, ALICE) });
    renderAt("/account");

    const box = await screen.findByRole("checkbox", { name: "Email me a daily reminder" });
    expect(box).toHaveAccessibleDescription(/only if you have cards waiting.*unsubscribe link/);
  });
});

describe("the unsubscribe page", () => {
  it("works without signing in, and does nothing until the button is pressed", async () => {
    signedOutVisitor();
    const api = fakeApi({ [UNSUBSCRIBE]: () => reply(200, { unsubscribed: true }) });
    const user = renderAt("/unsubscribe?token=abc%3Adef");

    expect(await screen.findByRole("heading", { name: "Unsubscribe from reminders" })).toBeInTheDocument();
    expect(api.count(UNSUBSCRIBE)).toBe(0); // opening the link changes nothing

    await user.click(screen.getByRole("button", { name: "Unsubscribe" }));

    expect(await screen.findByRole("heading", { name: "You're unsubscribed" })).toBeInTheDocument();
    expect(api.calls.find((c) => c.route === UNSUBSCRIBE)?.body).toEqual({ token: "abc:def" });
    expect(screen.getByRole("link", { name: "account settings" })).toHaveAttribute("href", "/account");
  });

  it("says plainly when the link is no good, and lets the person try again", async () => {
    signedOutVisitor();
    const api = fakeApi({
      [UNSUBSCRIBE]: [
        () => failure(400, "validation_error", { token: ["This unsubscribe link is not valid."] }),
        () => reply(200, { unsubscribed: true }),
      ],
    });
    const user = renderAt("/unsubscribe?token=bad");

    await user.click(await screen.findByRole("button", { name: "Unsubscribe" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Unsubscribe" }));
    expect(await screen.findByRole("heading", { name: "You're unsubscribed" })).toBeInTheDocument();
    expect(api.count(UNSUBSCRIBE)).toBe(2);
  });

  it("explains a link with no token instead of showing a button that cannot work", async () => {
    signedOutVisitor();
    const api = fakeApi({});
    renderAt("/unsubscribe");

    expect(await screen.findByRole("alert")).toHaveTextContent("This link is incomplete");
    expect(screen.queryByRole("button", { name: "Unsubscribe" })).not.toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});
