import React from "react";
import { render, screen } from "@testing-library/react";
import MemberBottomTabs from "@/components/navigation/MemberBottomTabs";

jest.mock("next/navigation", () => ({
  usePathname: jest.fn(),
}));

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { usePathname } = jest.requireMock("next/navigation") as {
  usePathname: jest.Mock;
};

describe("MemberBottomTabs", () => {
  it("renders tabs and marks active tab from pathname", () => {
    usePathname.mockReturnValue("/groups");

    render(<MemberBottomTabs />);

    expect(screen.getByRole("link", { name: /feed/i })).toHaveAttribute("href", "/feed");
    const myGroup = screen.getByRole("link", { name: /my group/i });
    expect(myGroup).toHaveAttribute("href", "/groups");
    expect(myGroup).toHaveClass("is-active");
    expect(myGroup).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /friends/i })).toHaveAttribute("href", "/friends");
  });
});
