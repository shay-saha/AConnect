import React from "react";
import { Image, Text, View, type StyleProp, type ViewStyle } from "react-native";

type ProfileStatus = "online" | "busy" | "offline";

const STATUS_DOT_CLASSES: Record<ProfileStatus, string> = {
  online: "bg-emerald-400",
  busy: "bg-amber-400",
  offline: "bg-red-400",
};

export function normalizeProfileStatus(value: unknown): ProfileStatus {
  const key = String(value || "").toLowerCase();
  if (key === "away") return "busy";
  if (key === "busy" || key === "offline") return key;
  return "online";
}

interface ProfileAvatarProps {
  avatarUrl?: string | null;
  displayName?: string | null;
  status?: unknown;
  size?: number;
  containerClassName?: string;
  style?: StyleProp<ViewStyle>;
  showStatus?: boolean;
}

export default function ProfileAvatar({
  avatarUrl,
  displayName,
  status,
  size = 40,
  containerClassName,
  style,
  showStatus = true,
}: ProfileAvatarProps) {
  const initial = displayName?.charAt(0)?.toUpperCase() || "?";
  const normalizedStatus = normalizeProfileStatus(status);
  const dotClassName = STATUS_DOT_CLASSES[normalizedStatus];

  const outerDotSize = Math.max(10, Math.round(size * 0.28));
  const innerDotSize = Math.max(6, outerDotSize - 4);
  const textSize = Math.max(12, Math.round(size * 0.38));

  return (
    <View
      className={`relative ${containerClassName || ""}`}
      style={[{ width: size, height: size }, style]}
    >
      {avatarUrl ? (
        <Image
          source={{ uri: avatarUrl }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          resizeMode="cover"
        />
      ) : (
        <View
          className="bg-[#01294D] items-center justify-center"
          style={{ width: size, height: size, borderRadius: size / 2 }}
        >
          <Text
            className="text-[#5eb3f8] font-bold"
            style={{ fontSize: textSize }}
          >
            {initial}
          </Text>
        </View>
      )}

      {showStatus && (
        <View
          className="absolute bg-[#000814] items-center justify-center border border-white/10"
          style={[
            { bottom: 0, right: 0 },
            {
              width: outerDotSize,
              height: outerDotSize,
              borderRadius: outerDotSize / 2,
            },
          ]}
        >
          <View
            className={dotClassName}
            style={{
              width: innerDotSize,
              height: innerDotSize,
              borderRadius: innerDotSize / 2,
            }}
          />
        </View>
      )}
    </View>
  );
}
