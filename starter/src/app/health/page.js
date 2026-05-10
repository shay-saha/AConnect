"use client";

import { useState, useEffect } from "react";
import { client } from "@/lib/appwrite";
import { AppwriteException } from "appwrite";
import { notify } from "@/lib/notify";

/**
 * Render a lightweight Appwrite health-check page that can ping the
 * backend manually and auto-check once during development.
 */
export default function HealthPage() {
  const [status, setStatus] = useState("idle");

  useEffect(() => {
    /**
     * Run a one-time development-only ping on mount without triggering
     * the same health check in production environments.
     */
    if (process.env.NODE_ENV !== "development") return;

    (async () => {
      try {
        setStatus("loading");
        await client.ping();
        setStatus("success");
        notify.success("Appwrite ping successful", {
          description: "Dev auto-check completed.",
        });
      } catch (err) {
        setStatus("error");
        notify.error("Appwrite ping failed", {
          description:
            err instanceof AppwriteException
              ? `Appwrite error: ${err.message}`
              : "Check configuration.",
        });
      }
    })();
  }, []);

  /**
   * Trigger a client-side Appwrite ping and reflect the result in UI state
   * while showing toast feedback for the request lifecycle.
   */
  const handlePing = async () => {
    if (status === "loading") return;
    setStatus("loading");

    const pingPromise = client.ping();
    notify.promise(pingPromise, {
      loading: "Pinging Appwrite...",
      success: "Appwrite ping successful",
      error: (err) =>
        err instanceof AppwriteException
          ? `Appwrite ping failed: ${err.message}`
          : "Appwrite ping failed. Check configuration.",
    });

    try {
      await pingPromise;
      setStatus("success");
    } catch (err) {
      setStatus("error");
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6">
      <h1 className="text-2xl font-light">Appwrite Health Check</h1>
      <p className="text-sm text-[#56565C]">
        This page pings the Appwrite backend safely on the client. In
        development, it auto-checks once on load; in production, use the
        button below.
      </p>
      <button
        onClick={handlePing}
        className="cursor-pointer rounded-md bg-[#FD366E] px-3 py-1.5 text-white"
      >
        {status === "loading" ? "Pinging..." : "Ping Appwrite"}
      </button>
      <div className="mt-4 text-xs text-[#97979B]">
        <div>Endpoint: {process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT}</div>
        <div>Project ID: {process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID}</div>
      </div>
    </main>
  )
}
