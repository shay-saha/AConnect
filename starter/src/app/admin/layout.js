"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { checkAdmin } from "@/lib/isAdmin";
import { account, databases } from "@/lib/appwrite";
import { Query } from "appwrite";
import { logout } from "@/lib/auth";

const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "alumniconnect_db";
const COMMUNITIES_COLLECTION_ID = process.env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID || "communities";
const SIDEBAR_LOCK_BREAKPOINT = 1200;

const mainNavItems = [
  {
    name: "Dashboard",
    href: "/admin",
    icon: (
      <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
      </svg>
    ),
  },
  {
    name: "Messages",
    href: "/admin/chat",
    icon: (
      <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
      </svg>
    ),
  },
  {
    name: "Shuffle Manager",
    href: "/admin/shuffle",
    icon: (
      <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
      </svg>
    ),
  },
  {
    name: "Onboarding Flow",
    href: "/admin/onboarding",
    icon: (
      <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
      </svg>
    ),
  },
  {
    name: "Analytics",
    href: "/admin/analytics",
    icon: (
      <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
      </svg>
    ),
  },
  {
    name: "Supervision",
    href: "/admin/monitor",
    icon: (
      <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
      </svg>
    ),
  },
  {
    name: "Bot Settings",
    href: "/admin/settings",
    icon: (
      <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v1m0 0v1m0-1h1m-1 0H11" />
      </svg>
    ),
  },
];

const bottomNavItems = [
  {
    name: "My Profile",
    href: "/admin/profile",
    icon: (
      <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
      </svg>
    ),
  },
];

/**
 * Render the protected admin shell, verify admin access, load the
 * current community context, and manage the responsive sidebar state.
 */
export default function AdminLayout({ children }) {
  const [checking, setChecking] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarExpansionLocked, setSidebarExpansionLocked] = useState(false);
  const [community, setCommunity] = useState(null);
  const [inviteCodeCopied, setInviteCodeCopied] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    let cancelled = false;

    /**
     * Verify the current admin session and load the sidebar community
     * metadata for the signed-in admin.
     */
    (async () => {
      const result = await checkAdmin();

      if (cancelled) return;

      if (!result.isAuthenticated || !result.isAdmin) {
        router.replace("/login");
        setAuthorized(false);
      } else {
        setAuthorized(true);

        try {
          const user = await account.get();
          const response = await databases.listDocuments(
            DATABASE_ID,
            COMMUNITIES_COLLECTION_ID,
            [Query.equal("adminUserId", user.$id)]
          );
          if (response.documents.length > 0) {
            setCommunity(response.documents[0]);
          }
        } catch (err) {
          console.error("Failed to load community:", err);
        }
      }

      setChecking(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    /**
     * Lock the sidebar into compact mode on narrower viewports.
     */
    const mediaQuery = window.matchMedia(`(max-width: ${SIDEBAR_LOCK_BREAKPOINT}px)`);

    const syncSidebarMode = (isNarrow) => {
      setSidebarExpansionLocked(isNarrow);
      if (isNarrow) {
        setSidebarCollapsed(true);
      }
    };

    syncSidebarMode(mediaQuery.matches);

    const handleMediaChange = (event) => {
      syncSidebarMode(event.matches);
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener("change", handleMediaChange);
    } else {
      mediaQuery.addListener(handleMediaChange);
    }

    return () => {
      if (mediaQuery.removeEventListener) {
        mediaQuery.removeEventListener("change", handleMediaChange);
      } else {
        mediaQuery.removeListener(handleMediaChange);
      }
    };
  }, []);

  useEffect(() => {
    if (!inviteCodeCopied) {
      return undefined;
    }

    const timeoutId = window.setTimeout(() => {
      setInviteCodeCopied(false);
    }, 2000);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [inviteCodeCopied]);

  /**
   * End the admin session and return to the login page.
   */
  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      router.push("/login");
    } catch (err) {
      console.error("Logout failed", err);
    } finally {
      setLoggingOut(false);
    }
  };

  /**
   * Copy the current community invite code and show a temporary copied state.
   */
  const handleCopyInviteCode = async () => {
    if (!community?.inviteCode) {
      return;
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(community.inviteCode);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = community.inviteCode;
        textArea.setAttribute("readonly", "");
        textArea.style.position = "absolute";
        textArea.style.left = "-9999px";
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }

      setInviteCodeCopied(true);
    } catch (err) {
      console.error("Failed to copy invite code:", err);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-[#000814] text-slate-300 flex items-center justify-center">
        <div className="text-center space-y-2">
          <p className="text-sm text-slate-400">Checking admin access...</p>
        </div>
      </div>
    );
  }

  if (!authorized) {
    return null;
  }

  const isActive = (href) => {
    if (href === "/admin") {
      return pathname === "/admin";
    }
    return pathname.startsWith(href);
  };
  const isSidebarCompact = sidebarCollapsed || sidebarExpansionLocked;

  return (
    <div className="flex min-h-screen bg-[#0f172a]">
      <aside
        className={`${isSidebarCompact ? "w-16" : "w-64"
          } bg-[#0f1d32] border-r border-white/5 flex flex-col transition-all duration-300 sticky top-0 h-screen`}
      >
        <div className="h-16 px-4 flex items-center">
          <div className="flex items-center gap-3">
            <img
              src="/university-of-glasgow-crest-vector.png"
              alt="University Crest"
              className="w-8 h-8 object-contain"
            />
            {!isSidebarCompact && (
              <h1 className="text-white font-semibold">AlumniConnect</h1>
            )}
          </div>
        </div>

        {!isSidebarCompact && community && (
          <div className="p-4 border-b border-white/5">
            <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Current Cohort</p>
            <div className="bg-[#1a2942] rounded-lg p-3">
              <p className="text-white font-medium text-sm">{community.name}</p>
              <div className="mt-1.5 flex items-center gap-2">
                <span className="text-xs text-slate-400">Invite Code:</span>
                <span className="text-xs font-mono bg-[#0f1d32] text-[#5eb3f8] px-2 py-0.5 rounded">{community.inviteCode}</span>
                <button
                  type="button"
                  onClick={handleCopyInviteCode}
                  className="inline-flex h-5 items-center gap-0.5 rounded-md border border-white/10 bg-[#0f1d32] px-1 text-[9px] font-medium leading-none text-slate-300 transition-colors hover:border-[#5eb3f8]/40 hover:text-white"
                  aria-label={inviteCodeCopied ? "Invite code copied" : "Copy invite code"}
                >
                  {inviteCodeCopied ? (
                    <svg className="h-2.5 w-2.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  ) : (
                    <svg className="h-2.5 w-2.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2M10 20h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                      />
                    </svg>
                  )}
                  <span>{inviteCodeCopied ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto panel-scrollbar">
          {mainNavItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors ${isActive(item.href)
                  ? "bg-[#1a2942] text-white"
                  : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                }`}
            >
              {item.icon}
              {!isSidebarCompact && <span className="font-medium text-sm">{item.name}</span>}
            </Link>
          ))}
        </nav>

        <div className="border-t border-white/5">
          <div className="p-3 space-y-1">
            {bottomNavItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors ${isActive(item.href)
                    ? "bg-[#1a2942] text-white"
                    : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                  }`}
              >
                {item.icon}
                {!isSidebarCompact && <span className="font-medium text-sm">{item.name}</span>}
              </Link>
            ))}

            <button
              onClick={handleLogout}
              disabled={loggingOut}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-slate-400 hover:bg-white/5 hover:text-slate-200 transition-colors disabled:opacity-50"
            >
              <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              {!isSidebarCompact && <span className="font-medium text-sm">{loggingOut ? "Logging out..." : "Log out"}</span>}
            </button>
          </div>

          <div className="p-3 border-t border-white/5">
            <button
              onClick={() => {
                if (sidebarExpansionLocked) return;
                setSidebarCollapsed(!isSidebarCompact);
              }}
              disabled={sidebarExpansionLocked}
              title={
                sidebarExpansionLocked
                  ? "Sidebar is locked while window width is narrow."
                  : "Collapse or expand sidebar"
              }
              className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-slate-400 transition-colors ${
                sidebarExpansionLocked
                  ? "opacity-40 cursor-not-allowed"
                  : "hover:bg-white/5 hover:text-slate-200"
              }`}
            >
              <svg
                className={`w-5 h-5 transition-transform ${isSidebarCompact ? "rotate-180" : ""}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
              </svg>
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 max-h-screen overflow-y-auto panel-scrollbar bg-[#0f172a]">{children}</main>
    </div>
  );
}
