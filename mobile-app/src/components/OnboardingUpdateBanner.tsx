import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";

interface OnboardingUpdateBannerProps {
  visible: boolean;
  onPress: () => void;
  onDismiss: () => void;
}

/** Show a dismissible banner when the onboarding questionnaire has changed. */
export default function OnboardingUpdateBanner({
  visible,
  onPress,
  onDismiss,
}: OnboardingUpdateBannerProps) {
  if (!visible) return null;

  return (
    <View style={styles.container}>
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.9}
        style={styles.banner}
      >
        <View className="flex-row items-center">
          <View className="w-10 h-10 rounded-full bg-[#5eb3f8]/20 items-center justify-center mr-3">
            <Text className="text-xl">📋</Text>
          </View>

          <View className="flex-1">
            <Text className="text-white font-semibold text-base">
              Questionnaire Updated!
            </Text>
            <Text className="text-[#5eb3f8] text-sm mt-0.5">
              Tap to update your profile tags
            </Text>
          </View>

          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation();
              onDismiss();
            }}
            className="w-8 h-8 rounded-full bg-white/10 items-center justify-center ml-2"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text className="text-white text-lg">×</Text>
          </TouchableOpacity>
        </View>

        <View className="mt-3 h-1 bg-white/10 rounded-full overflow-hidden">
          <View className="h-full w-1/3 bg-[#5eb3f8] rounded-full" />
        </View>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    elevation: 9999,
    paddingTop: 50,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  banner: {
    backgroundColor: "#01294D",
    borderWidth: 1,
    borderColor: "rgba(94, 179, 248, 0.3)",
    borderRadius: 12,
    padding: 16,
    shadowColor: "#5eb3f8",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 10,
  },
});
