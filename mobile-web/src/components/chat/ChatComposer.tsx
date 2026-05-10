"use client";

type ChatComposerProps = {
  value: string;
  onChange: (next: string) => void;
  onSend: () => Promise<void> | void;
  sending: boolean;
  disabled?: boolean;
  compact?: boolean;
};

export default function ChatComposer({
  value,
  onChange,
  onSend,
  sending,
  disabled = false,
  compact = false,
}: ChatComposerProps) {
  const trimmed = value.trim();
  const sendDisabled = disabled || sending || trimmed.length === 0;

  return (
    <div
      style={{
        borderTop: compact ? "none" : "1px solid rgba(255,255,255,0.12)",
        paddingTop: compact ? 0 : 6,
        display: "grid",
        gap: compact ? 5 : 6,
      }}
    >
      <p style={{ margin: 0, color: "#94a3b8", fontSize: compact ? 10 : 11 }}>
        Web chat supports text messages only.
      </p>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          rows={1}
          placeholder="Type a message..."
          style={{
            flex: 1,
            borderRadius: 16,
            border: "1px solid rgba(255,255,255,0.16)",
            background: "#0a1628",
            color: "white",
            padding: "9px 12px",
            fontSize: 14,
            lineHeight: 1.35,
            resize: "none",
            minHeight: 42,
            maxHeight: 88,
          }}
        />
        <button
          type="button"
          onClick={() => void onSend()}
          disabled={sendDisabled}
          style={{
            border: "none",
            borderRadius: 16,
            background: sendDisabled ? "#334155" : "#0ea5e9",
            color: "white",
            minWidth: 80,
            padding: "10px 12px",
            fontSize: 14,
            fontWeight: 600,
            cursor: sendDisabled ? "not-allowed" : "pointer",
          }}
        >
          {sending ? "Sending..." : "Send"}
        </button>
      </div>
    </div>
  );
}
