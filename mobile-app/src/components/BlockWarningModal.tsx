import React from "react";
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

interface BlockWarningModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: () => void;
  friendName: string;
  isFriend?: boolean;
  loading?: boolean;
}

/** Present the consequences of blocking a user and confirm the action. */
export default function BlockWarningModal({
  visible,
  onClose,
  onConfirm,
  friendName,
  isFriend = false,
  loading = false,
}: BlockWarningModalProps) {
  const title = isFriend ? "Block Friend?" : "Block User?";
  const intro = isFriend
    ? `${friendName} is currently your friend. Blocking will:`
    : `Blocking ${friendName} will:`;
  const consequences = isFriend
    ? [
        "Remove this friendship immediately",
        "Prevent either of you from sending friend requests",
        "Ensure you're never in the same shuffle group again",
      ]
    : [
        "Prevent either of you from sending friend requests",
        "Ensure you're not placed in the same shuffle group again",
      ];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-black/60 items-center justify-center px-6">
        <View className="w-full bg-[#050C19] border border-white/10 rounded-2xl overflow-hidden">
          <View className="bg-red-500/20 px-4 py-4 items-center border-b border-white/10">
            <View className="w-14 h-14 rounded-full bg-red-500/30 items-center justify-center mb-2">
              <Ionicons name="warning" size={32} color="#ef4444" />
            </View>
            <Text className="text-white text-xl font-bold">{title}</Text>
          </View>

          <View className="px-4 py-6">
            <Text className="text-slate-300 text-center text-base leading-6">
              {intro}
            </Text>

            <View className="mt-4 space-y-3">
              {consequences.map((item) => (
                <View key={item} className="flex-row items-start">
                  <View className="w-6 h-6 rounded-full bg-red-500/20 items-center justify-center mr-3 mt-0.5">
                    <Text className="text-red-400 text-sm">•</Text>
                  </View>
                  <Text className="text-slate-300 flex-1">
                    {item}
                  </Text>
                </View>
              ))}
            </View>

            <Text className="text-slate-400 text-sm text-center mt-6">
              You can unblock this user later from your blocked users list.
            </Text>
          </View>

          <View className="flex-row border-t border-white/10">
            <TouchableOpacity
              onPress={onClose}
              disabled={loading}
              className="flex-1 py-4 items-center border-r border-white/10"
              activeOpacity={0.7}
            >
              <Text className="text-slate-300 font-semibold">Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onConfirm}
              disabled={loading}
              className="flex-1 py-4 items-center bg-red-500/20"
              activeOpacity={0.7}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#ef4444" />
              ) : (
                <Text className="text-red-400 font-semibold">Block</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
