"use client";

import type { ShuffleGroupSummary } from "@/components/groups/groupSelectionState";

type GroupListProps = {
  activeGroup: ShuffleGroupSummary | null;
  pastGroups: ShuffleGroupSummary[];
  selectedGroupId: string | null;
  onSelect: (groupId: string) => void;
};

export default function GroupList({
  activeGroup,
  pastGroups,
  selectedGroupId,
  onSelect,
}: GroupListProps) {
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {activeGroup ? (
        <section style={sectionStyle}>
          <h3 style={titleStyle}>Active Group</h3>
          <GroupRow
            group={activeGroup}
            selected={selectedGroupId === activeGroup.$id}
            onSelect={onSelect}
          />
        </section>
      ) : null}

      <section style={sectionStyle}>
        <h3 style={titleStyle}>Past Groups</h3>
        {pastGroups.length === 0 ? (
          <p style={{ margin: 0, color: "#94a3b8" }}>No past groups yet.</p>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {pastGroups.map((group) => (
              <GroupRow
                key={group.$id}
                group={group}
                selected={selectedGroupId === group.$id}
                onSelect={onSelect}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function GroupRow({
  group,
  selected,
  onSelect,
}: {
  group: ShuffleGroupSummary;
  selected: boolean;
  onSelect: (groupId: string) => void;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        background: selected ? "#01294D" : "#050C19",
        border: "1px solid rgba(255,255,255,0.12)",
        borderRadius: 10,
        padding: "10px 12px",
      }}
    >
      <div>
        <p style={{ margin: 0, color: "white" }}>
          Group {group.roundNumber ? `#${group.roundNumber}` : ""}
        </p>
        <p style={{ margin: "4px 0 0 0", color: "#94a3b8", fontSize: 12 }}>
          {group.members?.length || 0} members
        </p>
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          onClick={() => onSelect(group.$id)}
          style={selectButtonStyle}
        >
          {selected ? "Selected" : "Select"}
        </button>
      </div>
    </div>
  );
}

const sectionStyle: React.CSSProperties = {
  background: "#0a1628",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 12,
  padding: 12,
};

const titleStyle: React.CSSProperties = {
  marginTop: 0,
  color: "white",
  fontSize: 15,
};

const selectButtonStyle: React.CSSProperties = {
  border: "1px solid rgba(255,255,255,0.2)",
  borderRadius: 8,
  background: "transparent",
  color: "white",
  padding: "7px 10px",
  cursor: "pointer",
  fontSize: 13,
};
