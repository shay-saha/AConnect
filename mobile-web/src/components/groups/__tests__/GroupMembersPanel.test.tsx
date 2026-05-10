import React from "react";
import { render, screen } from "@testing-library/react";
import GroupMembersPanel from "@/components/groups/GroupMembersPanel";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("GroupMembersPanel", () => {
  it("renders selected group members with dm links", () => {
    render(
      <GroupMembersPanel
        group={{ $id: "group-1", members: ["u1", "u2"] }}
        profilesById={{
          u1: { $id: "u1", displayName: "Me" },
          u2: { $id: "u2", displayName: "Teammate", status: "online" },
        }}
        currentUserId="u1"
      />
    );

    expect(screen.getByText("Me (You)")).toBeInTheDocument();
    const dmLink = screen.getByRole("link", { name: "DM" });
    expect(dmLink).toHaveAttribute("href", "/chat/dm_u1_u2");
  });

  it("renders no group hint", () => {
    render(
      <GroupMembersPanel
        group={null}
        profilesById={{}}
        currentUserId="u1"
      />
    );

    expect(screen.getByText("Select a group to view members.")).toBeInTheDocument();
  });
});
