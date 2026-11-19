import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { toast, useToastStore } from "../../stores/toastStore";
import { Button } from "./Button";
import { ErrorBoundary } from "./ErrorBoundary";
import { Skeleton } from "./Skeleton";
import { Spinner } from "./Spinner";
import { ToastRegion } from "./ToastRegion";

describe("Spinner / Skeleton", () => {
  it("announces its label to screen readers", () => {
    render(<Spinner label="Saving deck" />);
    expect(screen.getByRole("status")).toHaveTextContent("Saving deck");
  });

  it("skeleton exposes one status message", () => {
    render(<Skeleton lines={4} />);
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });
});

describe("Button", () => {
  it("is disabled and busy while loading", () => {
    render(<Button loading>Save</Button>);
    const btn = screen.getByRole("button");
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("aria-busy", "true");
  });
});

describe("ToastRegion", () => {
  it("shows a toast and lets the user dismiss it with the keyboard", async () => {
    useToastStore.getState().clear();
    render(<ToastRegion />);
    act(() => {
      toast.error("Could not save", 0);
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not save");
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("ErrorBoundary", () => {
  it("shows a friendly fallback instead of crashing", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    function Boom(): never {
      throw new Error("kaboom");
    }
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/something went wrong/i);
    expect(screen.queryByText(/kaboom/)).not.toBeInTheDocument();
  });
});
