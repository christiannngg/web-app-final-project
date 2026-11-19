import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { AppRoutes } from "./App";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe("app shell", () => {
  it("has a skip link that targets the main landmark", () => {
    renderAt("/");
    const skip = screen.getByRole("link", { name: /skip to main content/i });
    expect(skip).toHaveAttribute("href", "#main-content");
    expect(document.getElementById("main-content")).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
  });

  it("skip link is the first tab stop", async () => {
    renderAt("/");
    await userEvent.tab();
    expect(screen.getByRole("link", { name: /skip to main content/i })).toHaveFocus();
  });

  it("shows a 404 page for unknown routes", () => {
    renderAt("/definitely-not-a-page");
    expect(screen.getByRole("heading", { name: /page not found/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /home page/i })).toBeInTheDocument();
  });

  it("mobile menu toggle reflects state with aria-expanded", async () => {
    renderAt("/");
    const toggle = screen.getByRole("button", { name: /menu/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  it("a crashing page shows the fallback but keeps the navigation", async () => {
    renderAt("/feedback-demo");
    await userEvent.click(screen.getByRole("button", { name: /crash this page/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/something went wrong/i);
    expect(screen.getByRole("navigation", { name: /primary/i })).toBeInTheDocument();
  });
});
