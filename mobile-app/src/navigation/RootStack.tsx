import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import type { RootStackParamList } from "./types";

import MainTabsScreen from "./MainTabsScreen";
import SettingsWrapper from "./wrappers/SettingsWrapper";
import EditProfileWrapper from "./wrappers/EditProfileWrapper";
import ViewProfileWrapper from "./wrappers/ViewProfileWrapper";
import AdminChatWrapper from "./wrappers/AdminChatWrapper";

const Stack = createNativeStackNavigator<RootStackParamList>();

/**
 * Define the root native stack that wraps the tab shell and detail screens.
 */
export default function RootStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="MainTabs" component={MainTabsScreen} />
      <Stack.Screen name="Settings" component={SettingsWrapper} />
      <Stack.Screen name="EditProfile" component={EditProfileWrapper} />
      <Stack.Screen name="ViewProfile" component={ViewProfileWrapper} />
      <Stack.Screen name="AdminChat" component={AdminChatWrapper} />
    </Stack.Navigator>
  );
}
