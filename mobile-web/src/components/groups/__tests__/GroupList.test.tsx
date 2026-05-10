import { fireEvent, render, screen } from "@testing-library/react";
import GroupList from "@/components/groups/GroupList";

describe("GroupList", () => {
  it("renders active and past groups and allows selecting", () => {
    const onSelect = jest.fn();

    render(
      <GroupList
        activeGroup={{ $id: "g1", roundNumber: 36, members: ["u1", "u2"] }}
        pastGroups={[{ $id: "g2", roundNumber: 35, members: ["u1"] }]}
        selectedGroupId="g1"
        onSelect={onSelect}
      />
    );

    expect(screen.getByText("Active Group")).toBeInTheDocument();
    expect(screen.getByText("Past Groups")).toBeInTheDocument();
    expect(screen.getByText("Group #36")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /select/i })[1]);
    expect(onSelect).toHaveBeenCalledWith("g2");
  });

  it("renders empty past groups state", () => {
    render(
      <GroupList
        activeGroup={null}
        pastGroups={[]}
        selectedGroupId={null}
        onSelect={jest.fn()}
      />
    );

    expect(screen.getByText("No past groups yet.")).toBeInTheDocument();
  });
});
