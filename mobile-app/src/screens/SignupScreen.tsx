import React, { useEffect, useState } from "react";
import {
  Alert,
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
import {
  isAllowedUniversityEmail,
  isValidEmailFormat,
  sanitizeSignupPayload,
  validateSignupFields,
} from "./utils/signupValidation";
import { getManualSignupUrl } from "./utils/authExternalLinks";

interface SignupScreenProps {
  onSwitchToLogin: () => void;
}

const RESEND_COOLDOWN_SECONDS = 60;
const MANUAL_REVIEW_INTRO = "No longer have access to your institutional email?";
const MANUAL_REVIEW_ACTION = "Click here to apply for manual signup.";

/** Guides new users through verification-code signup before account activation. */
export default function SignupScreen({ onSwitchToLogin }: SignupScreenProps) {
  const { signup, verifySignupOtp } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [challenge, setChallenge] = useState<{
    userId: string;
    email: string;
    expire: string;
    phrase: string;
  } | null>(null);
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [resendCooldownSeconds, setResendCooldownSeconds] = useState(0);
  const manualSignupUrl = getManualSignupUrl();
  const showManualReviewHelp =
    !challenge && Boolean(error) && isValidEmailFormat(email) && !isAllowedUniversityEmail(email);

  useEffect(() => {
    if (resendCooldownSeconds <= 0) {
      return undefined;
    }

    const timer = setTimeout(() => {
      setResendCooldownSeconds((current) => current - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [resendCooldownSeconds]);

  /** Validates the form and requests a fresh email verification code. */
  const handleRequestOtp = async () => {
    if (challenge && resendCooldownSeconds > 0) {
      setError(`Please wait ${resendCooldownSeconds}s before requesting a new code.`);
      return;
    }

    const validationError = validateSignupFields({
      displayName,
      email,
      password,
      confirmPassword,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    const payload = sanitizeSignupPayload({ displayName, email, password });
    setLoading(true);
    setError("");

    try {
      const nextChallenge = await signup(
        payload.email,
        payload.password,
        payload.displayName
      );
      setChallenge(nextChallenge);
      setOtp("");
      setResendCooldownSeconds(RESEND_COOLDOWN_SECONDS);
    } catch (err: any) {
      console.error("Signup error:", err);
      setError(err.message || "Failed to send verification code. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  /** Verifies the entered code and completes account creation. */
  const handleVerifyOtp = async () => {
    if (!challenge) return;
    if (!otp.trim()) {
      setError("Enter the verification code sent to your email");
      return;
    }

    const payload = sanitizeSignupPayload({ displayName, email, password });
    setLoading(true);
    setError("");

    try {
      await verifySignupOtp({
        userId: challenge.userId,
        email: challenge.email,
        otp: otp.trim(),
        password: payload.password,
        displayName: payload.displayName,
      });
    } catch (err: any) {
      console.error("OTP verification error:", err);
      setError(err.message || "Failed to verify your email. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  /** Runs the correct primary action for the current signup step. */
  const handleSignup = async () => {
    if (challenge) {
      await handleVerifyOtp();
      return;
    }
    await handleRequestOtp();
  };

  /** Clears the active challenge so the user can restart with another email. */
  const handleChangeEmail = () => {
    setChallenge(null);
    setOtp("");
    setError("");
    setResendCooldownSeconds(0);
  };

  /** Opens the manual-review signup flow for unsupported email cases. */
  const openManualSignup = async () => {
    if (!manualSignupUrl) {
      setError("Manual signup review is not configured yet.");
      return;
    }

    try {
      const canOpen = await Linking.canOpenURL(manualSignupUrl);
      if (!canOpen) {
        Alert.alert("Link unavailable", "Unable to open the manual signup page.");
        return;
      }
      await Linking.openURL(manualSignupUrl);
    } catch (err: any) {
      setError(err?.message || "Failed to open the manual signup page.");
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-[#000814]"
    >
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="px-6 py-8">
          <View className="mb-8">
            <Text className="text-3xl font-bold text-white text-center">
              Join AlumniConnect
            </Text>
            <Text className="text-slate-400 text-center mt-2">
              {challenge
                ? `Please enter the code we sent to\n${challenge.email}`
                : "Create your account to get started"}
            </Text>
          </View>

          {error ? (
            <View className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 mb-4">
              <Text className="text-red-400 text-sm text-center">{error}</Text>
            </View>
          ) : null}
          {showManualReviewHelp ? (
            <TouchableOpacity
              onPress={() => void openManualSignup()}
              className="bg-sky-500/10 border border-sky-500/20 rounded-lg p-3 mb-4"
            >
              <Text className="text-sm text-center">
                <Text className="text-sky-200">{MANUAL_REVIEW_INTRO} </Text>
                <Text className="text-[#5eb3f8] font-semibold underline">
                  {MANUAL_REVIEW_ACTION}
                </Text>
              </Text>
            </TouchableOpacity>
          ) : null}

          <View className="space-y-4">
            {challenge ? (
              <>
                {challenge.phrase ? (
                  <View className="bg-sky-500/10 border border-sky-500/20 rounded-lg p-3">
                    <Text className="text-sky-200 text-sm text-center">
                      Email security phrase: {challenge.phrase}
                    </Text>
                  </View>
                ) : null}

                <View className="mt-4">
                  <Text className="text-slate-300 text-sm font-medium mb-2">
                    Verification Code
                  </Text>
                  <TextInput
                    value={otp}
                    onChangeText={setOtp}
                    placeholder="Enter the code from your email"
                    placeholderTextColor="#64748b"
                    keyboardType="number-pad"
                    autoCapitalize="none"
                    autoCorrect={false}
                    className="bg-[#0a1628] border border-white/10 rounded-lg px-4 py-3 text-white"
                  />
                </View>

                <View className="mt-4 flex-row justify-between">
                  <TouchableOpacity
                    onPress={() => void handleRequestOtp()}
                    disabled={loading || resendCooldownSeconds > 0}
                  >
                    <Text
                      className={`font-medium ${
                        resendCooldownSeconds > 0 ? "text-slate-500" : "text-[#5eb3f8]"
                      }`}
                    >
                      {resendCooldownSeconds > 0
                        ? `Resend code in ${resendCooldownSeconds}s`
                        : "Resend code"}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleChangeEmail} disabled={loading}>
                    <Text className="text-slate-300 font-medium">Use different email</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <View>
                  <Text className="text-slate-300 text-sm font-medium mb-2">
                    Display Name
                  </Text>
                  <TextInput
                    value={displayName}
                    onChangeText={setDisplayName}
                    placeholder="Your name"
                    placeholderTextColor="#64748b"
                    autoCapitalize="words"
                    className="bg-[#0a1628] border border-white/10 rounded-lg px-4 py-3 text-white"
                  />
                </View>

                <View className="mt-4">
                  <Text className="text-slate-300 text-sm font-medium mb-2">
                    Email
                  </Text>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    placeholder="you@example.com"
                    placeholderTextColor="#64748b"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    className="bg-[#0a1628] border border-white/10 rounded-lg px-4 py-3 text-white"
                  />
                </View>
                {!showManualReviewHelp ? (
                  <TouchableOpacity onPress={() => void openManualSignup()} className="mt-3">
                    <Text className="text-sm text-center">
                      <Text className="text-slate-400">{MANUAL_REVIEW_INTRO} </Text>
                      <Text className="text-[#5eb3f8] font-semibold underline">
                        {MANUAL_REVIEW_ACTION}
                      </Text>
                    </Text>
                  </TouchableOpacity>
                ) : null}

                <View className="mt-4">
                  <Text className="text-slate-300 text-sm font-medium mb-2">
                    Password
                  </Text>
                  <PasswordInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder="••••••••"
                    placeholderTextColor="#64748b"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <Text className="text-slate-400 text-xs mt-2">
                    Must include uppercase, lowercase, and a special character.
                  </Text>
                </View>

                <View className="mt-4">
                  <Text className="text-slate-300 text-sm font-medium mb-2">
                    Confirm Password
                  </Text>
                  <PasswordInput
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    placeholder="••••••••"
                    placeholderTextColor="#64748b"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
              </>
            )}

            <TouchableOpacity
              onPress={handleSignup}
              disabled={loading}
              className={`mt-6 bg-[#01294D] rounded-lg py-4 ${
                loading ? "opacity-50" : ""
              }`}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text className="text-white text-center font-semibold">
                  {challenge ? "Verify Email" : "Send Verification Code"}
                </Text>
              )}
            </TouchableOpacity>
          </View>

          <View className="mt-6 flex-row justify-center">
            <Text className="text-slate-400">Already have an account? </Text>
            <TouchableOpacity onPress={onSwitchToLogin}>
              <Text className="text-[#5eb3f8] font-medium">Sign in</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
