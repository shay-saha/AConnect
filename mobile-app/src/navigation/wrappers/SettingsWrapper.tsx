import React, { useCallback } from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../types";
import SettingsScreen from "../../screens/SettingsScreen";

/**
 * Connect the settings screen to stack navigation actions.
 */
export default function SettingsWrapper() {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList, "Settings">>();

  /**
   * Return to the previous screen in the stack.
   */
  const onBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  /**
   * Re-enter the tab flow with onboarding requested.
   */
  const onStartOnboarding = useCallback(() => {
    navigation.navigate("MainTabs", { startOnboarding: true });
  }, [navigation]);

  return <SettingsScreen onBack={onBack} onStartOnboarding={onStartOnboarding} />;
}
