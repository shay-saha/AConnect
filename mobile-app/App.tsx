import "./global.css";
import React, { useState, useEffect, useCallback } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, BackHandler, Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { NavigationContainer } from "@react-navigation/native";
import { AuthProvider, useAuth } from "./src/lib/AuthContext";
import LoginScreen from "./src/screens/LoginScreen";
import SignupScreen from "./src/screens/SignupScreen";
import JoinCommunityScreen from "./src/screens/JoinCommunityScreen";
import RootStack from "./src/navigation/RootStack";
import { initVault } from "./lib/db";
import { ensureDirExists } from "./utils/fileSystem";
import { cleanupOrphanedMedia } from "./services/storageManagement";

let vaultInitialized = false;
let vaultInitializing = false;
const GLOBAL_APP_FONT_FAMILY = "MiSans-Regular";

/**
 * Prepend the shared app font to an existing React Native style prop.
 */
const prependDefaultFontStyle = (existingStyle: any) => {
  const defaultFontStyle = { fontFamily: GLOBAL_APP_FONT_FAMILY };
  if (!existingStyle) return defaultFontStyle;
  return Array.isArray(existingStyle)
    ? [defaultFontStyle, ...existingStyle]
    : [defaultFontStyle, existingStyle];
};

/**
 * Apply the default MiSans font to Text and TextInput once at startup.
 */
const applyGlobalFontDefaults = () => {
  const textWithDefaults = Text as typeof Text & {
    defaultProps?: { style?: any };
    __globalMiSansApplied?: boolean;
  };
  if (!textWithDefaults.__globalMiSansApplied) {
    textWithDefaults.defaultProps = textWithDefaults.defaultProps || {};
    textWithDefaults.defaultProps.style = prependDefaultFontStyle(textWithDefaults.defaultProps.style);
    textWithDefaults.__globalMiSansApplied = true;
  }

  const textInputWithDefaults = TextInput as typeof TextInput & {
    defaultProps?: { style?: any };
    __globalMiSansApplied?: boolean;
  };
  if (!textInputWithDefaults.__globalMiSansApplied) {
    textInputWithDefaults.defaultProps = textInputWithDefaults.defaultProps || {};
    textInputWithDefaults.defaultProps.style = prependDefaultFontStyle(textInputWithDefaults.defaultProps.style);
    textInputWithDefaults.__globalMiSansApplied = true;
  }
};

applyGlobalFontDefaults();

/**
 * Choose between auth, onboarding, and the main app shell based on auth state.
 */
function AppNavigator() {
  const { user, membership, loading } = useAuth();
  const [showSignup, setShowSignup] = useState(false);

  useEffect(() => {
    if (!__DEV__) return;
    console.log("[E2E] AppNavigator state", {
      loading,
      hasUser: Boolean(user),
      hasMembership: Boolean(membership),
      showSignup,
    });
  }, [loading, membership, showSignup, user]);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    if (loading || user || !showSignup) return;

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      setShowSignup(false);
      return true;
    });

    return () => subscription.remove();
  }, [loading, showSignup, user]);

  if (loading) {
    return (
      <View className="flex-1 bg-[#000814] items-center justify-center">
        <ActivityIndicator size="large" color="#5eb3f8" />
        <Text className="text-slate-400 mt-4">Loading...</Text>
      </View>
    );
  }

  if (!user) {
    if (showSignup) {
      return <SignupScreen onSwitchToLogin={() => setShowSignup(false)} />;
    }
    return <LoginScreen onSwitchToSignup={() => setShowSignup(true)} />;
  }

  if (!membership) {
    return <JoinCommunityScreen />;
  }

  return <RootStack />;
}

/**
 * Bootstrap fonts, storage, and providers before rendering the app.
 */
export default function App() {
  const [isReady, setIsReady] = useState(false);
  const [initError, setInitError] = useState<Error | null>(null);
  const [fontsLoaded, fontsError] = useFonts({
    "MiSans-Regular": require("./assets/fonts/MiSans/MiSans-Regular.otf"),
    "TiemposText-Regular": require("./assets/fonts/TiemposText-Regular.otf"),
    "TiemposText-Medium": require("./assets/fonts/TiemposText-Medium.otf"),
  });

  /**
   * Initialize the local vault once and kick off background media cleanup.
   */
  const runInit = useCallback(async () => {
    if (vaultInitialized || vaultInitializing) {
      if (vaultInitialized) {
        setIsReady(true);
      }
      return;
    }

    vaultInitializing = true;
    setInitError(null);
    try {
      await Promise.all([initVault(), ensureDirExists()]);
      void cleanupOrphanedMedia().catch((e) =>
        console.warn("[Storage] orphan cleanup failed:", e)
      );
      vaultInitialized = true;
      setIsReady(true);
    } catch (error) {
      vaultInitialized = false;
      setIsReady(false);
      setInitError(error as Error);
    } finally {
      vaultInitializing = false;
    }
  }, []);

  useEffect(() => {
    runInit();
  }, [runInit]);

  useEffect(() => {
    if (fontsError) {
      console.warn("[Fonts] Failed to load custom fonts:", fontsError);
    }
  }, [fontsError]);

  const appBootReady = isReady && (fontsLoaded || !!fontsError);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AuthProvider>
          <NavigationContainer>
            <StatusBar style="light" />
            {!appBootReady ? (
              <View className="flex-1 bg-[#000814] items-center justify-center px-6">
                <ActivityIndicator size="large" color="#5eb3f8" />
                <Text className="text-slate-400 mt-4 text-center">
                  {initError
                    ? "Failed to initialize local storage."
                    : !isReady
                      ? "Preparing local storage..."
                      : "Loading fonts..."}
                </Text>
                {initError && (
                  <TouchableOpacity
                    onPress={runInit}
                    className="mt-4 px-5 py-2 rounded-full bg-[#01294D]"
                  >
                    <Text className="text-[#5eb3f8] text-sm">Retry</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <AppNavigator />
            )}
          </NavigationContainer>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
