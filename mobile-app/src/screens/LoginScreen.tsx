import React, { useEffect, useState } from "react";
import {
  Alert,
  LayoutChangeEvent,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Linking,
} from "react-native";
import { useAuth } from "../lib/AuthContext";
import PasswordInput from "../components/PasswordInput";
import { getPasswordRecoveryUrl } from "./utils/authExternalLinks";

interface LoginScreenProps {
  onSwitchToSignup: () => void;
}

/**
 * Render the member login form with password recovery and signup entry points.
 */
export default function LoginScreen({ onSwitchToSignup }: LoginScreenProps) {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const passwordRecoveryUrl = getPasswordRecoveryUrl();

  useEffect(() => {
    if (!__DEV__) return;
    console.log("[E2E] LoginScreen mounted");
  }, []);

  const logLayout =
    (label: string) =>
    (event: LayoutChangeEvent) => {
      if (!__DEV__) return;
      const { x, y, width, height } = event.nativeEvent.layout;
      console.log(`[E2E] ${label} layout`, { x, y, width, height });
    };

  const handleForgotPassword = async () => {
    if (!passwordRecoveryUrl) {
      setError("Password recovery is not configured yet.");
      return;
    }

    try {
      const canOpen = await Linking.canOpenURL(passwordRecoveryUrl);
      if (!canOpen) {
        Alert.alert("Link unavailable", "Unable to open the password recovery page.");
        return;
      }
      await Linking.openURL(passwordRecoveryUrl);
    } catch (err: any) {
      setError(err?.message || "Failed to open the password recovery page.");
    }
  };

  /**
   * Validate credentials and sign the user in.
   */
  const handleLogin = async () => {
    const normalizedEmail = email.trim();
    const normalizedPassword = password.trim();

    if (!normalizedEmail || !normalizedPassword) {
      setError("Please fill in all fields");
      return;
    }

    setLoading(true);
    setError("");

    try {
      await login(normalizedEmail, normalizedPassword);
    } catch (err: any) {
      console.error("Login error:", err);
      setError(err.message || "Failed to login. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      testID="login-screen"
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-[#000814]"
    >
      <ScrollView
        testID="login-scroll-view"
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="px-6 py-8">
          <View className="mb-8">
            <Text className="text-3xl font-bold text-white text-center">
              AlumniConnect
            </Text>
            <Text className="text-slate-400 text-center mt-2">
              Sign in to your account
            </Text>
          </View>

          {error ? (
            <View className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 mb-4">
              <Text className="text-red-400 text-sm text-center">{error}</Text>
            </View>
          ) : null}

          <View className="space-y-4">
            <View>
              <Text className="text-slate-300 text-sm font-medium mb-2">
                Email
              </Text>
              <TextInput
                testID="login-email-input"
                value={email}
                onChangeText={setEmail}
                onLayout={logLayout("login-email-input")}
                placeholder="you@example.com"
                placeholderTextColor="#64748b"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                className="bg-[#0a1628] border border-white/10 rounded-lg px-4 py-3 text-white"
              />
            </View>

            <View className="mt-4">
              <Text className="text-slate-300 text-sm font-medium mb-2">
                Password
              </Text>
              <PasswordInput
                testID="login-password-input"
                value={password}
                onChangeText={setPassword}
                placeholder="••••••••"
                placeholderTextColor="#64748b"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <TouchableOpacity onPress={() => void handleForgotPassword()} className="mt-3 self-start">
              <Text className="text-[#5eb3f8] font-medium">Forgot password?</Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="login-submit-button"
              onPress={handleLogin}
              disabled={loading}
              className={`mt-6 bg-[#01294D] rounded-lg py-4 ${
                loading ? "opacity-50" : ""
              }`}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text className="text-white text-center font-semibold">
                  Sign In
                </Text>
              )}
            </TouchableOpacity>
          </View>

          <View className="mt-6 flex-row justify-center">
            <Text className="text-slate-400">Don't have an account? </Text>
            <TouchableOpacity onPress={onSwitchToSignup}>
              <Text className="text-[#5eb3f8] font-medium">Sign up</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
