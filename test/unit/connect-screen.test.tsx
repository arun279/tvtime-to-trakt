import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/web/app";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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

describe("File mode (offline backup import)", () => {
  // jsdom's File has no `text()`; use a File-like the orchestrator reads the same way.
  const selectFile = (contents: string): void => {
    const input = screen.getByLabelText(/backup file/i);
    const file = { name: "backup.json", text: async () => contents } as unknown as File;
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    fireEvent.change(input);
  };

  it("imports a backup file straight to the ready-to-Trakt screen", async () => {
    render(<App />);
    selectFile(JSON.stringify([{ show_id: 1, season: 1, number: 1 }]));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /download my backup/i })).toBeInTheDocument(),
    );
  });

  it("shows an inline, recoverable error for a bad file without leaving the screen", async () => {
    render(<App />);
    selectFile("not a backup {");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/doesn't look like a TV Time backup/i);
    expect(screen.getByRole("button", { name: CONNECT })).toBeInTheDocument();
  });
});

describe("Sign-in failure points at File mode (review finding #1)", () => {
  it("surfaces the backup fallback and reveals its collapsed disclosure", async () => {
    vi.stubGlobal("fetch", async () => ({
      ok: false,
      status: 401,
      headers: { get: (): string | null => null },
      text: async () => JSON.stringify({ result: "KO" }),
    }));

    render(<App />);
    const backup = screen.getByText(/already have a backup file/i).closest("details");
    expect(backup).not.toHaveAttribute("open");

    fireEvent.input(screen.getByLabelText(/tv time email/i), {
      target: { value: "you@example.com" },
    });
    fireEvent.input(screen.getByLabelText(/tv time password/i), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: CONNECT }));

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(/backup-file option below/i),
    );
    await waitFor(() => expect(backup).toHaveAttribute("open"));
  });
});
