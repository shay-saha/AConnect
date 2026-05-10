import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SignupPage from "@/app/(auth)/signup/page";

jest.mock("next/navigation", () => ({
  useRouter: jest.fn(),
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: jest.fn(),
}));

const { useRouter } = jest.requireMock("next/navigation") as {
  useRouter: jest.Mock;
};
const { useAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};

describe("SignupPage", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_MANUAL_SIGNUP_URL = "https://starter.example/manual-signup";
  });

  it("shows validation errors before submit", () => {
    useRouter.mockReturnValue({ replace: jest.fn() });
    useAuth.mockReturnValue({
      signup: jest.fn(),
      verifySignupOtp: jest.fn(),
      loading: false,
      user: null,
      membership: null,
    });

    render(<SignupPage />);

    fireEvent.change(screen.getByLabelText("Display Name"), {
      target: { value: "Pedro" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "pedro@glasgow.ac.uk" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Password!123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm Password"), {
      target: { value: "different" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Send Verification Code" }));

    expect(screen.getByText(/Passwords do not match/i)).toBeInTheDocument();
  });

  it("shows a password-strength warning and blocks signup for weak passwords", () => {
    const signup = jest.fn();
    useRouter.mockReturnValue({ replace: jest.fn() });
    useAuth.mockReturnValue({
      signup,
      verifySignupOtp: jest.fn(),
      loading: false,
      user: null,
      membership: null,
    });

    render(<SignupPage />);

    fireEvent.change(screen.getByLabelText("Display Name"), {
      target: { value: "Pedro" },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "pedro@glasgow.ac.uk" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm Password"), {
      target: { value: "password123" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Send Verification Code" }));

    expect(
      screen.getByText(
        /Password must be at least 8 characters and include at least one uppercase letter, one lowercase letter, and one special character\./i
      )
    ).toBeInTheDocument();
    expect(signup).not.toHaveBeenCalled();
  });

  it("toggles password visibility for signup fields", () => {
    useRouter.mockReturnValue({ replace: jest.fn() });
    useAuth.mockReturnValue({
      signup: jest.fn(),
      verifySignupOtp: jest.fn(),
      loading: false,
      user: null,
      membership: null,
    });

    render(<SignupPage />);

    const passwordInput = screen.getByLabelText("Password");
    const confirmPasswordInput = screen.getByLabelText("Confirm Password");

    expect(passwordInput).toHaveAttribute("type", "password");
    expect(confirmPasswordInput).toHaveAttribute("type", "password");

    fireEvent.click(screen.getByRole("button", { name: "Show Password" }));
    fireEvent.click(screen.getByRole("button", { name: "Show Confirm Password" }));

    expect(passwordInput).toHaveAttribute("type", "text");
    expect(confirmPasswordInput).toHaveAttribute("type", "text");
  });

  it("submits valid payload and advances to the OTP step", async () => {
    const replace = jest.fn();
    const signup = jest.fn().mockResolvedValue({
      userId: "otp-user-1",
      email: "PEDRO@GLASGOW.AC.UK",
      expire: "2026-03-08T12:00:00.000Z",
      phrase: "quiet river",
    });
    useRouter.mockReturnValue({ replace });
    useAuth.mockReturnValue({
      signup,
      verifySignupOtp: jest.fn(),
      loading: false,
      user: null,
      membership: null,
    });

    render(<SignupPage />);

    fireEvent.change(screen.getByLabelText("Display Name"), {
      target: { value: " Pedro " },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: " PEDRO@GLASGOW.AC.UK " },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "Password!123" },
    });
    fireEvent.change(screen.getByLabelText("Confirm Password"), {
      target: { value: "Password!123" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Send Verification Code" }));

    await waitFor(() => {
      expect(signup).toHaveBeenCalledWith("PEDRO@GLASGOW.AC.UK", "Password!123", "Pedro");
    });
    expect(screen.getByText(/Please enter the code we sent to/i)).toBeInTheDocument();
    expect(screen.getByText(/Email security phrase: quiet river/i)).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("verifies the OTP with the sanitized signup payload", async () => {
    const replace = jest.fn();
    const signup = jest.fn().mockResolvedValue({
      userId: "otp-user-1",
      email: "pedro@glasgow.ac.uk",
      expire: "2026-03-08T12:00:00.000Z",
      phrase: "quiet river",
    });
    const verifySignupOtp = jest.fn().mockResolvedValue(undefined);
    useRouter.mockReturnValue({ replace });
    useAuth.mockReturnValue({
      signup,
      verifySignupOtp,
      loading: false,
      user: null,
      membership: null,
    });

    render(<SignupPage />);

    fireEvent.change(screen.getByLabelText("Display Name"), {
      target: { value: " Pedro " },
    });
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: " pedro@glasgow.ac.uk " },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: " Password!123 " },
    });
    fireEvent.change(screen.getByLabelText("Confirm Password"), {
      target: { value: "Password!123" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Send Verification Code" }));

    await waitFor(() => {
      expect(signup).toHaveBeenCalled();
    });

    fireEvent.change(screen.getByLabelText("Verification Code"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify Email" }));

    await waitFor(() => {
      expect(verifySignupOtp).toHaveBeenCalledWith({
        userId: "otp-user-1",
        email: "pedro@glasgow.ac.uk",
        otp: "123456",
        password: "Password!123",
        displayName: "Pedro",
      });
    });
    expect(replace).not.toHaveBeenCalled();
  });

  it("redirects authenticated users to member route", async () => {
    const replace = jest.fn();
    useRouter.mockReturnValue({ replace });
    useAuth.mockReturnValue({
      signup: jest.fn(),
      verifySignupOtp: jest.fn(),
      loading: false,
      user: { $id: "u1" },
      membership: { communityId: "community-1" },
    });

    render(<SignupPage />);

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/feed");
    });
  });

  it("shows the manual review link", () => {
    useRouter.mockReturnValue({ replace: jest.fn() });
    useAuth.mockReturnValue({
      signup: jest.fn(),
      verifySignupOtp: jest.fn(),
      loading: false,
      user: null,
      membership: null,
    });

    render(<SignupPage />);

    expect(screen.getByRole("link", { name: /Click here to apply for manual signup/i })).toHaveAttribute(
      "href",
      "https://starter.example/manual-signup"
    );
  });
});
