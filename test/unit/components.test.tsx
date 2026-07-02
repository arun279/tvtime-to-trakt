import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, describe, expect, it } from "vitest";
import { Button } from "../../src/web/components/Button";
import { PasswordField } from "../../src/web/components/PasswordField";
import { TextField } from "../../src/web/components/TextField";
import { ThemeToggle } from "../../src/web/components/ThemeToggle";

afterEach(cleanup);

describe("TextField", () => {
  it("binds the visible label to the input (WCAG 3.3.2)", () => {
    render(<TextField label="TV Time email" value="you@example.com" />);
    const input = screen.getByLabelText("TV Time email");
    expect(input).toBeInTheDocument();
    expect(input).toHaveValue("you@example.com");
  });

  it("announces an error and links it to the input (WCAG 3.3.1)", () => {
    render(<TextField label="TV Time email" error="That email wasn't accepted." />);
    const input = screen.getByLabelText("TV Time email");
    expect(input).toHaveAttribute("aria-invalid", "true");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("That email wasn't accepted.");
    expect(input.getAttribute("aria-describedby")).toBe(alert.id);
  });
});

describe("PasswordField", () => {
  it("toggles visibility with an accessible, keyboard-operable control", () => {
    render(<PasswordField label="TV Time password" value="hunter2" />);
    const input = screen.getByLabelText("TV Time password");
    const toggle = screen.getByRole("button", { name: /show password/i });
    expect(input).toHaveAttribute("type", "password");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: /hide password/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

describe("Button", () => {
  it("is disabled and busy-announced while an action is in flight", () => {
    render(
      <Button variant="primary" busy busyLabel="Signing in…">
        Connect
      </Button>,
    );
    const button = screen.getByRole("button");
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveTextContent("Signing in…");
  });
});

describe("ThemeToggle", () => {
  it("cycles System → Light on activation", () => {
    render(<ThemeToggle />);
    expect(screen.getByRole("button")).toHaveTextContent("System");
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("button")).toHaveTextContent("Light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });
});
