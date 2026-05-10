import React, { useCallback } from "react";
import { useNavigation, useIsFocused } from "@react-navigation/native";
import type { CompositeNavigationProp } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { MainTabParamList, RootStackParamList } from "../types";
import FriendsScreen from "../../screens/FriendsScreen";

type FriendsNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, "Friends">,
  NativeStackNavigationProp<RootStackParamList>
>;

/**
 * Bridge the friends tab screen with navigation-aware callbacks.
 */
export default function FriendsWrapper() {
  const navigation = useNavigation<FriendsNavProp>();
  const isFocused = useIsFocused();

  /**
   * Open a shared post inside the feed tab.
   */
  const handleOpenPost = useCallback(
    (postId: string) => {
      navigation.navigate("MainTabs", {
        screen: "Feed",
        params: { focusPostId: postId },
      });
    },
    [navigation]
  );

  return <FriendsScreen onOpenPost={handleOpenPost} isFocused={isFocused} />;
}
