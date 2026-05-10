import React, { useCallback } from "react";
import { useNavigation, useIsFocused } from "@react-navigation/native";
import type { CompositeNavigationProp } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { MainTabParamList, RootStackParamList } from "../types";
import MyGroupScreen from "../../screens/MyGroupScreen";

type GroupNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, "Group">,
  NativeStackNavigationProp<RootStackParamList>
>;

/**
 * Bridge the group tab screen with navigation-aware callbacks.
 */
export default function GroupWrapper() {
  const navigation = useNavigation<GroupNavProp>();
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

  return <MyGroupScreen onOpenPost={handleOpenPost} isFocused={isFocused} />;
}
