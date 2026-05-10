import React, { useEffect } from "react";
import { View, Text, StyleSheet, ViewStyle, TextStyle, TouchableOpacity } from "react-native";
import Animated, {
    useSharedValue,
    useAnimatedStyle,
    withRepeat,
    withTiming,
    withSequence,
    Easing,
    interpolateColor,
    FadeIn,
    FadeOut,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import { getBotTouchableProps, shouldRenderBotLoadingState } from "./utils/botMessageBubbleHelpers";

interface BotMessageBubbleProps {
    isLoading: boolean;
    text: string;
    timestamp: string;
    style?: ViewStyle;
    onLongPress?: () => void;
    textStyle?: TextStyle;
}

/** Render inline bold spans inside bot message text using `**...**` markers. */
export const BoldText = ({ children, style }: { children: string; style?: any }) => {
    const parts = children.split(/(\*\*.*?\*\*)/g);
    return (
        <Text style={style}>
        {parts.map((part, index) => {
            if (part.startsWith("**") && part.endsWith("**")) {
            const clean = part.slice(2, -2);
            return (
                <Text key={index} style={[style, { fontWeight: "700" }]}>
                {clean}
                </Text>
            );
            } else {
            return <Text key={index}>{part}</Text>;
            }
        })}
        </Text>
    );
    };

/** Render the animated orb used for the bot loading state. */
const LiquidOrbAnimation = () => {
    const scale = useSharedValue(1);
    const rotate = useSharedValue(0);
    const morphX = useSharedValue(1);
    const morphY = useSharedValue(1);
    const colorProgress = useSharedValue(0);
    const glow = useSharedValue(0.5);

    useEffect(() => {
        scale.value = withRepeat(
            withSequence(
                withTiming(1.15, { duration: 800, easing: Easing.bezier(0.4, 0, 0.2, 1) }),
                withTiming(0.9, { duration: 800, easing: Easing.bezier(0.4, 0, 0.2, 1) })
            ),
            -1,
            true
        );

        rotate.value = withRepeat(
            withTiming(360, { duration: 4000, easing: Easing.linear }),
            -1,
            false
        );

        morphX.value = withRepeat(
            withSequence(
                withTiming(1.2, { duration: 1200, easing: Easing.bezier(0.4, 0, 0.2, 1) }),
                withTiming(0.85, { duration: 1000, easing: Easing.bezier(0.4, 0, 0.2, 1) })
            ),
            -1,
            true
        );

        morphY.value = withRepeat(
            withSequence(
                withTiming(0.85, { duration: 1000, easing: Easing.bezier(0.4, 0, 0.2, 1) }),
                withTiming(1.2, { duration: 1200, easing: Easing.bezier(0.4, 0, 0.2, 1) })
            ),
            -1,
            true
        );

        colorProgress.value = withRepeat(
            withTiming(1, { duration: 3000, easing: Easing.linear }),
            -1,
            true
        );

        glow.value = withRepeat(
            withSequence(
                withTiming(1, { duration: 1500, easing: Easing.bezier(0.4, 0, 0.2, 1) }),
                withTiming(0.3, { duration: 1500, easing: Easing.bezier(0.4, 0, 0.2, 1) })
            ),
            -1,
            true
        );
    }, []);

    const orbStyle = useAnimatedStyle(() => {
        const backgroundColor = interpolateColor(
            colorProgress.value,
            [0, 0.33, 0.66, 1],
            ["#8B5CF6", "#06B6D4", "#EC4899", "#8B5CF6"]
        );

        return {
            transform: [
                { scale: scale.value },
                { rotate: `${rotate.value}deg` },
                { scaleX: morphX.value },
                { scaleY: morphY.value },
            ],
            backgroundColor,
        };
    });

    const glowStyle = useAnimatedStyle(() => {
        const backgroundColor = interpolateColor(
            colorProgress.value,
            [0, 0.33, 0.66, 1],
            [
                "rgba(139, 92, 246, 0.4)",
                "rgba(6, 182, 212, 0.4)",
                "rgba(236, 72, 153, 0.4)",
                "rgba(139, 92, 246, 0.4)",
            ]
        );

        return {
            opacity: glow.value,
            backgroundColor,
            transform: [{ scale: scale.value * 1.8 }],
        };
    });

    const secondaryOrbStyle = useAnimatedStyle(() => {
        const backgroundColor = interpolateColor(
            colorProgress.value,
            [0, 0.33, 0.66, 1],
            ["#A78BFA", "#22D3EE", "#F472B6", "#A78BFA"]
        );

        return {
            transform: [
                { scale: scale.value * 0.6 },
                { rotate: `${-rotate.value * 1.5}deg` },
                { scaleX: morphY.value },
                { scaleY: morphX.value },
            ],
            backgroundColor,
        };
    });

    return (
        <View style={styles.orbContainer}>
            <Animated.View style={[styles.orbGlow, glowStyle]} />
            <Animated.View style={[styles.orb, orbStyle]} />
            <Animated.View style={[styles.secondaryOrb, secondaryOrbStyle]} />
            <View style={styles.orbHighlight} />
        </View>
    );
};

/** Render the glass-styled bubble that displays the bot response text. */
const GlassMessageBubble = ({
    text,
    timestamp,
    textStyle,
}: {
    text: string;
    timestamp: string;
    textStyle?: TextStyle;
}) => {
    return (
        <View style={styles.glassBubbleContainer}>
            <LinearGradient
                colors={[
                    "rgba(139, 92, 246, 0.25)",
                    "rgba(6, 182, 212, 0.15)",
                    "rgba(236, 72, 153, 0.2)",
                ]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.gradientBackground}
            />

            <BlurView intensity={20} tint="dark" style={styles.blurOverlay}>
                <BoldText style={styles.messageText}>{text}</BoldText>
                <Text style={styles.timestamp}>{timestamp}</Text>
            </BlurView>

            <LinearGradient
                colors={["rgba(255,255,255,0.3)", "rgba(255,255,255,0.05)"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.topBorderHighlight}
            />
        </View>
    );
};

/** Render either the animated bot loading state or the finished bot message bubble. */
export default function BotMessageBubble({
    isLoading,
    text,
    timestamp,
    style,
    onLongPress,
    textStyle,
}: BotMessageBubbleProps) {
    if (shouldRenderBotLoadingState(isLoading)) {
        return (
            <Animated.View
                entering={FadeIn.duration(400).springify()}
                exiting={FadeOut.duration(300)}
                style={[styles.loadingContainer, style]}
            >
                <View style={styles.orbWrapper}>
                    <LiquidOrbAnimation />
                </View>
            </Animated.View>
        );
    }

    const touchableProps = getBotTouchableProps(onLongPress);

    return (
        <TouchableOpacity {...touchableProps}>
            <Animated.View
                entering={FadeIn.duration(600).springify().damping(12).stiffness(100)}
                style={[styles.messageContainer, style]}
            >
                <GlassMessageBubble text={text} timestamp={timestamp} textStyle={textStyle} />
            </Animated.View>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    loadingContainer: {
        marginBottom: 4,
    },

    orbWrapper: {
        width: 156,
        height: 60,
        borderRadius: 14,
        borderTopLeftRadius: 3,
        overflow: "hidden",
        backgroundColor: "rgba(139, 92, 246, 0.08)",
        borderWidth: 1,
        borderColor: "rgba(139, 92, 246, 0.15)",
        justifyContent: "center",
        alignItems: "center",
    },

    orbContainer: {
        width: 50,
        height: 42,
        justifyContent: "center",
        alignItems: "center",
        position: "relative",
    },

    orbGlow: {
        position: "absolute",
        width: 38,
        height: 38,
        borderRadius: 19,
    },

    orb: {
        width: 28,
        height: 28,
        borderRadius: 14,
        position: "absolute",
    },

    secondaryOrb: {
        width: 16,
        height: 16,
        borderRadius: 8,
        position: "absolute",
        opacity: 0.7,
    },

    orbHighlight: {
        position: "absolute",
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: "rgba(255, 255, 255, 0.7)",
        top: 11,
        left: 18,
    },

    messageContainer: {
        marginBottom: 4,
        maxWidth: "85%",
    },

    glassBubbleContainer: {
        borderRadius: 14,
        borderTopLeftRadius: 3,
        overflow: "hidden",
        position: "relative",
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.1)",
    },

    gradientBackground: {
        position: "absolute",
        width: "100%",
        height: "100%",
    },

    blurOverlay: {
        paddingLeft: 11,
        paddingRight: 6,
        paddingVertical: 8,
    },

    topBorderHighlight: {
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height: 1,
    },

    messageText: {
        fontSize: 14,
        color: "#FFFFFF",
        lineHeight: 19,
    },

    timestamp: {
        fontSize: 10,
        color: "rgba(148, 163, 184, 0.8)",
        marginTop: 4,
        textAlign: "right",
    },
});
