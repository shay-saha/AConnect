import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { View, BackHandler, Platform, ToastAndroid } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useRoute, useNavigation, useIsFocused } from "@react-navigation/native";
import type { RouteProp } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Query } from "react-native-appwrite";

import type { MainTabParamList, RootStackParamList } from "./types";
import CustomTabBar from "./CustomTabBar";
import FeedWrapper from "./wrappers/FeedWrapper";
import GroupWrapper from "./wrappers/GroupWrapper";
import FriendsWrapper from "./wrappers/FriendsWrapper";
import BookingsWrapper from "./wrappers/BookingsWrapper";

import { useAuth } from "../lib/AuthContext";
import { events } from "../lib/events";
import { OnboardingModal, OnboardingUpdateBanner } from "../components";
import { parseOnboardingAnswers } from "../components/OnboardingModal";
import { isAlumniProfile } from "../lib/memberType";
import {
  databases,
  DATABASE_ID,
  ONBOARDING_FLOWS_COLLECTION_ID,
  BOOKINGS_COLLECTION_ID,
} from "../lib/appwrite";
import { expireMyPendingBookings } from "../services/bookings";

const Tab = createBottomTabNavigator<MainTabParamList>();

/**
 * Render the main tab shell with onboarding prompts and tab-level badges.
 */
export default function MainTabsScreen() {
  const { user, membership, profile, refreshProfile } = useAuth();
  const route = useRoute<RouteProp<RootStackParamList, "MainTabs">>();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const activeTabRef = useRef<string>("Feed");
  const [activeTabName, setActiveTabName] = useState("Feed");

  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showUpdateBanner, setShowUpdateBanner] = useState(false);
  const [latestFlowVersion, setLatestFlowVersion] = useState<number>(0);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [onboardingSkippedThisSession, setOnboardingSkippedThisSession] =
    useState(false);

  const [friendsHasDot, setFriendsHasDot] = useState(false);
  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  const [bookingsHasDot, setBookingsHasDot] = useState(false);
  const lastExpireCheckRef = useRef<number>(0);
  const lastBackPressRef = useRef<number>(0);

  const tabNavigationRef = useRef<any>(null);

  const previousAnswers = useMemo(
    () =>
      profile?.onboardingStatus === "not_answered"
        ? null
        : parseOnboardingAnswers(profile?.onboardingAnswers ?? null),
    [profile?.onboardingAnswers, profile?.onboardingStatus]
  );

  const startOnboarding = (route.params as any)?.startOnboarding;
  useEffect(() => {
    if (startOnboarding) {
      setOnboardingSkippedThisSession(false);
      navigation.setParams({ startOnboarding: undefined } as any);
    }
  }, [startOnboarding, navigation]);

  useEffect(() => {
    if (membership?.communityId) {
      checkForFlowUpdates();
    }
  }, [membership?.communityId]);

  useEffect(() => {
    if (profile && membership && latestFlowVersion > 0) {
      const userVersion = profile.onboardingVersion || 0;
      const hasNewerVersion = latestFlowVersion > userVersion;

      console.log("[App] Profile onboardingStatus:", profile.onboardingStatus);
      console.log("[App] Profile onboardingVersion:", userVersion);
      console.log("[App] Latest flow version:", latestFlowVersion);
      console.log("[App] Has newer version:", hasNewerVersion);
      console.log("[App] Community ID:", membership.communityId);

      if (
        !profile.onboardingStatus ||
        profile.onboardingStatus === "not_answered"
      ) {
        setShowOnboarding(!onboardingSkippedThisSession);
        setShowUpdateBanner(false);
      } else if (
        profile.onboardingStatus === "done" &&
        hasNewerVersion &&
        !bannerDismissed
      ) {
        setShowUpdateBanner(true);
        setShowOnboarding(false);
      } else if (profile.onboardingStatus === "needs_update") {
        setShowOnboarding(!onboardingSkippedThisSession);
        setShowUpdateBanner(false);
      } else {
        setShowOnboarding(false);
        if (!hasNewerVersion) {
          setShowUpdateBanner(false);
        }
      }
    }
  }, [
    profile,
    membership,
    latestFlowVersion,
    bannerDismissed,
    onboardingSkippedThisSession,
  ]);

  /**
   * Fetch the latest onboarding flow version for the current community.
   */
  const checkForFlowUpdates = async () => {
    if (!membership?.communityId) return;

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

      if (response.documents.length > 0) {
        const flowDoc = response.documents[0];
        console.log("[App] Found flow version:", flowDoc.version);
        setLatestFlowVersion(flowDoc.version || 1);
      } else {
        console.log("[App] No onboarding flow found for community");
        setLatestFlowVersion(0);
      }
    } catch (err) {
      console.error("[App] Failed to check flow version:", err);
    }
  };

  /**
   * Close onboarding UI and refresh the profile when a submission finishes.
   */
  const handleOnboardingComplete = async (options?: { skipped?: boolean }) => {
    setShowOnboarding(false);

    if (options?.skipped) {
      setOnboardingSkippedThisSession(true);
      return;
    }

    setOnboardingSkippedThisSession(false);
    setShowUpdateBanner(false);
    setBannerDismissed(false);
    await refreshProfile();
  };

  /**
   * Reopen onboarding from the update banner.
   */
  const handleBannerPress = () => {
    setShowUpdateBanner(false);
    setShowOnboarding(true);
  };

  /**
   * Hide the onboarding update banner for the rest of the session.
   */
  const handleBannerDismiss = () => {
    setShowUpdateBanner(false);
    setBannerDismissed(true);
  };

  const remindersStorageKey = useMemo(
    () => (user ? `conversationReminders_${user.$id}` : null),
    [user]
  );

  /**
   * Check whether any friendship reminder is due and should show a dot.
   */
  const checkFriendsDot = useCallback(async () => {
    if (!user || !remindersStorageKey) return;

    try {
      const raw = await AsyncStorage.getItem(remindersStorageKey);
      if (!raw) {
        setFriendsHasDot(false);
        return;
      }

      const reminders: Record<string, number> = JSON.parse(raw);
      const now = Date.now();
      let hasDueReminder = false;

      for (const [conversationId, intervalDays] of Object.entries(reminders)) {
        const lastInteractionRaw = await AsyncStorage.getItem(`lastInteractionAt:${conversationId}`);
        const lastInteractionMs = lastInteractionRaw ? new Date(lastInteractionRaw).getTime() : NaN;

        if (Number.isFinite(lastInteractionMs) && now - lastInteractionMs >= intervalDays * MS_PER_DAY) {
          hasDueReminder = true;
          break;
        }
      }

      setFriendsHasDot(hasDueReminder);
    } catch {
      setFriendsHasDot(false);
    }
  }, [remindersStorageKey, user]);

  useEffect(() => {
    if (!user) return;

    void checkFriendsDot();

    const unsubscribe = events.onRemindersChanged(() => {
      void checkFriendsDot();
    });

    return () => unsubscribe();
  }, [checkFriendsDot, user]);

  useEffect(() => {
    if (activeTabName === "Friends") {
      setFriendsHasDot(false);
    }
  }, [activeTabName]);

  const bookingsLastSeenKey = user?.$id
    ? `bookings:lastSeenUpdates:${user.$id}`
    : null;
  const meIsAlumni = isAlumniProfile(profile);

  /**
   * Record that booking updates have been seen on the bookings tab.
   */
  const markBookingsSeen = useCallback(async () => {
    if (!bookingsLastSeenKey) return;
    try {
      await AsyncStorage.setItem(bookingsLastSeenKey, new Date().toISOString());
    } catch {}
  }, [bookingsLastSeenKey]);

  /**
   * Check whether the bookings tab should display a pending-update dot.
   */
  const checkBookingsDot = useCallback(async () => {
    if (!user) return;

    try {
      const now = Date.now();
      if (now - lastExpireCheckRef.current > 120_000) {
        lastExpireCheckRef.current = now;
        await expireMyPendingBookings().catch(() => { });
      }

      if (meIsAlumni) {
        const res = await databases.listDocuments(
          DATABASE_ID,
          BOOKINGS_COLLECTION_ID,
          [
            Query.equal("AlumniId", user.$id),
            Query.equal("Status", "pending"),
            Query.orderDesc("$createdAt"),
            Query.limit(1),
          ]
        );
        setBookingsHasDot(
          (res?.documents?.length ?? 0) > 0 &&
          activeTabRef.current !== "Bookings"
        );
        return;
      }

      if (!bookingsLastSeenKey) {
        setBookingsHasDot(false);
        return;
      }

      const nowIso = new Date().toISOString();
      let lastSeenIso: string | null = null;
      try {
        lastSeenIso = await AsyncStorage.getItem(bookingsLastSeenKey);
      } catch {
        lastSeenIso = null;
      }

      if (!lastSeenIso) {
        try {
          await AsyncStorage.setItem(bookingsLastSeenKey, nowIso);
        } catch {}
        setBookingsHasDot(false);
        return;
      }

      const res = await databases.listDocuments(
        DATABASE_ID,
        BOOKINGS_COLLECTION_ID,
        [
          Query.equal("StudentId", user.$id),
          Query.equal("Status", ["confirmed", "approved", "rejected"]),
          Query.greaterThan("$updatedAt", lastSeenIso),
          Query.orderDesc("$updatedAt"),
          Query.limit(1),
        ]
      );
      setBookingsHasDot(
        (res?.documents?.length ?? 0) > 0 &&
        activeTabRef.current !== "Bookings"
      );
    } catch (err) {
      setBookingsHasDot(false);
    }
  }, [bookingsLastSeenKey, meIsAlumni, user]);

  useEffect(() => {
    if (!user || !membership) return;

    let cancelled = false;
    (async () => {
      if (cancelled) return;
      await checkBookingsDot();
    })();

    const id = setInterval(() => {
      void checkBookingsDot();
    }, 30_000);

    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [checkBookingsDot, membership, user]);

  useEffect(() => {
    if (activeTabName !== "Bookings") return;
    if (meIsAlumni) {
      setBookingsHasDot(false);
      return;
    }
    void markBookingsSeen().then(() => {
      setBookingsHasDot(false);
    });
  }, [activeTabName, markBookingsSeen, meIsAlumni]);

  const isFocused = useIsFocused();

  /**
   * Route Android back presses to the feed tab first, then require double-tap to exit.
   */
  useEffect(() => {
    if (Platform.OS !== "android" || !isFocused) return;

    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        const currentTab = activeTabRef.current;

        if (currentTab !== "Feed") {
          lastBackPressRef.current = 0;
          tabNavigationRef.current?.navigate("Feed");
          return true;
        }

        const now = Date.now();
        if (now - lastBackPressRef.current < 2000) {
          BackHandler.exitApp();
          return true;
        }

        lastBackPressRef.current = now;
        ToastAndroid.show(
          "back again to quit the app",
          ToastAndroid.SHORT
        );
        return true;
      }
    );

    return () => subscription.remove();
  }, [isFocused, activeTabName]);

  return (
    <View className="flex-1 bg-[#000814]">
      <OnboardingUpdateBanner
        visible={showUpdateBanner}
        onPress={handleBannerPress}
        onDismiss={handleBannerDismiss}
      />

      {user && membership && (
        <OnboardingModal
          visible={showOnboarding}
          communityId={membership.communityId}
          userId={user.$id}
          onComplete={handleOnboardingComplete}
          flowVersion={latestFlowVersion}
          previousAnswers={previousAnswers}
          existingMemberType={profile?.memberType}
        />
      )}

      <Tab.Navigator
        screenOptions={{
          headerShown: false,
          freezeOnBlur: true,
          sceneStyle: { backgroundColor: "#000814" },
          animation: "fade",
        }}
        screenListeners={{
          state: (e) => {
            const s = (e as any).data?.state;
            if (s) {
              const name = s.routes[s.index].name;
              activeTabRef.current = name;
              setActiveTabName(name);
              tabNavigationRef.current = (e as any).target
                ? undefined
                : undefined;
            }
          },
        }}
        tabBar={(props) => {
          tabNavigationRef.current = props.navigation;
          return (
            <CustomTabBar {...props} bookingsHasDot={bookingsHasDot} friendsHasDot={friendsHasDot} />
          );
        }}
      >
        <Tab.Screen name="Feed" component={FeedWrapper} />
        <Tab.Screen name="Group" component={GroupWrapper} />
        <Tab.Screen name="Friends" component={FriendsWrapper} />
        <Tab.Screen name="Bookings" component={BookingsWrapper} />
      </Tab.Navigator>
    </View>
  );
}
