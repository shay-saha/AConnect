import React, { useState, useEffect, useRef } from "react";
import { View, Text, Animated, Easing, StyleSheet } from "react-native";

interface ShuffleClockProps {
  lastShuffleAt?: string | null;
  intervalDays?: number;
  className?: string;
}

/**
 * Animate the clock status indicator with a soft pulse.
 */
function PulseDot({ color }: { color: string }) {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.35,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );

    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return <Animated.View style={[styles.pulseDot, { backgroundColor: color, opacity }]} />;
}

/**
 * Show how long remains until the next scheduled shuffle.
 */
export function ShuffleClock({ lastShuffleAt, intervalDays, className = "" }: ShuffleClockProps) {
  const [timeRemaining, setTimeRemaining] = useState<{
    overdue: boolean;
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
    totalSeconds: number;
  } | null>(null);

  /**
   * Derive the next shuffle countdown from the last run and interval.
   */
  const calculateTimeRemaining = () => {
    if (!lastShuffleAt || !intervalDays || intervalDays <= 0) return null;

    const lastShuffle = new Date(lastShuffleAt);
    const nextShuffle = new Date(lastShuffle.getTime() + intervalDays * 24 * 60 * 60 * 1000);
    const now = new Date();
    const diffMs = nextShuffle.getTime() - now.getTime();

    if (diffMs <= 0) {
      return { 
        overdue: true, 
        days: 0, 
        hours: 0, 
        minutes: 0, 
        seconds: 0,
        totalSeconds: 0 
      };
    }

    const totalSeconds = Math.floor(diffMs / 1000);
    const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
    const hours = Math.floor((diffMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
    const minutes = Math.floor((diffMs % (60 * 60 * 1000)) / (60 * 1000));
    const seconds = Math.floor((diffMs % (60 * 1000)) / 1000);

    return { overdue: false, days, hours, minutes, seconds, totalSeconds };
  };

  useEffect(() => {
    const initial = calculateTimeRemaining();
    setTimeRemaining(initial);

    if (!initial || initial.overdue) return;

    const interval = setInterval(() => {
      const next = calculateTimeRemaining();
      setTimeRemaining(next);

      if (next?.overdue) {
        clearInterval(interval);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [lastShuffleAt, intervalDays]);


  if (!timeRemaining) return null;

  if (timeRemaining.overdue) {
    return (
      <View className={`flex-row items-center bg-orange-500/20 px-3 py-1.5 rounded-full ${className}`}>
        <PulseDot color="#fb923c" />
        <Text className="text-orange-400 text-xs font-medium">Shuffle overdue</Text>
      </View>
    );
  }

  let displayText = "";
  let iconColor = "#5eb3f8";
  
  if (timeRemaining.days > 0) {
    displayText = `${timeRemaining.days}d ${timeRemaining.hours}h`;
    iconColor = "#5eb3f8";
  } else if (timeRemaining.hours > 0) {
    displayText = `${timeRemaining.hours}h ${timeRemaining.minutes}m`;
    iconColor = "#5eb3f8";
  } else if (timeRemaining.minutes > 0) {
    displayText = `${timeRemaining.minutes}m ${timeRemaining.seconds}s`;
    iconColor = "#f59e0b";
  } else {
    displayText = `${timeRemaining.seconds}s`;
    iconColor = "#ef4444";
  }

  return (
    <View className={`flex-row items-center bg-[#01294D]/30 px-3 py-1.5 rounded-full ${className}`}>
      <PulseDot color={iconColor} />
      <Text className="text-white text-xs font-medium">
        Next shuffle: {displayText}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
    marginRight: 8,
  },
});
