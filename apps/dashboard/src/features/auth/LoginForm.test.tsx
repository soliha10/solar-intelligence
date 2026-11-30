import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it, vi } from "vitest";
import { LoginForm } from "./LoginForm";

describe("LoginForm", () => {
  it("shows validation errors and does not submit empty fields", async () => {
    const onSubmit = vi.fn();
    render(<LoginForm onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole("button", { name: /войти/i }));
    expect(await screen.findByText("Укажите логин")).toBeInTheDocument();
    expect(screen.getByText("Укажите пароль")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });


  it("submits credentials with the remember flag", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<LoginForm onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText("Логин"), "admin123");
    await userEvent.type(screen.getByLabelText("Пароль"), "admin123");
    await userEvent.click(screen.getByLabelText(/оставаться в системе/i));
    await userEvent.click(screen.getByRole("button", { name: /войти/i }));
    expect(onSubmit).toHaveBeenCalledWith({ email: "admin123", password: "admin123", remember: true });
  });

  it("toggles password visibility", async () => {
    render(<LoginForm onSubmit={vi.fn()} />);
    const input = screen.getByLabelText("Пароль");
    expect(input).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: /показать пароль/i }));
    expect(input).toHaveAttribute("type", "text");
  });

  it("displays the server error message", async () => {
    const err = new AxiosError("401", "ERR", undefined, undefined, {
      status: 401,
      statusText: "Unauthorized",
      data: { detail: "Неверный email или пароль" },
      headers: {},
      config: { headers: new AxiosHeaders() },
    });
    render(<LoginForm onSubmit={vi.fn().mockRejectedValue(err)} />);
    await userEvent.type(screen.getByLabelText("Логин"), "admin123");
    await userEvent.type(screen.getByLabelText("Пароль"), "wrong");
    await userEvent.click(screen.getByRole("button", { name: /войти/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Неверный email или пароль");
  });
});
