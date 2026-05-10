"use client";

import { useId, useState } from "react";

type PasswordFieldProps = {
  id?: string;
  label: string;
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  describedBy?: string;
  autoComplete?: string;
};

const inputStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  borderRadius: 8,
  border: "1px solid rgba(255,255,255,0.2)",
  background: "#0a1628",
  color: "white",
  padding: "10px 42px 10px 12px",
};

function EyeIcon({ visible }: { visible: boolean }) {
  if (visible) {
    return (
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M10.58 10.58a2 2 0 102.83 2.83" />
        <path d="M16.68 16.67A10.94 10.94 0 0112 17.73c-7 0-11-5.73-11-5.73a21.76 21.76 0 015.17-5.94" />
        <path d="M19.73 14.27A21.93 21.93 0 0023 12s-4-5.73-11-5.73a10.94 10.94 0 00-4.68 1.06" />
        <path d="M1 1l22 22" />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export default function PasswordField({
  id,
  label,
  value,
  onChange,
  placeholder,
  describedBy,
  autoComplete,
}: PasswordFieldProps) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const [visible, setVisible] = useState(false);

  return (
    <label htmlFor={inputId} style={{ display: "grid", gap: 6 }}>
      <span>{label}</span>
      <div style={{ position: "relative" }}>
        <input
          id={inputId}
          aria-describedby={describedBy}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          type={visible ? "text" : "password"}
          placeholder={placeholder}
          autoComplete={autoComplete}
          style={inputStyle}
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={`${visible ? "Hide" : "Show"} ${label}`}
          aria-pressed={visible}
          style={{
            position: "absolute",
            right: 10,
            top: "50%",
            transform: "translateY(-50%)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            border: "none",
            background: "transparent",
            color: "#94a3b8",
            cursor: "pointer",
            padding: 0,
          }}
        >
          <EyeIcon visible={visible} />
        </button>
      </div>
    </label>
  );
}
