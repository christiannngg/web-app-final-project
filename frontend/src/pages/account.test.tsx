import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppRoutes } from "../App";
import { ToastRegion } from "../components/ui/ToastRegion";
import { useAuthStore } from "../stores/authStore";
import {
  ALICE,
  failure,
  fakeApi,
  pictureReply,
  reply,
  resetStores,
  session,
  signedIn,
  toastMessages,
} from "../test/fakeApi";

vi.mock("../lib/timezone", async (original) => ({
  ...(await original<typeof import("../lib/timezone")>()),
  deviceTimezone: () => "Asia/Tokyo",
}));

const ME = "GET /me/";
const SAVE = "PATCH /me/";
const UPLOAD = "PUT /me/avatar/";
const REMOVE = "DELETE /me/avatar/";
const PICTURE = "GET /me/avatar/?v=1";
const PASSWORD = "POST /me/password/";

const WITH_PICTURE = {
  ...ALICE,
  avatar_url: "/api/me/avatar/?v=1",
  avatar_alt: "Profile picture of alice",
};
const png = (name = "me.png", type = "image/png", bytes = 1000) =>
  new File([new Uint8Array(bytes)], name, { type });

function renderAccount(options: Parameters<typeof userEvent.setup>[0] = {}) {
  render(
    <MemoryRouter initialEntries={["/account"]}>
      <AppRoutes />
      <ToastRegion />
    </MemoryRouter>,
  );
  return userEvent.setup(options);
}

const name = () => screen.getByLabelText("Display name");
const goal = () => screen.getByLabelText("Daily goal");
const zone = () => screen.getByLabelText("Timezone");
const saveButton = () => screen.getByRole("button", { name: "Save changes" });
const fileInput = () => screen.getByLabelText("Profile picture file");
const ready = () => screen.findByRole("form", { name: "Profile settings" });

beforeEach(() => {
  resetStores();
  signedIn("a1", ALICE);
});
afterEach(() => vi.unstubAllGlobals());

describe("profile settings", () => {
  it("shows the current values, with email as plain text", async () => {
    fakeApi({ [ME]: () => reply(200, { ...ALICE, display_name: "Ana", daily_goal: 35 }) });
    renderAccount();
    await ready();

    expect(name()).toHaveValue("Ana");
    expect(goal()).toHaveValue(35);
    expect(zone()).toHaveValue("UTC");
    expect(screen.getByText(ALICE.email)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /email/i })).not.toBeInTheDocument();
    expect(saveButton()).toBeDisabled(); // nothing to save yet
  });

  it("saves changes, confirms with a toast and updates the app's copy of the user", async () => {
    const saved = { ...ALICE, display_name: "Ana", timezone: "Europe/Paris", daily_goal: 35 };
    const server = fakeApi({ [ME]: () => reply(200, ALICE), [SAVE]: () => reply(200, saved) });
    const user = renderAccount();
    await ready();

    await user.type(name(), "  Ana ");
    await user.selectOptions(zone(), "Europe/Paris");
    await user.clear(goal());
    await user.type(goal(), "35");
    await user.click(saveButton());

    await waitFor(() => expect(toastMessages()).toContain("Settings saved."));
    expect(server.calls.find((c) => c.route === SAVE)?.body).toEqual({
      display_name: "Ana",
      timezone: "Europe/Paris",
      daily_goal: 35,
      reminder_enabled: false,
      reminder_hour: 18,
    });
    expect(useAuthStore.getState().user).toEqual(saved);
    expect(saveButton()).toBeDisabled();
  });

  it("offers the device's timezone and uses it when chosen", async () => {
    fakeApi({ [ME]: () => reply(200, ALICE) });
    const user = renderAccount();
    await ready();

    await user.click(
      screen.getByRole("button", { name: /use this device's timezone \(Asia\/Tokyo\)/i }),
    );

    expect(zone()).toHaveValue("Asia/Tokyo");
    expect(
      screen.queryByRole("button", { name: /use this device's timezone/i }),
    ).not.toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
  });

  it.each([
    ["", /enter how many cards/i],
    ["0", /whole number from 1 to 500/i],
    ["501", /whole number from 1 to 500/i],
    ["2.5", /whole number from 1 to 500/i],
  ])("refuses a daily goal of %j without calling the API", async (value, message) => {
    const server = fakeApi({ [ME]: () => reply(200, ALICE) });
    const user = renderAccount();
    await ready();

    await user.clear(goal());
    if (value) await user.type(goal(), value);
    await user.click(saveButton());

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(goal()).toHaveFocus();
    expect(goal()).toHaveAttribute("aria-invalid", "true");
    expect(server.count(SAVE)).toBe(0);
  });

  it("limits the display name to 50 characters", async () => {
    fakeApi({ [ME]: () => reply(200, ALICE) });
    const user = renderAccount();
    await ready();

    await user.type(name(), "x".repeat(60));

    expect(name()).toHaveValue("x".repeat(50));
  });

  it("shows the server's complaint next to the field it is about", async () => {
    fakeApi({
      [ME]: () => reply(200, ALICE),
      [SAVE]: () =>
        failure(400, "validation_error", { timezone: ["Choose a timezone from the list."] }),
    });
    const user = renderAccount();
    await ready();

    await user.type(name(), "Ana");
    await user.click(saveButton());

    expect(await screen.findByText("Choose a timezone from the list.")).toBeInTheDocument();
    expect(zone()).toHaveAttribute("aria-invalid", "true");
    expect(name()).toHaveValue("Ana"); // nothing typed is lost
  });

  it("explains a server failure and lets the person try again", async () => {
    const server = fakeApi({
      [ME]: () => reply(200, ALICE),
      [SAVE]: [() => failure(500, "error"), () => reply(200, { ...ALICE, display_name: "Ana" })],
    });
    const user = renderAccount();
    await ready();
    await user.type(name(), "Ana");

    await user.click(saveButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(/something went wrong on our side/i);
    expect(name()).toHaveValue("Ana");

    await user.click(saveButton());
    await waitFor(() => expect(toastMessages()).toContain("Settings saved."));
    expect(server.count(SAVE)).toBe(2);
  });

  it("reports a network failure plainly", async () => {
    fakeApi({
      [ME]: () => reply(200, ALICE),
      [SAVE]: () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const user = renderAccount();
    await ready();
    await user.type(name(), "Ana");
    await user.click(saveButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't reach the server/i);
  });
});

describe("profile picture", () => {
  it("shows the person's initial until they add a picture", async () => {
    fakeApi({ [ME]: () => reply(200, ALICE) });
    renderAccount();
    await ready();

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a picture" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove picture" })).not.toBeInTheDocument();
  });

  it("fetches an existing picture with the access token and describes it", async () => {
    const server = fakeApi({
      [ME]: () => reply(200, WITH_PICTURE),
      [PICTURE]: () => pictureReply(),
    });
    renderAccount();
    await ready();

    const image = await screen.findByRole("img", { name: "Profile picture of alice" });
    expect(image).toHaveAttribute("src", expect.stringMatching(/^blob:/));
    expect(server.calls.find((c) => c.route === PICTURE)?.headers.Authorization).toBe("Bearer a1");
  });

  it("falls back to the initial when the picture can't be loaded", async () => {
    fakeApi({ [ME]: () => reply(200, WITH_PICTURE), [PICTURE]: () => failure(500, "error") });
    renderAccount();
    await ready();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Change picture" })).toBeInTheDocument(),
    );
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("uploads the chosen file as multipart form data", async () => {
    const server = fakeApi({
      [ME]: () => reply(200, ALICE),
      [UPLOAD]: () => reply(200, WITH_PICTURE),
      [PICTURE]: () => pictureReply(),
    });
    const user = renderAccount();
    await ready();

    await user.upload(fileInput(), png());

    expect(
      await screen.findByRole("img", { name: "Profile picture of alice" }),
    ).toBeInTheDocument();
    expect(toastMessages()).toContain("Picture updated.");
    const sent = server.calls.find((c) => c.route === UPLOAD)!;
    expect(sent.body).toBeInstanceOf(FormData);
    expect((sent.body as FormData).get("avatar")).toBeInstanceOf(File);
    // The browser must add the multipart boundary itself.
    expect(sent.headers).not.toHaveProperty("Content-Type");
    expect(screen.getByRole("button", { name: "Change picture" })).toBeInTheDocument();
    expect(useAuthStore.getState().user?.avatar_url).toBe(WITH_PICTURE.avatar_url);
  });

  it.each([
    ["a text file", () => png("notes.txt", "text/plain"), /JPEG, PNG or WebP/],
    ["a GIF", () => png("fun.gif", "image/gif"), /JPEG, PNG or WebP/],
    [
      "a picture over 2 MB",
      () => png("big.png", "image/png", 2 * 1024 * 1024 + 1),
      /larger than 2 MB/,
    ],
  ])("turns away %s before uploading it", async (_label, makeFile, message) => {
    const server = fakeApi({ [ME]: () => reply(200, ALICE) });
    const user = renderAccount({ applyAccept: false });
    await ready();

    await user.upload(fileInput(), makeFile());

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(server.count(UPLOAD)).toBe(0);
  });

  it("shows the server's reason when it refuses a picture", async () => {
    fakeApi({
      [ME]: () => reply(200, ALICE),
      [UPLOAD]: () =>
        failure(400, "validation_error", {
          avatar: ["We couldn't read that picture. Try a different file."],
        }),
    });
    const user = renderAccount();
    await ready();

    await user.upload(fileInput(), png());

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't read that picture/i);
    expect(toastMessages()).toEqual([]);
  });

  it("removes the picture", async () => {
    const server = fakeApi({
      [ME]: () => reply(200, WITH_PICTURE),
      [PICTURE]: () => pictureReply(),
      [REMOVE]: () => reply(200, ALICE),
    });
    const user = renderAccount();
    await screen.findByRole("img", { name: "Profile picture of alice" });

    await user.click(screen.getByRole("button", { name: "Remove picture" }));

    await waitFor(() => expect(screen.queryByRole("img")).not.toBeInTheDocument());
    expect(server.count(REMOVE)).toBe(1);
    expect(toastMessages()).toContain("Picture removed.");
    expect(screen.getByRole("button", { name: "Add a picture" })).toBeInTheDocument();
  });
});

describe("changing the password", () => {
  const form = () => screen.getByRole("form", { name: "Change password" });
  const field = (label: string) => within(form()).getByLabelText(label);
  async function fill(
    user: ReturnType<typeof userEvent.setup>,
    current: string,
    next: string,
    again = next,
  ) {
    if (current) await user.type(field("Current password"), current);
    await user.type(field("New password"), next);
    await user.type(field("Confirm new password"), again);
    await user.click(within(form()).getByRole("button", { name: "Change password" }));
  }

  it("changes it, keeps this device signed in on the new session and clears the form", async () => {
    const server = fakeApi({
      [ME]: () => reply(200, ALICE),
      [PASSWORD]: () => reply(200, session("a2")),
    });
    const user = renderAccount();
    await ready();

    await fill(user, "old-password-123", "new-password-456");

    await waitFor(() =>
      expect(toastMessages()).toEqual([
        "Password changed. Your other devices have been logged out.",
      ]),
    );
    expect(server.calls.find((c) => c.route === PASSWORD)?.body).toEqual({
      current_password: "old-password-123",
      new_password: "new-password-456",
    });
    expect(useAuthStore.getState()).toMatchObject({ status: "authenticated", accessToken: "a2" });
    expect(field("Current password")).toHaveValue("");
    expect(field("New password")).toHaveValue("");
  });

  it("says when the current password is wrong and keeps what was typed", async () => {
    fakeApi({
      [ME]: () => reply(200, ALICE),
      [PASSWORD]: () =>
        failure(400, "validation_error", {
          current_password: ["That isn't your current password."],
        }),
    });
    const user = renderAccount();
    await ready();

    await fill(user, "wrong-password-1", "new-password-456");

    expect(await screen.findByText("That isn't your current password.")).toBeInTheDocument();
    expect(field("Current password")).toHaveFocus();
    expect(field("New password")).toHaveValue("new-password-456");
    expect(useAuthStore.getState().accessToken).toBe("a1"); // still the old session
  });

  it("shows the server's rules for a weak new password", async () => {
    fakeApi({
      [ME]: () => reply(200, ALICE),
      [PASSWORD]: () =>
        failure(400, "validation_error", { new_password: ["This password is too common."] }),
    });
    const user = renderAccount();
    await ready();

    await fill(user, "old-password-123", "password1234");

    expect(await screen.findByText("This password is too common.")).toBeInTheDocument();
  });

  it.each([
    ["old-password-123", "short", "short", /use at least 10 characters/i],
    ["old-password-123", "new-password-456", "new-password-457", /passwords don't match/i],
    ["", "new-password-456", "new-password-456", /enter your current password/i],
  ])("checks %j / %j / %j before calling the API", async (current, next, again, message) => {
    const server = fakeApi({ [ME]: () => reply(200, ALICE) });
    const user = renderAccount();
    await ready();

    await fill(user, current, next, again);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(server.count(PASSWORD)).toBe(0);
  });

  it("explains a rate limit", async () => {
    fakeApi({ [ME]: () => reply(200, ALICE), [PASSWORD]: () => failure(429, "throttled") });
    const user = renderAccount();
    await ready();

    await fill(user, "old-password-123", "new-password-456");

    expect(await screen.findByRole("alert")).toHaveTextContent(/too quickly/i);
  });
});
