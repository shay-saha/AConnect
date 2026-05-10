import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import LoginPage from "@/app/(auth)/login/page";

jest.mock("next/navigation", () => ({
  useRouter: jest.fn(),
  useSearchParams: jest.fn(),
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: jest.fn(),
}));

const { useRouter, useSearchParams } = jest.requireMock("next/navigation") as {
  useRouter: jest.Mock;
  useSearchParams: jest.Mock;
};
const { useAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};

describe("LoginPage", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_MANUAL_SIGNUP_URL = "https://starter.example/manual-signup";
    delete process.env.NEXT_PUBLIC_PASSWORD_RECOVERY_URL;
  });

  it("validates required fields", async () => {
    useRouter.mockReturnValue({ replace: jest.fn() });
    useSearchParams.mockReturnValue(new URLSearchParams());
    useAuth.mockReturnValue({
      login: jest.fn(),
      loading: false,
      user: null,
      membership: null,
    });

    render(<LoginPage />);

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(screen.getByText("Please fill in all fields")).toBeInTheDocument();
  });

  it("submits credentials and redirects", async () => {
    const replace = jest.fn();
    const login = jest.fn().mockResolvedValue(undefined);
    useRouter.mockReturnValue({ replace });
    useSearchParams.mockReturnValue(new URLSearchParams());
    useAuth.mockReturnValue({
      login,
      loading: false,
      user: null,
      membership: null,
    });

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "pedro@pedro.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(login).toHaveBeenCalledWith("pedro@pedro.com", "password123");
    });
    expect(replace).toHaveBeenCalledWith("/");
  });

  it("redirects when already authenticated", async () => {
    const replace = jest.fn();
    useRouter.mockReturnValue({ replace });
    useSearchParams.mockReturnValue(new URLSearchParams());
    useAuth.mockReturnValue({
      login: jest.fn(),
      loading: false,
      user: { $id: "u1" },
      membership: { communityId: "c1" },
    });

    render(<LoginPage />);

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/feed");
    });
  });

  it("shows login errors from auth provider", async () => {
    const login = jest.fn().mockRejectedValue(new Error("Invalid credentials"));
    useRouter.mockReturnValue({ replace: jest.fn() });
    useSearchParams.mockReturnValue(new URLSearchParams());
    useAuth.mockReturnValue({
      login,
      loading: false,
      user: null,
      membership: null,
    });

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "pedro@glasgow.ac.uk" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "bad-pass" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(screen.getByText("Invalid credentials")).toBeInTheDocument();
    });
  });

  it("toggles password visibility", () => {
    useRouter.mockReturnValue({ replace: jest.fn() });
    useSearchParams.mockReturnValue(new URLSearchParams());
    useAuth.mockReturnValue({
      login: jest.fn(),
      loading: false,
      user: null,
      membership: null,
    });

    render(<LoginPage />);

    const passwordInput = screen.getByLabelText("Password");
    expect(passwordInput).toHaveAttribute("type", "password");

    fireEvent.click(screen.getByRole("button", { name: "Show Password" }));
    expect(passwordInput).toHaveAttribute("type", "text");

    fireEvent.click(screen.getByRole("button", { name: "Hide Password" }));
    expect(passwordInput).toHaveAttribute("type", "password");
  });

  it("uses redirect query when present and safe", async () => {
    const replace = jest.fn();
    const login = jest.fn().mockResolvedValue(undefined);
    useRouter.mockReturnValue({ replace });
    useSearchParams.mockReturnValue(new URLSearchParams("redirect=%2Fshared%2Fpost%2Fabc"));
    useAuth.mockReturnValue({
      login,
      loading: false,
      user: null,
      membership: null,
    });

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "pedro@pedro.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(login).toHaveBeenCalledWith("pedro@pedro.com", "password123");
    });
    expect(replace).toHaveBeenCalledWith("/shared/post/abc");
  });

  it("renders the forgot-password link", () => {
    useRouter.mockReturnValue({ replace: jest.fn() });
    useSearchParams.mockReturnValue(new URLSearchParams());
    useAuth.mockReturnValue({
      login: jest.fn(),
      loading: false,
      user: null,
      membership: null,
    });

    render(<LoginPage />);

    expect(screen.getByText("Forgot password?")).toHaveAttribute(
      "href",
      "https://starter.example/account/recover"
    );
  });

  it("prefers the explicit password recovery URL when configured", () => {
    process.env.NEXT_PUBLIC_PASSWORD_RECOVERY_URL = "https://auth.example/recover";
    useRouter.mockReturnValue({ replace: jest.fn() });
    useSearchParams.mockReturnValue(new URLSearchParams());
    useAuth.mockReturnValue({
      login: jest.fn(),
      loading: false,
      user: null,
      membership: null,
    });

    render(<LoginPage />);

    expect(screen.getByText("Forgot password?")).toHaveAttribute(
      "href",
      "https://auth.example/recover"
    );
  });
});
