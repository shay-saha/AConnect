import React, { useCallback } from "react";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { CompositeNavigationProp, RouteProp } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { MainTabParamList, RootStackParamList } from "../types";
import { useAuth } from "../../lib/AuthContext";
import FeedScreen from "../../screens/FeedScreen";

type FeedNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, "Feed">,
  NativeStackNavigationProp<RootStackParamList>
>;

/**
 * Connect the feed tab to navigation-driven profile and settings actions.
 */
export default function FeedWrapper() {
  const navigation = useNavigation<FeedNavProp>();
  const route = useRoute<RouteProp<MainTabParamList, "Feed">>();
  const { logout } = useAuth();

  const focusPostId = route.params?.focusPostId ?? null;

  /**
   * Clear the transient focused-post route param after it is consumed.
   */
  const onFocusHandled = useCallback(() => {
    navigation.setParams({ focusPostId: undefined });
  }, [navigation]);

  /**
   * Open an admin profile from the feed.
   */
  const onViewAdminProfile = useCallback(
    (userId: string) => {
      navigation.navigate("ViewProfile", { userId });
    },
    [navigation]
  );

  /**
   * Navigate to the edit profile screen.
   */
  const onEditProfile = useCallback(() => {
    navigation.navigate("EditProfile");
  }, [navigation]);

  /**
   * Navigate to the settings screen.
   */
  const onSettings = useCallback(() => {
    navigation.navigate("Settings");
  }, [navigation]);

  /**
   * Sign the current user out through the auth context.
   */
  const onSignOut = useCallback(async () => {
    await logout();
  }, [logout]);

  return (
    <FeedScreen
      onViewAdminProfile={onViewAdminProfile}
      onEditProfile={onEditProfile}
      onSettings={onSettings}
      onSignOut={onSignOut}
      focusPostId={focusPostId}
      onFocusHandled={onFocusHandled}
    />
  );
}
