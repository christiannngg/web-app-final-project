import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StatsDay, StudyStats } from "../api";
import { AppRoutes } from "../App";
import { failure, fakeApi, reply, resetStores, signedIn } from "../test/fakeApi";

const STATS = "GET /study/stats/";

function stats(over: Partial<StudyStats> = {}, days = 30): StudyStats {
  const series: StatsDay[] = Array.from({ length: days }, (_, i) => ({
    date: new Date(Date.UTC(2026, 11, 7 - (days - 1 - i))).toISOString().slice(0, 10),
    reviews: 0,
    correct: 0,
  }));
  series[days - 1] = { ...series[days - 1], reviews: 12, correct: 9 };
  series[days - 2] = { ...series[days - 2], reviews: 20, correct: 15 };
  return {
    timezone: "UTC",
    today: "2026-12-07",
    days: series,
    window: { days, reviews: 32, correct: 24, accuracy: 0.75, days_studied: 2 },
    all_time: { reviews: 100, correct: 80, accuracy: 0.8, days_studied: 6 },
    streak: { current: 2, longest: 4, studied_today: true },
    maturity: { new: 10, learning: 6, mature: 4, total: 20 },
    goal: { daily_goal: 20, reviewed_today: 12, met: false },
    has_reviews: true,
    ...over,
  };
}

const NEW_PERSON = stats({
  days: stats().days.map((d) => ({ ...d, reviews: 0, correct: 0 })),
  window: { days: 30, reviews: 0, correct: 0, accuracy: null, days_studied: 0 },
  all_time: { reviews: 0, correct: 0, accuracy: null, days_studied: 0 },
  streak: { current: 0, longest: 0, studied_today: false },
  maturity: { new: 0, learning: 0, mature: 0, total: 0 },
  goal: { daily_goal: 20, reviewed_today: 0, met: false },
  has_reviews: false,
});

function renderAt(path = "/progress") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  resetStores();
  signedIn();
});
afterEach(() => vi.unstubAllGlobals());

describe("the progress page", () => {
  it("shows a skeleton while the numbers load", async () => {
    fakeApi({ [STATS]: () => new Promise<Response>(() => {}) });
    renderAt();

    expect(await screen.findByRole("status", { name: "" })).toHaveTextContent("Loading your progress");
    expect(screen.getByRole("heading", { name: "Progress" })).toBeInTheDocument();
  });

  it("shows the real numbers: streaks, accuracy, all-time totals", async () => {
    fakeApi({ [STATS + "?days=30"]: () => reply(200, stats()) });
    renderAt();

    const tiles = await screen.findByRole("list", { name: "Summary" });
    expect(within(tiles).getByText("Current streak").nextElementSibling).toHaveTextContent("2 days");
    expect(within(tiles).getByText("Longest streak").nextElementSibling).toHaveTextContent("4 days");
    expect(within(tiles).getByText("Accuracy, last 30 days").nextElementSibling).toHaveTextContent("75%");
    expect(within(tiles).getByText("100 reviews")).toBeInTheDocument();
    expect(within(tiles).getByText(/6 days studied · 80% accuracy/)).toBeInTheDocument();
  });

  it("describes both charts in words for screen readers", async () => {
    fakeApi({ [STATS + "?days=30"]: () => reply(200, stats()) });
    renderAt();

    const reviews = await screen.findByRole("img", { name: /32 reviews in the last 30 days/ });
    expect(reviews).toHaveAccessibleName(/75% were Good or Easy\. Busiest day: Dec 6 with 20 reviews\./);
    expect(
      screen.getByRole("img", { name: "20 cards: 10 new, 6 learning, 4 mature." }),
    ).toBeInTheDocument();
  });

  it("does not rely on colour alone: the bars and legend use a pattern as well", async () => {
    fakeApi({ [STATS + "?days=30"]: () => reply(200, stats()) });
    renderAt();

    const chart = await screen.findByRole("img", { name: /32 reviews/ });
    expect(chart.querySelector("pattern")).not.toBeNull();
    expect(chart.querySelectorAll('rect[fill^="url(#"]').length).toBeGreaterThan(0);
    const key = screen.getByRole("list", { name: "Chart key" });
    expect(within(key).getByText("Again or Hard")).toBeInTheDocument();
    expect(within(key).getByText("Good or Easy")).toBeInTheDocument();
    // The maturity bar has three patterns' worth of legend entries, each with its count in text.
    expect(screen.getByText(/New/).closest("li")).toHaveTextContent("10 cards");
  });

  it("offers the same numbers as a table", async () => {
    fakeApi({ [STATS + "?days=30"]: () => reply(200, stats()) });
    const user = renderAt();

    await user.click(await screen.findByText("Show the numbers as a table"));

    const table = screen.getByRole("table", { name: "Reviews each day" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(31); // header + 30 days
    expect(rows[1]).toHaveTextContent("Monday, Dec 7");
    expect(rows[1]).toHaveTextContent("12 reviews");
    expect(rows[1]).toHaveTextContent("9");
  });

  it("shows today's goal as a ring and in words", async () => {
    fakeApi({ [STATS + "?days=30"]: () => reply(200, stats()) });
    renderAt();

    const goal = await screen.findByRole("region", { name: "Today's goal" });
    expect(within(goal).getByRole("img", { name: "12 of 20 cards reviewed today." })).toBeInTheDocument();
    expect(within(goal).getByText("8 cards to go.")).toBeInTheDocument();
  });

  it("celebrates a met goal", async () => {
    const met = stats({ goal: { daily_goal: 10, reviewed_today: 14, met: true } });
    fakeApi({ [STATS + "?days=30"]: () => reply(200, met) });
    renderAt();

    const goal = await screen.findByRole("region", { name: "Today's goal" });
    expect(within(goal).getByText("Goal met. Well done.")).toBeInTheDocument();
    expect(within(goal).getByRole("img", { name: /Daily goal met: 14 cards reviewed today/ })).toBeInTheDocument();
  });

  it("changes the window and asks again", async () => {
    const api = fakeApi({
      [STATS + "?days=30"]: () => reply(200, stats()),
      [STATS + "?days=7"]: () => reply(200, stats({}, 7)),
    });
    const user = renderAt();
    await screen.findByRole("list", { name: "Summary" });

    await user.selectOptions(screen.getByLabelText("Show the last"), "7 days");

    expect(await screen.findByText("Accuracy, last 7 days")).toBeInTheDocument();
    expect(api.count(STATS + "?days=7")).toBe(1);
  });

  it("welcomes a new person instead of drawing empty charts", async () => {
    fakeApi({ [STATS + "?days=30"]: () => reply(200, NEW_PERSON) });
    renderAt();

    const empty = await screen.findByRole("region", { name: "No reviews yet" });
    expect(empty).toHaveTextContent("Nothing to chart yet");
    expect(within(empty).getByRole("link", { name: "Start studying" })).toHaveAttribute("href", "/study");
    expect(screen.queryByRole("img", { name: /reviews in the last/ })).not.toBeInTheDocument();
    // The goal is still worth showing.
    expect(screen.getByRole("img", { name: "0 of 20 cards reviewed today." })).toBeInTheDocument();
  });

  it("says what went wrong and tries again", async () => {
    const api = fakeApi({
      [STATS + "?days=30"]: [() => failure(500, "error"), () => reply(200, stats())],
    });
    const user = renderAt();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong on our side");
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("list", { name: "Summary" })).toBeInTheDocument();
    expect(api.count(STATS + "?days=30")).toBe(2);
  });

  it("is linked from the main navigation", async () => {
    fakeApi({ [STATS + "?days=30"]: () => reply(200, stats()) });
    renderAt();

    const nav = await screen.findByRole("navigation", { name: "Primary" });
    expect(within(nav).getByRole("link", { name: "Progress" })).toHaveAttribute("href", "/progress");
  });
});

describe("the home page summary", () => {
  it("shows the goal ring and streak with a link to the full page", async () => {
    fakeApi({ [STATS + "?days=7"]: () => reply(200, stats({}, 7)) });
    renderAt("/");

    const glance = await screen.findByRole("region", { name: "Today's progress" });
    expect(within(glance).getByText("8 to go for today's goal.")).toBeInTheDocument();
    expect(within(glance).getByText("2 days in a row.")).toBeInTheDocument();
    expect(within(glance).getByRole("link", { name: "See your progress" })).toHaveAttribute("href", "/progress");
  });

  it("stays quiet when the numbers can't be fetched", async () => {
    fakeApi({ [STATS + "?days=7"]: () => failure(500, "error") });
    renderAt("/");

    await screen.findByRole("heading", { name: /AI flashcards/ });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("region", { name: "Today's progress" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
