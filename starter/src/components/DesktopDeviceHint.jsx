"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { notify } from "@/lib/notify";

const MOBILE_USER_AGENT_REGEX =
  /android|iphone|ipad|ipod|mobile|blackberry|iemobile|opera mini/i;
const DESKTOP_HINT_TOAST_ID = "starter-desktop-device-hint";
const DISMISS_KEY = "starter:desktop-hint-dismissed";
const SMALL_VIEWPORT_WIDTH = 1024;
const MOBILE_FRIENDLY_PATH_PREFIXES = ["/manual-signup", "/account/recover", "/account/reset"];

/**
 * Detect mobile browsers using both the modern userAgentData signal
 * and a regex fallback.
 */
const isMobileUserAgent = () => {
  if (typeof window === "undefined") return false;

  const userAgent = window.navigator.userAgent || "";
  const userAgentData = window.navigator.userAgentData;
  if (typeof userAgentData?.mobile === "boolean") {
    return userAgentData.mobile || MOBILE_USER_AGENT_REGEX.test(userAgent);
  }
  return MOBILE_USER_AGENT_REGEX.test(userAgent);
};

/**
 * Skip the hint on mobile-friendly routes and otherwise recommend
 * desktop for small screens or mobile devices.
 */
const shouldSuggestDesktop = () => {
  if (typeof window === "undefined") return false;
  if (
    MOBILE_FRIENDLY_PATH_PREFIXES.some((prefix) =>
      window.location.pathname.startsWith(prefix)
    )
  ) {
    return false;
  }
  return isMobileUserAgent() || window.innerWidth < SMALL_VIEWPORT_WIDTH;
};

export default function DesktopDeviceHint() {
  const pathname = usePathname();
  const shownRef = useRef(false);

  useEffect(() => {
    /**
     * Keep the hint dismissed for the rest of the session after
     * the user opts out.
     */
    const isDismissed = () => {
      try {
        return window.sessionStorage.getItem(DISMISS_KEY) === "1";
      } catch {
        return false;
      }
    };

    /**
     * Remove the current toast and reset the local shown state.
     */
    const dismissToast = () => {
      notify.dismiss(DESKTOP_HINT_TOAST_ID);
      shownRef.current = false;
    };

    /**
     * Show a persistent warning toast explaining that the portal
     * works best on desktop.
     */
    const showToast = () => {
      notify.warning("Best on desktop", {
        id: DESKTOP_HINT_TOAST_ID,
        description:
          "This admin portal is optimized for desktop. Use a laptop or desktop browser for the best experience.",
        action: {
          label: "Dismiss",
          onClick: () => {
            try {
              window.sessionStorage.setItem(DISMISS_KEY, "1");
            } catch {
            }
            notify.dismiss(DESKTOP_HINT_TOAST_ID);
            shownRef.current = false;
          },
          successLabel: "Dismissed",
        },
        timing: {
          displayDuration: 24 * 60 * 60 * 1000,
        },
      });
      shownRef.current = true;
    };

    /**
     * Re-check whether the desktop hint should be visible for the
     * current route, viewport size, and dismissal state.
     */
    const refreshHint = () => {
      if (isDismissed()) {
        dismissToast();
        return;
      }

      if (shouldSuggestDesktop()) {
        if (!shownRef.current) {
          showToast();
        }
        return;
      }

      if (shownRef.current) {
        dismissToast();
      }
    };

    refreshHint();
    window.addEventListener("resize", refreshHint);
    window.addEventListener("orientationchange", refreshHint);
    return () => {
      window.removeEventListener("resize", refreshHint);
      window.removeEventListener("orientationchange", refreshHint);
      dismissToast();
    };
  }, [pathname]);

  return null;
}
