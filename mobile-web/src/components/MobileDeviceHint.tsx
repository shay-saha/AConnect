"use client";

import { useEffect, useState } from "react";

const MOBILE_USER_AGENT_REGEX =
  /android|iphone|ipad|ipod|mobile|blackberry|iemobile|opera mini/i;

type NavigatorWithUAData = Navigator & {
  userAgentData?: {
    mobile?: boolean;
  };
};

const shouldSuggestNativeMobile = (): boolean => {
  if (typeof window === "undefined") return false;

  const navigatorWithData = window.navigator as NavigatorWithUAData;
  const userAgentDataMobile = navigatorWithData.userAgentData?.mobile;
  const userAgent = navigatorWithData.userAgent || "";

  if (typeof userAgentDataMobile === "boolean") {
    // Some tablet browsers report mobile=false via UA-CH while still being iOS/Android.
    if (MOBILE_USER_AGENT_REGEX.test(userAgent)) {
      return false;
    }
    return !userAgentDataMobile;
  }

  return !MOBILE_USER_AGENT_REGEX.test(userAgent);
};

export default function MobileDeviceHint() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(shouldSuggestNativeMobile());
  }, []);

  if (!visible) return null;

  return (
    <div
      style={{
        position: "fixed",
        top: 12,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 1000,
        width: "min(94vw, 560px)",
        background: "rgba(2, 22, 44, 0.95)",
        border: "1px solid rgba(94,179,248,0.4)",
        borderRadius: 12,
        padding: "10px 12px",
        boxShadow: "0 10px 30px rgba(0,0,0,0.35)",
        backdropFilter: "blur(8px)",
      }}
      role="status"
      aria-live="polite"
    >
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <p
          style={{
            margin: 0,
            color: "#dbe8f5",
            fontSize: 13,
            lineHeight: 1.45,
          }}
        >
          Mobile web is optimized for phones. For the best experience, use an
          iOS or Android device.
        </p>
        <button
          type="button"
          onClick={() => setVisible(false)}
          style={{
            borderRadius: 6,
            border: "1px solid rgba(255,255,255,0.25)",
            background: "transparent",
            color: "#cbd5e1",
            fontSize: 12,
            padding: "4px 8px",
            cursor: "pointer",
          }}
          aria-label="Dismiss mobile device suggestion"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
