import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import HomePage from "@/app/page";

jest.mock("next/image", () => ({
  __esModule: true,
  default: ({
    alt,
    fill: _fill,
    priority: _priority,
    ...rest
  }: React.ImgHTMLAttributes<HTMLImageElement> & {
    fill?: boolean;
    priority?: boolean;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt || ""} {...rest} />
  ),
}));

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

jest.mock("next/navigation", () => ({
  useRouter: jest.fn(),
}));

jest.mock("@/lib/auth/AuthContext", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: jest.fn(),
}));

jest.mock("@/lib/welcome/sayings", () => ({
  FAMOUS_SAYINGS: [
    { quote: "Quote A", author: "Author A" },
    { quote: "Quote B", author: "Author B" },
  ],
  pickNextSayingIndex: jest.fn(() => 1),
}));

const { useRouter } = jest.requireMock("next/navigation") as {
  useRouter: jest.Mock;
};
const { useAuth } = jest.requireMock("@/lib/auth/AuthContext") as {
  useAuth: jest.Mock;
};

describe("HomePage", () => {
  it("renders welcome state for signed-out users", async () => {
    useRouter.mockReturnValue({ replace: jest.fn() });
    useAuth.mockReturnValue({
      loading: false,
      user: null,
      membership: null,
    });

    render(<HomePage />);

    expect(screen.getByRole("link", { name: "Connect" })).toHaveAttribute("href", "/login");
    expect(screen.getByText("Quote B")).toBeInTheDocument();
    expect(screen.getByText("Author B")).toBeInTheDocument();
  });

  it("redirects authenticated users to member route", async () => {
    const replace = jest.fn();
    useRouter.mockReturnValue({ replace });
    useAuth.mockReturnValue({
      loading: false,
      user: { $id: "u1" },
      membership: { communityId: "c1" },
    });

    render(<HomePage />);

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/feed");
    });
  });
});
