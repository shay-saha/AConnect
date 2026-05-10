"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthProvider, useAuth } from "@/lib/auth/AuthContext";
import { resolveAuthenticatedRoute } from "@/lib/navigation/memberTabs";
import { FAMOUS_SAYINGS, pickNextSayingIndex } from "@/lib/welcome/sayings";

const LAST_SAYING_KEY = "mobile-web:last-saying-index";

function WelcomeContent() {
  const router = useRouter();
  const { user, membership, loading } = useAuth();
  const [sayingIndex, setSayingIndex] = useState(0);

  useEffect(() => {
    const previousRaw = window.sessionStorage.getItem(LAST_SAYING_KEY);
    const previous = previousRaw ? Number(previousRaw) : null;
    const safePrevious = Number.isInteger(previous) ? (previous as number) : null;
    const nextIndex = pickNextSayingIndex({
      previousIndex: safePrevious,
      total: FAMOUS_SAYINGS.length,
    });
    setSayingIndex(nextIndex);
    window.sessionStorage.setItem(LAST_SAYING_KEY, String(nextIndex));
  }, []);

  useEffect(() => {
    if (loading || !user) return;
    router.replace(resolveAuthenticatedRoute(Boolean(membership)));
  }, [loading, membership, router, user]);

  if (loading || user) {
    return (
      <main className="page">
        <section className="card">
          <p>Loading...</p>
        </section>
      </main>
    );
  }

  const saying = FAMOUS_SAYINGS[sayingIndex];

  return (
    <main className="welcome-page">
      <header className="welcome-header">
        <div className="welcome-logo-wrap" aria-hidden="true">
          <Image
            src="/university-of-glasgow-crest-vector.png"
            alt=""
            fill
            priority
            className="welcome-logo"
          />
        </div>
        <h1 className="welcome-wordmark">
          Alumni<span>Connect</span>
        </h1>
      </header>

      <section className="welcome-quote-card" aria-live="polite">
        <blockquote>{saying.quote}</blockquote>
        <p>{saying.author}</p>
      </section>

      <div className="welcome-cta-wrap">
        <Link href="/login" className="welcome-connect-btn">
          Connect
        </Link>
      </div>
    </main>
  );
}

export default function HomePage() {
  return (
    <AuthProvider>
      <WelcomeContent />
    </AuthProvider>
  );
}
