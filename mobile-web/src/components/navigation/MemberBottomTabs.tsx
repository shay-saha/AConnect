"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  getActiveMemberTab,
  MEMBER_TABS,
  type MemberTabKey,
} from "@/lib/navigation/memberTabs";

const iconColor = (active: boolean): string => (active ? "#5eb3f8" : "#94a3b8");

function FeedIcon({ active }: { active: boolean }) {
  const color = iconColor(active);
  const cellStyle: React.CSSProperties = {
    width: 8,
    height: 8,
    borderRadius: 2,
    background: color,
  };
  return (
    <div style={{ display: "grid", gap: 2 }}>
      <div style={{ display: "flex", gap: 2 }}>
        <span style={cellStyle} />
        <span style={cellStyle} />
      </div>
      <div style={{ display: "flex", gap: 2 }}>
        <span style={cellStyle} />
        <span style={cellStyle} />
      </div>
    </div>
  );
}

function GroupIcon({ active }: { active: boolean }) {
  const color = iconColor(active);
  return (
    <div
      style={{
        width: 18,
        height: 18,
        border: `2px solid ${color}`,
        borderRadius: 6,
        display: "grid",
        placeItems: "center",
      }}
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: 999,
          background: color,
          display: "block",
        }}
      />
    </div>
  );
}

function FriendsIcon({ active }: { active: boolean }) {
  const color = iconColor(active);
  const circleStyle: React.CSSProperties = {
    width: 12,
    height: 12,
    borderRadius: 999,
    border: `2px solid ${color}`,
    background: "#050C19",
  };
  return (
    <div style={{ display: "flex", alignItems: "center" }}>
      <span style={circleStyle} />
      <span style={{ ...circleStyle, marginLeft: -4 }} />
    </div>
  );
}

const renderIcon = (tab: MemberTabKey, active: boolean) => {
  switch (tab) {
    case "feed":
      return <FeedIcon active={active} />;
    case "group":
      return <GroupIcon active={active} />;
    case "friends":
      return <FriendsIcon active={active} />;
    default:
      return null;
  }
};

export default function MemberBottomTabs() {
  const pathname = usePathname();
  const activeTab = getActiveMemberTab(pathname);

  return (
    <nav className="member-tabs" aria-label="Member navigation tabs">
      {MEMBER_TABS.map((tab) => {
        const active = activeTab === tab.key;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            className={`member-tab-item${active ? " is-active" : ""}`}
            aria-current={active ? "page" : undefined}
          >
            <span className="member-tab-icon">{renderIcon(tab.key, active)}</span>
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
