"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/lib/auth/AuthContext";

export default function ProfileHeader() {
  const { profile, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const displayName = profile?.displayName || "Member";
  const initial = displayName.charAt(0).toUpperCase() || "M";
  const avatarUrl = profile?.avatarUrl || "";

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Open profile menu"
        style={{
          width: 36,
          height: 36,
          borderRadius: 999,
          border: "1px solid rgba(255,255,255,0.2)",
          background: "#01294D",
          color: "#5eb3f8",
          fontWeight: 700,
          cursor: "pointer",
          padding: 0,
          overflow: "hidden",
          lineHeight: 0,
          display: "grid",
          placeItems: "center",
        }}
      >
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={`${displayName} avatar`}
            style={{
              width: "100%",
              height: "100%",
              borderRadius: 999,
              objectFit: "cover",
              display: "block",
            }}
          />
        ) : (
          initial
        )}
      </button>

      {open ? (
        <div
          style={{
            position: "absolute",
            right: 0,
            top: 44,
            width: 220,
            background: "#050C19",
            border: "1px solid rgba(255,255,255,0.12)",
            borderRadius: 10,
            overflow: "hidden",
            zIndex: 30,
          }}
        >
          <div style={{ padding: 10, borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
            <p style={{ margin: 0, color: "white", fontWeight: 600 }}>{displayName}</p>
          </div>
          <nav style={{ display: "grid" }}>
            <Link
              href="/profile/edit"
              onClick={() => setOpen(false)}
              style={itemStyle}
            >
              Edit Profile
            </Link>
            <Link
              href="/settings"
              onClick={() => setOpen(false)}
              style={{ ...itemStyle, borderTop: "1px solid rgba(255,255,255,0.1)" }}
            >
              Settings
            </Link>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                void logout();
              }}
              style={{
                ...itemStyle,
                textAlign: "left",
                background: "transparent",
                border: "none",
                borderTop: "1px solid rgba(255,255,255,0.1)",
                color: "#fecaca",
                cursor: "pointer",
              }}
            >
              Sign out
            </button>
          </nav>
        </div>
      ) : null}
    </div>
  );
}

const itemStyle: React.CSSProperties = {
  padding: "10px 12px",
  color: "#cbd5e1",
  textDecoration: "none",
  fontSize: 14,
};
