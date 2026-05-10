import React, { useCallback } from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../types";
import EditProfileScreen from "../../screens/EditProfileScreen";

/**
 * Connect the edit profile screen to stack navigation.
 */
export default function EditProfileWrapper() {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList, "EditProfile">>();

  /**
   * Return to the previous screen in the stack.
   */
  const onBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  return <EditProfileScreen onBack={onBack} />;
}
