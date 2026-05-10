import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useAuth } from "../lib/AuthContext";
import {
  databases,
  DATABASE_ID,
  COMMUNITIES_COLLECTION_ID,
  MEMBERSHIPS_COLLECTION_ID,
} from "../lib/appwrite";
import { Query, ID } from "react-native-appwrite";

/**
 * Let a signed-in user join a community using an invite code.
 */
export default function JoinCommunityScreen() {
  const { user, logout, refreshMembership } = useAuth();
  const [inviteCode, setInviteCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  /**
   * Validate the invite code, create a membership, and refresh auth state.
   */
  const handleJoinCommunity = async () => {
    const code = inviteCode.trim().toUpperCase();
    if (!code) {
      setError("Please enter an invite code");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        COMMUNITIES_COLLECTION_ID,
        [Query.equal("inviteCode", code)]
      );

      if (response.documents.length === 0) {
        setError("Invalid invite code. Please check and try again.");
        setLoading(false);
        return;
      }

      const community = response.documents[0];

      const existingMembership = await databases.listDocuments(
        DATABASE_ID,
        MEMBERSHIPS_COLLECTION_ID,
        [
          Query.equal("userId", user!.$id),
          Query.equal("communityId", community.$id),
        ]
      );

      if (existingMembership.documents.length > 0) {
        setError("You are already a member of this community.");
        setLoading(false);
        return;
      }

      await databases.createDocument(
        DATABASE_ID,
        MEMBERSHIPS_COLLECTION_ID,
        ID.unique(),
        {
          userId: user!.$id,
          communityId: community.$id,
          role: "member",
        }
      );

      await refreshMembership();
    } catch (err: any) {
      console.error("Join community error:", err);
      setError(err.message || "Failed to join community. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-[#000814]"
    >
      <View className="flex-1 justify-center px-6">
        <View className="mb-8">
          <Text className="text-3xl font-bold text-white text-center">
            Join a Community
          </Text>
          <Text className="text-slate-400 text-center mt-2">
            Enter an invite code to join your alumni network
          </Text>
        </View>

        {error ? (
          <View className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 mb-4">
            <Text className="text-red-400 text-sm text-center">{error}</Text>
          </View>
        ) : null}

        <View className="bg-[#050C19] border border-white/10 rounded-2xl p-6">
          <Text className="text-slate-300 text-sm font-medium mb-2">
            Invite Code
          </Text>
          <TextInput
            value={inviteCode}
            onChangeText={(text) => setInviteCode(text.toUpperCase())}
            placeholder="Enter 6-character code"
            placeholderTextColor="#64748b"
            autoCapitalize="characters"
            maxLength={6}
            className="bg-[#0a1628] border border-white/10 rounded-lg px-4 py-4 text-white text-center text-xl font-mono tracking-widest"
          />

          <TouchableOpacity
            onPress={handleJoinCommunity}
            disabled={loading}
            className={`mt-4 bg-[#01294D] rounded-lg py-4 ${
              loading ? "opacity-50" : ""
            }`}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text className="text-white text-center font-semibold">
                Join Community
              </Text>
            )}
          </TouchableOpacity>
        </View>

        <TouchableOpacity onPress={logout} className="mt-8">
          <Text className="text-slate-400 text-center">
            Sign out and use a different account
          </Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}
