import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  BackHandler,
  Platform,
  Linking,
} from "react-native";
import { useAuth } from "../lib/AuthContext";
import { databases, DATABASE_ID, PROFILES_COLLECTION_ID } from "../lib/appwrite";
import StorageSettingsScreen from "./settings/StorageSettingsScreen";
import ManageStorageScreen from "./settings/ManageStorageScreen";
import BlockedUsersScreen from "./BlockedUsersScreen";
import ProfileViewerScreen from "./ProfileViewerScreen";
import { Ionicons } from "@expo/vector-icons";
import { getBlockStats } from "../services/blocking";

interface SettingsScreenProps {
  onBack: () => void;
  onStartOnboarding?: () => void;
}

const MISANS_DOWNLOAD_URL = "https://hyperos.mi.com/font/en/download/";
const MISANS_LICENSE_URL = "https://hyperos.mi.com/font-download/MiSans%E5%AD%97%E4%BD%93%E7%9F%A5%E8%AF%86%E4%BA%A7%E6%9D%83%E8%AE%B8%E5%8F%AF%E5%8D%8F%E8%AE%AE.pdf";

/** Presents app settings, privacy tools, storage options, and onboarding reset controls. */
export default function SettingsScreen({ onBack, onStartOnboarding }: SettingsScreenProps) {
  const { user, profile, refreshProfile } = useAuth();
  const [resetting, setResetting] = useState(false);
  const [storageScreen, setStorageScreen] = useState<'main' | 'storage' | 'manage'| 'blocked'>('main');
  const [viewingBlockedProfileId, setViewingBlockedProfileId] = useState<string | null>(null);
  const [blockStats, setBlockStats] = useState<{ total: number; remaining: number } | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const hasCompletedOnboarding =
    profile?.onboardingStatus === "done" ||
    profile?.onboardingStatus === "needs_update";

  useEffect(() => {
    if (Platform.OS !== "android") return;

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (viewingBlockedProfileId) {
        setViewingBlockedProfileId(null);
        return true;
      }
      if (storageScreen === "manage") {
        setStorageScreen("storage");
        return true;
      }
      if (storageScreen === "storage") {
        setStorageScreen("main");
        return true;
      }
      return false;
    });

    return () => subscription.remove();
  }, [storageScreen, viewingBlockedProfileId]);

  useEffect(() => {
    if (storageScreen === 'main' && user) {
      fetchBlockStats();
    }
  }, [storageScreen, user]);

  /** Loads the current user's blocking totals for the privacy section. */
  const fetchBlockStats = async () => {
    if (!user) return;
    setLoadingStats(true);
    try {
      const result = await getBlockStats(user.$id);
      if (result.success && result.data) {
        setBlockStats({
          total: result.data.totalBlocked || 0,
          remaining: result.data.remaining || 0,
        });
      }
    } catch (error) {
      console.error("Error fetching block stats:", error);
    } finally {
      setLoadingStats(false);
    }
  };

  /** Resets onboarding progress and optionally relaunches the onboarding flow. */
  const handleResetOnboarding = async () => {
    Alert.alert(
      hasCompletedOnboarding ? "Reset Onboarding" : "Start Onboarding",
      hasCompletedOnboarding
        ? "This will reset your onboarding status and show the questionnaire again. Continue?"
        : "This will open the onboarding questionnaire. Continue?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: hasCompletedOnboarding ? "Reset" : "Start",
          style: hasCompletedOnboarding ? "destructive" : "default",
          onPress: async () => {
            if (!user) return;
            setResetting(true);
            try {
              await databases.updateDocument(
                DATABASE_ID,
                PROFILES_COLLECTION_ID,
                user.$id,
                {
                  onboardingStatus: "not_answered",
                  memberType: null,
                  tags: [],
                }
              );
              await refreshProfile();
              if (onStartOnboarding) {
                onStartOnboarding();
              } else {
                Alert.alert(
                  "Success",
                  hasCompletedOnboarding
                    ? "Onboarding reset! Go back to see the questionnaire."
                    : "Go back to start the questionnaire."
                );
              }
            } catch (err: any) {
              console.error("Failed to reset onboarding:", err);
              Alert.alert("Error", err?.message || "Failed to reset onboarding");
            } finally {
              setResetting(false);
            }
          },
        },
      ]
    );
  };

  /** Opens external legal reference links after checking device support. */
  const openExternalLink = async (url: string) => {
    try {
      const canOpen = await Linking.canOpenURL(url);
      if (!canOpen) {
        Alert.alert("Link unavailable", "Unable to open this link on your device.");
        return;
      }
      await Linking.openURL(url);
    } catch (error) {
      console.warn("Failed to open legal source link:", error);
      Alert.alert("Open link failed", "Please try again later.");
    }
  };

  if (viewingBlockedProfileId) {
    return (
      <ProfileViewerScreen
        userId={viewingBlockedProfileId}
        onBack={() => setViewingBlockedProfileId(null)}
      />
    );
  }

  if (storageScreen === 'blocked') {
    return (
      <BlockedUsersScreen
        onBack={() => setStorageScreen('main')}
        onViewProfile={(userId) => {
          setViewingBlockedProfileId(userId);
        }}
      />
    );
  }

  if (storageScreen === 'storage') {
    return (
      <StorageSettingsScreen
        onBack={() => setStorageScreen('main')}
        onManageChats={() => setStorageScreen('manage')}
      />
    );
  }

  if (storageScreen === 'manage') {
    return <ManageStorageScreen onBack={() => setStorageScreen('storage')} />;
  }

  return (
    <View className="flex-1 bg-[#000814]">
      <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4">
        <View className="flex-row items-center">
          <TouchableOpacity onPress={onBack} className="mr-4">
            <Text className="text-[#5eb3f8] text-lg">← Back</Text>
          </TouchableOpacity>
          <Text className="text-white font-bold text-xl">Settings</Text>
        </View>
      </View>

      <ScrollView className="flex-1 p-4">
        <View className="bg-[#050C19] border border-white/10 rounded-2xl p-6 mb-4">
          <View className="items-center mb-4">
            <Text className="text-4xl mb-2">🎓</Text>
            <Text className="text-white text-xl font-bold">AlumniConnect</Text>
            <Text className="text-[#5eb3f8] text-sm mt-1">Beta v2.0</Text>
          </View>

          <View className="h-px bg-white/10 my-4" />

          <Text className="text-slate-400 text-sm text-center leading-relaxed">
            Connect with your alumni network, join shuffle groups to meet new people,
            and stay updated with community announcements.
          </Text>
        </View>

        <View className="bg-[#050C19] border border-white/10 rounded-2xl p-6 mb-4">
          <Text className="text-white font-semibold text-lg mb-3">Privacy</Text>
          
          <TouchableOpacity
            onPress={() => setStorageScreen('blocked')}
            className="flex-row items-center justify-between py-3 border-b border-white/10"
          >
            <View className="flex-row items-center flex-1">
              <Ionicons name="shield-outline" size={22} color="#5eb3f8" />
              <View className="ml-3 flex-1">
                <Text className="text-slate-300">Blocked Users</Text>
                <Text className="text-slate-500 text-xs mt-1">
                  {loadingStats ? (
                    "Loading..."
                  ) : blockStats ? (
                    `${blockStats.total} blocked • ${blockStats.remaining} remaining`
                  ) : (
                    "Manage users you've blocked"
                  )}
                </Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#94a3b8" />
          </TouchableOpacity>

          <TouchableOpacity className="flex-row items-center justify-between py-3">
            <View className="flex-row items-center flex-1">
              <Ionicons name="eye-off-outline" size={22} color="#5eb3f8" />
              <View className="ml-3 flex-1">
                <Text className="text-slate-300">Online Status</Text>
                <Text className="text-slate-500 text-xs mt-1">Who can see when you're online</Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#94a3b8" />
          </TouchableOpacity>
        </View>

        <View className="bg-[#050C19] border border-white/10 rounded-2xl p-6 mb-4">
          <Text className="text-white font-semibold text-lg mb-3">Storage</Text>
          <Text className="text-slate-400 text-sm leading-relaxed">
            Manage downloaded chat media on your device, clear cache, and configure auto-download rules.
          </Text>
          <TouchableOpacity
            onPress={() => setStorageScreen('storage')}
            className="mt-4 bg-[#01294D] rounded-xl py-3 px-4 flex-row items-center justify-center"
          >
            <Text className="text-[#5eb3f8] font-medium">Open Storage</Text>
          </TouchableOpacity>
        </View>

        <View className="bg-[#050C19] border border-white/10 rounded-2xl p-6 mb-4">
          <Text className="text-white font-semibold text-lg mb-3">About Us</Text>
          <Text className="text-slate-300 text-sm leading-relaxed mb-4">
            AlumniConnect is designed to help alumni stay connected with their
            communities. Whether you graduated recently or years ago, our platform
            helps you:
          </Text>

          <View className="space-y-3">
            <View>
              <Text className="text-slate-300 text-sm">
                Meet fellow alumni through random shuffle groups
              </Text>
            </View>
            <View className="mt-3">
              <Text className="text-slate-300 text-sm">
                Stay updated with community news and announcements
              </Text>
            </View>
            <View className="mt-3">
              <Text className="text-slate-300 text-sm">
                Chat with your shuffle group and build lasting friendships
              </Text>
            </View>
            <View className="mt-3">
              <Text className="text-slate-300 text-sm">
                Direct message friends and expand your network
              </Text>
            </View>
          </View>
        </View>

        <View className="bg-[#050C19] border border-white/10 rounded-2xl p-6 mb-4">
          <Text className="text-white font-semibold text-lg mb-3">Legal</Text>

          <TouchableOpacity className="py-3 border-b border-white/5">
            <Text className="text-slate-300">Terms of Service</Text>
          </TouchableOpacity>

          <TouchableOpacity className="py-3 border-b border-white/5">
            <Text className="text-slate-300">Privacy Policy</Text>
          </TouchableOpacity>

          <TouchableOpacity className="py-3">
            <Text className="text-slate-300">Open Source Licenses</Text>
          </TouchableOpacity>

          <View className="mt-3 pt-3 border-t border-white/5">
            <Text className="text-slate-200 font-medium">MiSans Font Notice (Xiaomi)</Text>
            <Text className="text-slate-400 text-xs leading-relaxed mt-2">
              This product uses MiSans fonts. Xiaomi's MiSans Font Intellectual Property License Agreement
              requires software to clearly indicate MiSans usage.
            </Text>
            <Text className="text-slate-400 text-xs leading-relaxed mt-2">
              Key conditions include: no adaptation/redevelopment of MiSans font files, no standalone rental/
              sublicense/distribution/sale of MiSans font files, keeping the copyright notice and agreement
              with any MiSans font copies, and no illegal use.
            </Text>
            <Text className="text-slate-500 text-[11px] mt-2 leading-relaxed">
              Official sources:
            </Text>
            <TouchableOpacity onPress={() => openExternalLink(MISANS_DOWNLOAD_URL)} className="mt-1 py-1">
              <Text className="text-[#5eb3f8] text-[11px] underline">
                Xiaomi MiSans download page
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => openExternalLink(MISANS_LICENSE_URL)} className="py-1">
              <Text className="text-[#5eb3f8] text-[11px] underline">
                Xiaomi MiSans license agreement (PDF)
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <View className="bg-[#050C19] border border-orange-500/30 rounded-2xl p-6 mb-4">
          <Text className="text-orange-400 font-semibold text-lg mb-3">🛠 Developer Tools</Text>
          <Text className="text-slate-400 text-xs mb-4">These options are for testing purposes.</Text>

          <TouchableOpacity
            onPress={handleResetOnboarding}
            disabled={resetting}
            className="bg-orange-500/20 border border-orange-500/30 rounded-xl py-3 px-4 flex-row items-center justify-center"
          >
            {resetting ? (
              <ActivityIndicator size="small" color="#f97316" />
            ) : (
              <Text className="text-orange-400 font-medium">
                {hasCompletedOnboarding ? "Reset Onboarding Status" : "Start Onboarding"}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        <View className="items-center py-6">
          <Text className="text-slate-500 text-xs">
            Powered by Appwrite
          </Text>
          <Text className="text-slate-600 text-xs mt-1">
            Bond Bespoke Social App
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}
