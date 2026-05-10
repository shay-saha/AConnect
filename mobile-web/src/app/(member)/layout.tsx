"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { databases, Query } from "@/lib/appwrite";
import { AuthProvider, useAuth } from "@/lib/auth/AuthContext";
import MemberBottomTabs from "@/components/navigation/MemberBottomTabs";
import {
  DATABASE_ID,
  ONBOARDING_FLOWS_COLLECTION_ID,
} from "@/lib/collections";
import { shouldShowMemberTabs } from "@/lib/navigation/memberTabs";
import OnboardingModal from "@/components/onboarding/OnboardingModal";
import OnboardingUpdateBanner from "@/components/onboarding/OnboardingUpdateBanner";
import {
  deriveOnboardingVisibility,
  parseOnboardingAnswers,
} from "@/components/onboarding/onboardingFlowLogic";

function MemberLayoutContent({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, profile, membership, loading, refreshProfile } = useAuth();
  const [latestFlowVersion, setLatestFlowVersion] = useState(0);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showUpdateBanner, setShowUpdateBanner] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const showTabs = shouldShowMemberTabs(pathname);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (loading || !user) return;
    if (!membership && pathname !== "/join") {
      router.replace("/join");
    }
  }, [loading, user, membership, pathname, router]);

  const checkForFlowUpdates = useCallback(async () => {
    if (!membership?.communityId) {
      setLatestFlowVersion(0);
      return;
    }
    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        ONBOARDING_FLOWS_COLLECTION_ID,
        [
          Query.equal("communityId", membership.communityId),
          Query.orderDesc("version"),
          Query.limit(1),
        ]
      );
      const flowDoc = response.documents?.[0] as { version?: number } | undefined;
      setLatestFlowVersion(flowDoc?.version || 0);
    } catch (error) {
      console.warn("[member-layout] failed to fetch onboarding flow version:", error);
      setLatestFlowVersion(0);
    }
  }, [membership?.communityId]);

  useEffect(() => {
    if (!membership?.communityId) return;
    void checkForFlowUpdates();
  }, [membership?.communityId, checkForFlowUpdates]);

  useEffect(() => {
    if (!profile || !membership) {
      setShowOnboarding(false);
      setShowUpdateBanner(false);
      return;
    }

    const next = deriveOnboardingVisibility({
      status: profile.onboardingStatus,
      userVersion: profile.onboardingVersion || 0,
      latestFlowVersion,
      bannerDismissed,
    });

    setShowOnboarding(next.showModal);
    setShowUpdateBanner(next.showBanner);
  }, [profile, membership, latestFlowVersion, bannerDismissed]);

  const previousAnswers = useMemo(
    () =>
      profile?.onboardingStatus === "not_answered"
        ? null
        : parseOnboardingAnswers(profile?.onboardingAnswers ?? null),
    [profile?.onboardingAnswers, profile?.onboardingStatus]
  );

  const handleOnboardingComplete = async () => {
    setShowOnboarding(false);
    setShowUpdateBanner(false);
    setBannerDismissed(false);
    await refreshProfile();
  };

  if (loading || !user) {
    return (
      <main className="page">
        <section className="card">
          <p>Loading session...</p>
        </section>
      </main>
    );
  }

  return (
    <>
      <OnboardingUpdateBanner
        visible={showUpdateBanner}
        onPress={() => {
          setShowUpdateBanner(false);
          setShowOnboarding(true);
        }}
        onDismiss={() => {
          setShowUpdateBanner(false);
          setBannerDismissed(true);
        }}
      />

      {membership ? (
        <OnboardingModal
          visible={showOnboarding}
          communityId={membership.communityId}
          userId={user.$id}
          flowVersion={latestFlowVersion}
          previousAnswers={previousAnswers}
          onComplete={handleOnboardingComplete}
        />
      ) : null}

      <div className="member-shell">
        <div className={showTabs ? "member-shell-content with-tabs" : "member-shell-content"}>
          {children}
        </div>
        {showTabs ? <MemberBottomTabs /> : null}
      </div>
    </>
  );
}

export default function MemberLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <AuthProvider>
      <MemberLayoutContent>{children}</MemberLayoutContent>
    </AuthProvider>
  );
}
