"use client";

import Link from "next/link";
import { useEffect, useMemo } from "react";
import { useParams, useSearchParams } from "next/navigation";

const MOBILE_WEB_BASE_URL = (process.env.NEXT_PUBLIC_MOBILE_WEB_BASE_URL || "").trim().replace(/\/+$/, "");

/**
 * Redirect legacy shared post routes to the mobile-web shared post URL
 * while still rendering a manual fallback link if redirecting is unavailable.
 */
export default function DeprecatedSharedPostPage() {
  const params = useParams();
  const searchParams = useSearchParams();

  /**
   * Normalize the dynamic route param into a single share ID string.
   */
  const shareId = useMemo(() => {
    const raw = params?.shareId;
    if (Array.isArray(raw)) return String(raw[0] || "").trim();
    return typeof raw === "string" ? raw.trim() : "";
  }, [params]);

  /**
   * Build the destination mobile-web URL, preserving any existing query string.
   */
  const targetUrl = useMemo(() => {
    if (!MOBILE_WEB_BASE_URL || !shareId) return "";
    const queryString = searchParams?.toString();
    return queryString
      ? `${MOBILE_WEB_BASE_URL}/shared/post/${encodeURIComponent(shareId)}?${queryString}`
      : `${MOBILE_WEB_BASE_URL}/shared/post/${encodeURIComponent(shareId)}`;
  }, [searchParams, shareId]);

  useEffect(() => {
    if (!targetUrl) return;
    window.location.replace(targetUrl);
  }, [targetUrl]);

  return (
    <main className="min-h-screen bg-[#0f172a] text-slate-200">
      <section className="max-w-xl mx-auto px-4 py-20 text-center">
        <h1 className="text-2xl font-semibold text-white mb-3">Shared Link Moved</h1>
        <p className="text-slate-300">
          External post links now open in mobile-web.
        </p>
        {targetUrl ? (
          <p className="mt-5">
            <Link href={targetUrl} className="text-[#7ec4fa] hover:text-[#a7d9ff]">
              Continue to shared post
            </Link>
          </p>
        ) : (
          <p className="text-slate-400 text-sm mt-5">
            Configure <code>NEXT_PUBLIC_MOBILE_WEB_BASE_URL</code> to enable automatic redirect.
          </p>
        )}
      </section>
    </main>
  );
}
