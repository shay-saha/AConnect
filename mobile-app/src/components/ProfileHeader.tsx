import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  Pressable,
  ActivityIndicator,
  Alert,
} from "react-native";
import { Image } from "expo-image";

const IMAGE_CACHE_POLICY = "disk";
import { useAuth } from "../lib/AuthContext";
import {
  account,
  databases,
  DATABASE_ID,
  PROFILES_COLLECTION_ID,
} from "../lib/appwrite";

interface ProfileHeaderProps {
  onEditProfile: () => void;
  onSettings: () => void;
  onSignOut: () => void;
}

/**
 * Show the current user's avatar button and profile actions menu.
 */
export default function ProfileHeader({
  onEditProfile,
  onSettings,
  onSignOut,
}: ProfileHeaderProps) {
  const { user, profile } = useAuth();
  const [menuVisible, setMenuVisible] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (profile) {
      setAvatarUrl(profile.avatarUrl || null);
      setDisplayName(profile.displayName || "");
      setLoading(false);
    } else if (user) {
      fetchProfile();
    }
  }, [profile, user]);

  /**
   * Load the latest profile document and recreate it if it is missing.
   */
  const fetchProfile = async () => {
    if (!user) return;
    try {
      const profileDoc = await databases.getDocument(
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        user.$id
      );
      setAvatarUrl(profileDoc.avatarUrl || null);
      setDisplayName(profileDoc.displayName || "");
    } catch (error: any) {
      if (error?.code === 404 || error?.message?.includes("not found")) {
        try {
          const created = await databases.createDocument(
            DATABASE_ID,
            PROFILES_COLLECTION_ID,
            user.$id,
            {
              displayName: user.name || "User",
              bio: "",
              avatarUrl: null,
              status: "online",
            }
          );
          setAvatarUrl(created.avatarUrl || null);
          setDisplayName(created.displayName || "");
        } catch (createErr: any) {
          console.error("Failed to self-heal profile:", createErr);
        }
      } else {
        console.error("Error fetching profile:", error);
      }
    } finally {
      setLoading(false);
    }
  };

  /**
   * Confirm and perform sign-out while tolerating already-expired sessions.
   */
  const handleSignOut = () => {
    Alert.alert(
      "Sign Out",
      "Are you sure you want to sign out?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Sign Out",
          style: "destructive",
          onPress: async () => {
            setMenuVisible(false);
            try {
              await account.deleteSession("current");
              onSignOut();
            } catch (error: any) {
              if (error?.message?.includes("missing scopes") || error?.code === 401 || error?.code === 403) {
                console.warn("No active session; treating as signed out.");
                onSignOut();
              } else {
                console.error("Error signing out:", error);
              }
            }
          },
        },
      ]
    );
  };

  /**
   * Close the menu before dispatching one of the profile actions.
   */
  const handleMenuOption = (action: () => void) => {
    setMenuVisible(false);
    action();
  };

  if (loading) {
    return (
      <View className="w-10 h-10 rounded-full bg-[#01294D] items-center justify-center">
        <ActivityIndicator size="small" color="#5eb3f8" />
      </View>
    );
  }

  return (
    <>
      <TouchableOpacity
        testID="profile-menu-button"
        onPress={() => setMenuVisible(true)}
        className="w-10 h-10 rounded-full overflow-hidden"
      >
        {avatarUrl ? (
          <Image
            source={{ uri: avatarUrl }}
            style={{ width: "100%", height: "100%" }}
            contentFit="cover"
            cachePolicy={IMAGE_CACHE_POLICY}
            transition={200}
          />
        ) : (
          <View className="w-full h-full bg-[#01294D] items-center justify-center">
            <Text className="text-[#5eb3f8] text-lg font-bold">
              {displayName.charAt(0)?.toUpperCase() || "?"}
            </Text>
          </View>
        )}
      </TouchableOpacity>

      <Modal
        visible={menuVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuVisible(false)}
      >
        <Pressable
          className="flex-1"
          onPress={() => setMenuVisible(false)}
        >
          <View className="flex-1">
            <View className="absolute top-24 right-4 bg-[#050C19] border border-white/10 rounded-xl shadow-2xl overflow-hidden min-w-[180px]">
              <View className="px-4 py-3 border-b border-white/10 flex-row items-center">
                {avatarUrl ? (
                  <Image
                    source={{ uri: avatarUrl }}
                    style={{ width: 40, height: 40, borderRadius: 20, marginRight: 12 }}
                    contentFit="cover"
                    cachePolicy={IMAGE_CACHE_POLICY}
                    transition={200}
                  />
                ) : (
                  <View className="w-10 h-10 rounded-full bg-[#01294D] items-center justify-center mr-3">
                    <Text className="text-[#5eb3f8] font-bold">
                      {displayName.charAt(0)?.toUpperCase() || "?"}
                    </Text>
                  </View>
                )}
                <View className="flex-1">
                  <Text className="text-white font-medium" numberOfLines={1}>
                    {displayName || "User"}
                  </Text>
                  <Text className="text-slate-400 text-xs" numberOfLines={1}>
                    {user?.email}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => handleMenuOption(onEditProfile)}
                className="px-4 py-3 border-b border-white/5"
              >
                <Text className="text-white">Edit Profile</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => handleMenuOption(onSettings)}
                className="px-4 py-3 border-b border-white/5"
              >
                <Text className="text-white">Settings</Text>
              </TouchableOpacity>

              <TouchableOpacity
                testID="profile-signout-button"
                onPress={handleSignOut}
                className="px-4 py-3"
              >
                <Text className="text-red-400">Sign Out</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}
