import React from "react";
import { View, Text, TouchableOpacity } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";

interface CustomTabBarProps extends BottomTabBarProps {
  bookingsHasDot: boolean;
  friendsHasDot: boolean;
}

/**
 * Render the grid-style icon used for the feed tab.
 */
function FeedIcon({ active }: { active: boolean }) {
  const color = active ? "bg-[#5eb3f8]" : "bg-slate-400";
  return (
    <View className="w-6 h-6 items-center justify-center">
      <View className="flex-row">
        <View className={`w-2.5 h-2.5 rounded-sm mr-0.5 ${color}`} />
        <View className={`w-2.5 h-2.5 rounded-sm ${color}`} />
      </View>
      <View className="flex-row mt-0.5">
        <View className={`w-2.5 h-2.5 rounded-sm mr-0.5 ${color}`} />
        <View className={`w-2.5 h-2.5 rounded-sm ${color}`} />
      </View>
    </View>
  );
}

/**
 * Render the centered-dot icon used for the group tab.
 */
function GroupIcon({ active }: { active: boolean }) {
  const borderColor = active ? "border-[#5eb3f8]" : "border-slate-400";
  const dotColor = active ? "bg-[#5eb3f8]" : "bg-slate-400";
  return (
    <View className={`w-6 h-6 rounded-md border-2 items-center justify-center ${borderColor}`}>
      <View className={`w-2 h-2 rounded-full ${dotColor}`} />
    </View>
  );
}

/**
 * Render the friends tab icon with an optional unread indicator.
 */
function FriendsIcon({ active, hasDot }: { active: boolean; hasDot?: boolean }) {
  const style = active
    ? "border-[#5eb3f8] bg-[#050C19]"
    : "border-slate-400 bg-[#050C19]";
  return (
    <View className="w-6 h-6 relative">
      <View className="flex-row items-center justify-center">
        <View className={`w-4 h-4 rounded-full border-2 ${style}`} />
        <View className={`w-4 h-4 rounded-full border-2 -ml-2 ${style}`} />
      </View>
        {hasDot && (
          <View className="absolute -top-1 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-[#050C19]" />
        )}
    </View>
  );
}

/**
 * Render the bookings tab icon with an optional notification dot.
 */
function BookingsIcon({ active, hasDot }: { active: boolean; hasDot: boolean }) {
  const borderColor = active ? "border-[#5eb3f8]" : "border-slate-400";
  const lineColor = active ? "bg-[#5eb3f8]" : "bg-slate-400";
  return (
    <View className="relative">
      <View className={`w-6 h-6 rounded-md border-2 items-center justify-center ${borderColor}`}>
        <View className={`w-3 h-0.5 ${lineColor}`} />
        <View className={`w-3 h-0.5 mt-1 ${lineColor}`} />
      </View>
      {hasDot ? (
        <View className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-[#050C19]" />
      ) : null}
    </View>
  );
}

const TAB_CONFIG: Record<string, { label: string; Icon: React.FC<{ active: boolean; hasDot?: boolean }> }> = {
  Feed: { label: "Feed", Icon: FeedIcon },
  Group: { label: "My Group", Icon: GroupIcon },
  Friends: { label: "Friends", Icon: FriendsIcon },
};

/**
 * Render the custom bottom tab bar with route-specific icons and badges.
 */
export default function CustomTabBar({
  state,
  navigation,
  bookingsHasDot,
  friendsHasDot,
}: CustomTabBarProps) {
  const insets = useSafeAreaInsets();

  return (
    <View
      className="bg-[#050C19] border-t border-white/10 flex-row"
      style={{ paddingBottom: insets.bottom }}
    >
      {state.routes.map((route, index) => {
        const isActive = state.index === index;

        const onPress = () => {
          const event = navigation.emit({
            type: "tabPress",
            target: route.key,
            canPreventDefault: true,
          });
          if (!isActive && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params);
          }
        };

        if (route.name === "Bookings") {
          return (
            <TouchableOpacity
              key={route.key}
              onPress={onPress}
              className={`flex-1 py-4 items-center ${
                isActive ? "border-t-2 border-[#5eb3f8]" : ""
              }`}
            >
              <BookingsIcon active={isActive} hasDot={bookingsHasDot} />
              <Text
                className={`text-xs mt-1 ${
                  isActive ? "text-[#5eb3f8]" : "text-slate-400"
                }`}
              >
                Bookings
              </Text>
            </TouchableOpacity>
          );
        }

        const config = TAB_CONFIG[route.name];
        if (!config) return null;
        const { label, Icon } = config;

        const hasDot = route.name === "Friends" ? (friendsHasDot ?? false) : false;

        return (
          <TouchableOpacity
            key={route.key}
            onPress={onPress}
            className={`flex-1 py-4 items-center ${
              isActive ? "border-t-2 border-[#5eb3f8]" : ""
            }`}
          >
            <Icon active={isActive} hasDot={hasDot} />
            <Text
              className={`text-xs mt-1 ${
                isActive ? "text-[#5eb3f8]" : "text-slate-400"
              }`}
            >
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
