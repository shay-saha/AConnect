import React, { useCallback } from "react";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RouteProp } from "@react-navigation/native";
import type { RootStackParamList } from "../types";
import ProfileViewerScreen from "../../screens/ProfileViewerScreen";

/**
 * Bind the profile viewer screen to its route params and actions.
 */
export default function ViewProfileWrapper() {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList, "ViewProfile">>();
  const route = useRoute<RouteProp<RootStackParamList, "ViewProfile">>();

  /**
   * Return to the previous screen in the stack.
   */
  const onBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  /**
   * Open a direct admin chat with the viewed profile.
   */
  const onMessage = useCallback(
    (targetUserId: string) => {
      navigation.navigate("AdminChat", { userId: targetUserId });
    },
    [navigation]
  );

  return (
    <ProfileViewerScreen
      userId={route.params.userId}
      onBack={onBack}
      onMessage={onMessage}
    />
  );
}
