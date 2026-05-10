import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import ProfileHeader from "@/components/profile/ProfileHeader";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  useAuth: jest.fn(),
}));

const { useAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};

describe("ProfileHeader", () => {
  it("opens profile menu and handles sign out", () => {
    const logout = jest.fn().mockResolvedValue(undefined);
    useAuth.mockReturnValue({
      profile: {
        displayName: "Pedro",
        avatarUrl: "https://files.example/avatar.jpg",
      },
      logout,
    });

    render(<ProfileHeader />);

    fireEvent.click(screen.getByRole("button", { name: "Open profile menu" }));

    expect(screen.getByText("Pedro")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit Profile" })).toHaveAttribute(
      "href",
      "/profile/edit"
    );
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
