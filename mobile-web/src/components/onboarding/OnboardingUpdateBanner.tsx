"use client";

type OnboardingUpdateBannerProps = {
  visible: boolean;
  onPress: () => void;
  onDismiss: () => void;
};

export default function OnboardingUpdateBanner({
  visible,
  onPress,
  onDismiss,
}: OnboardingUpdateBannerProps) {
  if (!visible) return null;

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 50,
        background: "#7c3aed",
        color: "white",
        padding: "10px 12px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
      }}
    >
      <button
        type="button"
        onClick={onPress}
        style={{
          border: "none",
          background: "transparent",
          color: "inherit",
          textAlign: "left",
          cursor: "pointer",
          fontSize: 13,
          padding: 0,
        }}
      >
        Onboarding questions were updated. Tap to answer the new version.
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss onboarding update"
        style={{
          border: "1px solid rgba(255,255,255,0.35)",
          background: "transparent",
          color: "inherit",
          borderRadius: 8,
          padding: "4px 8px",
          cursor: "pointer",
        }}
      >
        Dismiss
      </button>
    </div>
  );
}
