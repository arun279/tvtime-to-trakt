import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../src/web/app";

afterEach(cleanup);

const CONNECT = /connect & export my tv time data/i;

describe("Connect form validation (review finding #2)", () => {
  it("never leaves a silent disabled button — it surfaces accessible field errors", () => {
    render(<App />);
    const button = screen.getByRole("button", { name: CONNECT });
    expect(button).toBeEnabled();

    fireEvent.click(button);

    const email = screen.getByLabelText(/tv time email/i);
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email.getAttribute("aria-describedby")).toBeTruthy();
    const alerts = screen.getAllByRole("alert");
    expect(alerts.some((a) => /email you use for tv time/i.test(a.textContent ?? ""))).toBe(true);
    expect(alerts.some((a) => /enter your tv time password/i.test(a.textContent ?? ""))).toBe(true);
  });

  it("flags a malformed email with a specific message on submit", () => {
    render(<App />);
    fireEvent.input(screen.getByLabelText(/tv time email/i), {
      target: { value: "not-an-email" },
    });
    fireEvent.input(screen.getByLabelText(/tv time password/i), { target: { value: "pw" } });

    fireEvent.click(screen.getByRole("button", { name: CONNECT }));

    expect(screen.getByText(/doesn't look like an email address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/tv time email/i)).toHaveAttribute("aria-invalid", "true");
  });
});
