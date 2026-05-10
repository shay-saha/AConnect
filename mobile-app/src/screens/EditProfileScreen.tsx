import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  ScrollView,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Switch,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useAuth } from "../lib/AuthContext";
import {
  databases,
  storage,
  DATABASE_ID,
  PROFILES_COLLECTION_ID,
  STORAGE_BUCKET_ID,
  ID,
} from "../lib/appwrite";
import { Permission, Role } from "react-native-appwrite";
import { parseProfileTags } from "../lib/profileTags";

interface EditProfileScreenProps {
  onBack: () => void;
  onSave?: () => void;
}

const STATUS_OPTIONS = ["online", "busy", "offline"] as const;
type ProfileStatus = (typeof STATUS_OPTIONS)[number];
const MAX_TOP_SKILLS = 10;
const STATUS_META: Record<ProfileStatus, { label: string; dotClassName: string }> = {
  online: { label: "Online", dotClassName: "bg-emerald-400" },
  busy: { label: "Busy", dotClassName: "bg-amber-400" },
  offline: { label: "Offline", dotClassName: "bg-red-400" },
};
const PREDEFINED_SKILL_POOL = [
  "React Native",
  "TypeScript",
  "JavaScript",
  "UI/UX",
  "Product Design",
  "Python",
  "Data Analysis",
  "SQL",
  "Public Speaking",
  "Leadership",
];

/**
 * Normalize a skill label by trimming and collapsing internal spacing.
 */
const normalizeSkill = (value: string) => value.trim().replace(/\s+/g, " ");

/**
 * Deduplicate skills while preserving their original display casing.
 */
const dedupeSkills = (values: string[]): string[] => {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const cleaned = normalizeSkill(value);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
};

/**
 * Parse the profile's top-skills field into a normalized string array.
 */
const parseTopSkills = (value: unknown): string[] =>
  Array.isArray(value)
    ? dedupeSkills(value.filter((item): item is string => typeof item === "string"))
    : [];

/**
 * Normalize stored status values into the app's supported profile states.
 */
const parseStatus = (value: unknown): ProfileStatus =>
  typeof value === "string"
    ? value.toLowerCase() === "away"
      ? "busy"
      : STATUS_OPTIONS.includes(value.toLowerCase() as ProfileStatus)
      ? (value.toLowerCase() as ProfileStatus)
      : "online"
    : "online";

/**
 * Edit the current member profile, avatar, and profile metadata.
 */
export default function EditProfileScreen({ onBack, onSave }: EditProfileScreenProps) {
  const { user, profile, refreshProfile } = useAuth();
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [status, setStatus] = useState<ProfileStatus>("online");
  const [showStatusOptions, setShowStatusOptions] = useState(false);
  const [availableToWork, setAvailableToWork] = useState(false);
  const [topSkills, setTopSkills] = useState<string[]>([]);
  const [newSkillInput, setNewSkillInput] = useState("");
  const [showCustomSkillModal, setShowCustomSkillModal] = useState(false);
  const [hasAlumniBadge, setHasAlumniBadge] = useState(false);
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [originalAvatarUrl, setOriginalAvatarUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName || "");
      setBio(profile.bio || "");
      const parsedTags = parseProfileTags(profile.tags, profile.memberType);
      setInterests(parsedTags.interests);
      setStatus(parseStatus(profile.status));
      setAvailableToWork(Boolean(profile.availableToWork));
      setTopSkills(parseTopSkills(profile.topSkills));
      setHasAlumniBadge(parsedTags.hasAlumniBadge);
      setAvatarUri(profile.avatarUrl || null);
      setOriginalAvatarUrl(profile.avatarUrl || null);
      setLoading(false);
    } else if (user) {
      fetchProfile();
    }
  }, [profile, user]);

  /**
   * Load the latest profile document when it is not already in auth context.
   */
  const fetchProfile = async () => {
    if (!user) return;
    try {
      const profileDoc = await databases.getDocument(
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        user.$id
      );
      setDisplayName(profileDoc.displayName || "");
      setBio(profileDoc.bio || "");
      const parsedTags = parseProfileTags(profileDoc.tags, profileDoc.memberType);
      setInterests(parsedTags.interests);
      setStatus(parseStatus(profileDoc.status));
      setAvailableToWork(Boolean(profileDoc.availableToWork));
      setTopSkills(parseTopSkills(profileDoc.topSkills));
      setHasAlumniBadge(parsedTags.hasAlumniBadge);
      setAvatarUri(profileDoc.avatarUrl || null);
      setOriginalAvatarUrl(profileDoc.avatarUrl || null);
    } catch (error) {
      console.error("Error fetching profile:", error);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Open the system image picker and update the pending avatar preview.
   */
  const pickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]) {
      setAvatarUri(result.assets[0].uri);
    }
  };

  /**
   * Upload avatar changes and persist the edited profile fields.
   */
  const handleSave = async () => {
    if (!user) return;
    if (!displayName.trim()) {
      Alert.alert("Error", "Display name is required.");
      return;
    }

    setSaving(true);

    try {
      let newAvatarUrl = originalAvatarUrl;

      const avatarChanged = avatarUri && avatarUri !== originalAvatarUrl && avatarUri.startsWith("file://");

      if (avatarChanged && avatarUri) {
        const fileName = `avatar_${user.$id}_${Date.now()}.jpg`;

        const response = await fetch(avatarUri);
        const blob = await response.blob();
        const fileSize = blob.size;

        const rnFile = { uri: avatarUri, type: "image/jpeg", name: fileName, size: fileSize };

        const uploadedFile = await storage.createFile(
          STORAGE_BUCKET_ID,
          ID.unique(),
          rnFile,
          [Permission.read(Role.any())]
        );

        newAvatarUrl = storage.getFileViewURL(STORAGE_BUCKET_ID, uploadedFile.$id).toString();
      }

      await databases.updateDocument(
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        user.$id,
        {
          displayName: displayName.trim(),
          bio: bio.trim(),
          avatarUrl: newAvatarUrl,
          status,
          availableToWork,
          topSkills: dedupeSkills(topSkills).slice(0, MAX_TOP_SKILLS),
        }
      );

      Alert.alert("Success", "Profile updated successfully!", [
        {
          text: "OK",
          onPress: async () => {
            await refreshProfile();
            onSave?.();
            onBack();
          },
        },
      ]);
    } catch (error: any) {
      console.error("Error saving profile:", error);
      Alert.alert("Error", error.message || "Failed to save profile. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  /**
   * Add a skill from manual input or a predefined suggestion.
   */
  const handleAddSkill = (skillValue: string) => {
    const cleaned = normalizeSkill(skillValue);
    if (!cleaned) return;

    setTopSkills((prev) => {
      const deduped = dedupeSkills([...prev, cleaned]);
      if (deduped.length > MAX_TOP_SKILLS) {
        Alert.alert("Skill limit reached", `You can add up to ${MAX_TOP_SKILLS} skills.`);
        return prev;
      }
      return deduped;
    });
    setNewSkillInput("");
  };

  /**
   * Remove a skill from the top-skills list.
   */
  const handleRemoveSkill = (skillValue: string) => {
    const target = skillValue.toLowerCase();
    setTopSkills((prev) => prev.filter((item) => item.toLowerCase() !== target));
  };

  const openCustomSkillModal = () => {
    if (topSkills.length >= MAX_TOP_SKILLS) {
      Alert.alert("Skill limit reached", `You can add up to ${MAX_TOP_SKILLS} skills.`);
      return;
    }
    setShowCustomSkillModal(true);
  };

  const closeCustomSkillModal = () => {
    setShowCustomSkillModal(false);
    setNewSkillInput("");
  };

  const handleSubmitCustomSkill = () => {
    const cleaned = normalizeSkill(newSkillInput);
    if (!cleaned) return;
    handleAddSkill(cleaned);
    setShowCustomSkillModal(false);
  };

  if (loading) {
    return (
      <View className="flex-1 bg-[#000814] items-center justify-center">
        <ActivityIndicator size="large" color="#5eb3f8" />
      </View>
    );
  }

  const remainingSkills = Math.max(0, MAX_TOP_SKILLS - topSkills.length);
  const canAddCustomSkill = Boolean(normalizeSkill(newSkillInput)) && remainingSkills > 0;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-[#000814]"
    >
      <View className="bg-[#050C19] border-b border-white/10 px-4 pt-12 pb-4">
        <View className="flex-row items-center justify-between">
          <TouchableOpacity onPress={onBack}>
            <Text className="text-[#5eb3f8] text-lg">← Cancel</Text>
          </TouchableOpacity>
          <Text className="text-white font-bold text-lg">Edit Profile</Text>
          <TouchableOpacity onPress={handleSave} disabled={saving}>
            <Text className={`text-lg font-semibold ${saving ? "text-slate-500" : "text-[#5eb3f8]"}`}>
              {saving ? "Saving..." : "Save"}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView className="flex-1 p-4">
        <View className="items-center mb-6">
          <TouchableOpacity onPress={pickImage} className="relative">
            {avatarUri ? (
              <Image
                source={{ uri: avatarUri }}
                className="w-28 h-28 rounded-full"
              />
            ) : (
              <View className="w-28 h-28 rounded-full bg-[#01294D] items-center justify-center">
                <Text className="text-[#5eb3f8] text-4xl font-bold">
                  {displayName.charAt(0)?.toUpperCase() || "?"}
                </Text>
              </View>
            )}
            <View className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#5eb3f8] items-center justify-center">
              <Text className="text-white text-sm">📷</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity onPress={pickImage} className="mt-3">
            <Text className="text-[#5eb3f8] font-medium">Change Avatar</Text>
          </TouchableOpacity>

          <View className="flex-row items-center justify-center mt-3">
            <Text className="text-white text-xl font-bold text-center">
              {displayName.trim() || "Your Name"}
            </Text>
            {hasAlumniBadge && (
              <View className="ml-2 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30">
                <Text className="text-amber-300 text-xs font-semibold">🎓 Alumni</Text>
              </View>
            )}
          </View>
        </View>

        <View className="bg-[#050C19] border border-white/10 rounded-2xl p-4 mb-4">
          <View className="mb-4">
            <Text className="text-slate-300 text-sm font-medium mb-2">
              Display Name *
            </Text>
            <TextInput
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Your name"
              placeholderTextColor="#64748b"
              className="bg-[#0a1628] border border-white/10 rounded-lg px-4 py-3 text-white"
              maxLength={50}
            />
          </View>

          <View>
            <Text className="text-slate-300 text-sm font-medium mb-2">
              Bio
            </Text>
            <TextInput
              value={bio}
              onChangeText={setBio}
              placeholder="Tell us about yourself..."
              placeholderTextColor="#64748b"
              multiline
              numberOfLines={4}
              className="bg-[#0a1628] border border-white/10 rounded-lg px-4 py-3 text-white min-h-[100px]"
              textAlignVertical="top"
              maxLength={200}
            />
            <Text className="text-slate-500 text-xs text-right mt-1">
              {bio.length}/200
            </Text>
          </View>

          <View className="mt-4 z-20">
            <Text className="text-slate-300 text-sm font-medium mb-2">
              Current Status
            </Text>
            <View className="relative">
              <TouchableOpacity
                onPress={() => setShowStatusOptions((prev) => !prev)}
                className="bg-[#0a1628] border border-white/10 rounded-lg px-4 py-3 flex-row items-center justify-between"
              >
                <View className="flex-row items-center">
                  <View className={`w-2.5 h-2.5 rounded-full mr-3 ${STATUS_META[status].dotClassName}`} />
                  <Text className="text-white">{STATUS_META[status].label}</Text>
                </View>
                <Ionicons
                  name={showStatusOptions ? "chevron-up" : "chevron-down"}
                  size={20}
                  color="#94a3b8"
                />
              </TouchableOpacity>
              {showStatusOptions && (
                <View
                  className="absolute left-0 right-0 mt-2 bg-[#0a1628] border border-white/10 rounded-lg overflow-hidden"
                  style={{ top: "100%", elevation: 10 }}
                >
                  {STATUS_OPTIONS.map((option) => (
                    <TouchableOpacity
                      key={option}
                      onPress={() => {
                        setStatus(option);
                        setShowStatusOptions(false);
                      }}
                      className="px-4 py-3 border-b border-white/5 flex-row items-center"
                    >
                      <View
                        className={`w-2.5 h-2.5 rounded-full mr-3 ${STATUS_META[option].dotClassName}`}
                      />
                      <Text className={status === option ? "text-[#5eb3f8]" : "text-white"}>
                        {STATUS_META[option].label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          </View>

          <View className="mt-6">
            <View className="flex-row items-start justify-between">
              <View className="flex-1 pr-3">
                <Text className="text-slate-300 text-sm font-medium">
                  Available for Work
                </Text>
                <Text className="text-slate-500 text-xs mt-1">
                  Show others you are open to work
                </Text>
              </View>
              <Switch
                value={availableToWork}
                onValueChange={setAvailableToWork}
                trackColor={{ false: "#334155", true: "#2563eb" }}
                thumbColor={availableToWork ? "#5eb3f8" : "#94a3b8"}
              />
            </View>
          </View>

          <View className="mt-4">
            <View className="flex-row items-center justify-between mb-2">
              <Text className="text-slate-300 text-sm font-medium">
                Top Skills
              </Text>
              <View className="px-2.5 py-1 rounded-full bg-[#0a1628] border border-white/10">
                <Text className="text-slate-400 text-xs font-medium">
                  {topSkills.length}/{MAX_TOP_SKILLS}
                </Text>
              </View>
            </View>
            {topSkills.length > 0 ? (
              <View className="flex-row flex-wrap mb-3" style={{ gap: 8 }}>
                {topSkills.map((skill) => (
                  <View
                    key={skill}
                    className="flex-row items-center bg-[#01294D] px-3 py-1.5 rounded-full"
                  >
                    <Text className="text-[#5eb3f8] text-sm font-medium mr-2">{skill}</Text>
                    <TouchableOpacity onPress={() => handleRemoveSkill(skill)}>
                      <Text className="text-[#5eb3f8] text-sm">✕</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            ) : (
              <Text className="text-slate-500 italic mb-3">No skills added yet</Text>
            )}

            <Text className="text-slate-400 text-xs font-medium mb-2">
              Quick Add
            </Text>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {PREDEFINED_SKILL_POOL.map((skill) => {
                const selected = topSkills.some(
                  (item) => item.toLowerCase() === skill.toLowerCase()
                );
                return (
                  <TouchableOpacity
                    key={skill}
                    disabled={selected}
                    onPress={() => handleAddSkill(skill)}
                    className={`px-3 py-1.5 rounded-full border ${
                      selected
                        ? "bg-[#01294D] border-[#5eb3f8]"
                        : "bg-[#0a1628] border-white/10"
                    }`}
                  >
                    <Text className={selected ? "text-[#5eb3f8] text-xs" : "text-slate-300 text-xs"}>
                      {skill}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                onPress={openCustomSkillModal}
                disabled={remainingSkills === 0}
                className={`px-3 py-1.5 rounded-full border flex-row items-center ${
                  remainingSkills === 0
                    ? "bg-[#0a1628]/60 border-white/5"
                    : "bg-[#071426] border-dashed border-[#5eb3f8]/40"
                }`}
              >
                <Text className={remainingSkills === 0 ? "text-slate-500 text-xs" : "text-[#5eb3f8] text-xs font-medium"}>
                  Add +
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View className="mt-4">
            <Text className="text-slate-300 text-sm font-medium mb-2">
              Interests
            </Text>
            <Text className="text-slate-500 text-xs mb-3">
              Interests come from your onboarding questionnaire and can’t be edited here.
            </Text>

            {interests.length > 0 ? (
              <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                {interests.map((tag, index) => (
                  <View
                    key={`${tag}-${index}`}
                    className="bg-[#01294D] px-3 py-1.5 rounded-full"
                  >
                    <Text className="text-[#5eb3f8] text-sm font-medium">{tag}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text className="text-slate-500 italic">No interests added yet</Text>
            )}
          </View>
        </View>

        <View className="bg-[#050C19]/50 border border-white/5 rounded-xl p-4">
          <Text className="text-slate-400 text-xs text-center">
            Your profile is visible to other members in your community.
            Your avatar and display name will appear in chats and posts.
          </Text>
        </View>
      </ScrollView>

      <Modal
        visible={showCustomSkillModal}
        transparent
        animationType="fade"
        onRequestClose={closeCustomSkillModal}
      >
        <View className="flex-1 bg-black/60 px-6 items-center justify-center">
          <View className="w-full max-w-md bg-[#050C19] border border-white/10 rounded-2xl p-4">
            <Text className="text-white text-lg font-semibold mb-2">Add Custom Skill</Text>
            <Text className="text-slate-400 text-sm mb-4">
              Add a skill that is not listed in Quick Add.
            </Text>
            <TextInput
              value={newSkillInput}
              onChangeText={setNewSkillInput}
              onSubmitEditing={handleSubmitCustomSkill}
              returnKeyType="done"
              autoFocus
              placeholder="Type a skill"
              placeholderTextColor="#64748b"
              className="bg-[#0a1628] border border-white/10 rounded-xl px-4 py-3 text-white"
              maxLength={24}
            />
            <View className="flex-row justify-end mt-4">
              <TouchableOpacity
                onPress={closeCustomSkillModal}
                className="px-4 py-3 rounded-xl bg-white/5 border border-white/10 mr-2"
              >
                <Text className="text-slate-300 font-medium">Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSubmitCustomSkill}
                disabled={!canAddCustomSkill}
                className={`px-4 py-3 rounded-xl ${
                  canAddCustomSkill ? "bg-[#01294D]" : "bg-[#01294D]/40"
                }`}
              >
                <Text className={canAddCustomSkill ? "text-[#5eb3f8] font-medium" : "text-slate-500 font-medium"}>
                  Add Skill
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}
