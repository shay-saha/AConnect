import React, { useCallback, useEffect } from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { useNavigation, useRoute } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RouteProp } from "@react-navigation/native";
import type { RootStackParamList } from "../types";
import { useAuth } from "../../lib/AuthContext";
import ChatScreen from "../../screens/ChatScreen";

/**
 * Wrap the direct admin chat screen with route-driven conversation state.
 */
export default function AdminChatWrapper() {
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList, "AdminChat">>();
  const route = useRoute<RouteProp<RootStackParamList, "AdminChat">>();
  const { user, membership } = useAuth();

  /**
   * Return to the previous screen in the stack.
   */
  const onBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  /**
   * Open a shared post inside the main feed tab.
   */
  const handleOpenSharedPost = useCallback(
    (postId: string) => {
      navigation.navigate("MainTabs", {
        screen: "Feed",
        params: { focusPostId: postId },
      });
    },
    [navigation]
  );

  /**
   * Leave the screen if the signed-in user is no longer available.
   */
  useEffect(() => {
    if (!user) {
      navigation.goBack();
    }
  }, [user, navigation]);

  if (!user) {
    return null;
  }

  const targetUserId = route.params.userId;
  const conversationId = `dm_${[user.$id, targetUserId].sort().join("_")}`;

  return (
    <View className="flex-1 bg-[#000814]">
      <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4 flex-row items-center">
        <TouchableOpacity onPress={onBack}>
          <Text className="text-[#5eb3f8] text-lg">{"\u2190"} Back</Text>
        </TouchableOpacity>
        <Text className="text-white font-bold text-lg ml-3">Chat with Admin</Text>
      </View>
      <ChatScreen
        conversationId={conversationId}
        communityId={membership?.communityId}
        onOpenPost={handleOpenSharedPost}
      />
    </View>
  );
}
