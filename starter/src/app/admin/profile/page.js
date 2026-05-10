"use client";

import { useState, useEffect, useRef } from "react";
import { account, databases, storage } from "@/lib/appwrite";
import { ID, Permission, Role } from "appwrite";
import { notify, getErrorMessage } from "@/lib/notify";
import { normalizeOptionalUrl } from "@/lib/profileDocument.mjs";

const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "alumniconnect_db";
const PROFILES_COLLECTION_ID = process.env.NEXT_PUBLIC_PROFILES_COLLECTION_ID || "profiles";
const STORAGE_BUCKET_ID = process.env.NEXT_PUBLIC_STORAGE_BUCKET_ID || "media";

/**
 * Render the admin profile page and manage profile loading, avatar uploads,
 * and profile document updates.
 */
export default function AdminProfilePage() {
  const [currentUser, setCurrentUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");

  const fileInputRef = useRef(null);

  useEffect(() => {
    /**
     * Load the current admin and their profile document, creating one
     * if it does not exist yet.
     */
    async function init() {
      try {
        const user = await account.get();
        setCurrentUser(user);

        try {
          const profileDoc = await databases.getDocument(
            DATABASE_ID,
            PROFILES_COLLECTION_ID,
            user.$id
          );
          setProfile(profileDoc);
          setDisplayName(profileDoc.displayName || "");
          setBio(profileDoc.bio || "");
          setAvatarUrl(profileDoc.avatarUrl || "");
        } catch {
          const newProfile = await databases.createDocument(
            DATABASE_ID,
            PROFILES_COLLECTION_ID,
            user.$id,
            {
              displayName: user.name || "Administrator",
              bio: "Community Administrator",
              avatarUrl: null,
              status: "online",
            }
          );
          setProfile(newProfile);
          setDisplayName(newProfile.displayName);
          setBio(newProfile.bio);
          setAvatarUrl(newProfile.avatarUrl || "");
        }
      } catch (err) {
        console.error("Init failed:", err);
        notify.error("Failed to load profile.");
      } finally {
        setLoading(false);
      }
    }
    init();
  }, []);

  /**
   * Validate and upload a new avatar image to Appwrite storage.
   */
  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      notify.warning("Please select an image file.");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      notify.warning("Image must be less than 5MB.");
      return;
    }

    setUploading(true);
    const uploadPromise = (async () => {
      const ownerId = profile?.$id || currentUser?.$id;
      const permissions = [
        Permission.read(Role.any()),
        Permission.update(Role.user(ownerId)),
        Permission.delete(Role.user(ownerId)),
      ];

      const uploaded = await storage.createFile(
        STORAGE_BUCKET_ID,
        ID.unique(),
        file,
        permissions
      );

      const fileUrl = storage.getFileView(STORAGE_BUCKET_ID, uploaded.$id);
      const urlString = fileUrl?.href ? fileUrl.href : String(fileUrl);
      setAvatarUrl(urlString);
    })();

    notify.promise(uploadPromise, {
      loading: "Uploading avatar...",
      success: "Avatar uploaded. Don't forget to save your changes.",
      error: (err) => `Failed to upload avatar: ${getErrorMessage(err)}`,
    });

    try {
      await uploadPromise;
    } catch (err) {
      console.error("Upload failed:", err);
    } finally {
      setUploading(false);
    }
  };

  /**
   * Save the current profile form values back to the profile document.
   */
  const handleSave = async (e) => {
    e.preventDefault();
    if (!profile) return;

    setSaving(true);
    const savePromise = (async () => {
      const normalizedAvatarUrl = normalizeOptionalUrl(avatarUrl);
      const updated = await databases.updateDocument(
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        profile.$id,
        {
          displayName: displayName.trim(),
          bio: bio.trim(),
          avatarUrl: normalizedAvatarUrl,
        }
      );
      setProfile(updated);
      setAvatarUrl(normalizedAvatarUrl || "");
    })();

    notify.promise(savePromise, {
      loading: "Saving profile...",
      success: "Profile updated successfully!",
      error: (err) => `Failed to save profile: ${getErrorMessage(err)}`,
    });

    try {
      await savePromise;
    } catch (err) {
      console.error("Save failed:", err);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#000814] text-slate-300 flex items-center justify-center">
        <p className="text-slate-400">Loading profile...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#000814] text-slate-300">
      <header className="bg-[#0d2442] border-b border-white/5 h-20 px-6 flex flex-col justify-center">
        <h1 className="text-xl font-semibold text-white">My Profile</h1>
        <p className="text-sm text-slate-500">
          Manage your admin profile information
        </p>
      </header>

      <div className="max-w-2xl mx-auto p-6">
        <div className="bg-[#0a1628] border border-white/5 rounded-xl p-6">
          <div className="flex flex-col items-center mb-8">
            <div className="relative group">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt="Avatar"
                  className="w-32 h-32 rounded-full object-cover border-4 border-[#01294D]"
                />
              ) : (
                <div className="w-32 h-32 rounded-full bg-[#01294D] flex items-center justify-center border-4 border-[#5eb3f8]/20">
                  <span className="text-4xl font-bold text-[#5eb3f8]">
                    {displayName.charAt(0).toUpperCase() || "A"}
                  </span>
                </div>
              )}
              
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
              >
                {uploading ? (
                  <span className="text-white text-sm">Uploading...</span>
                ) : (
                  <svg
                    className="w-8 h-8 text-white"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                  </svg>
                )}
              </button>
            </div>
            
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              className="hidden"
            />
            
            <p className="text-sm text-slate-500 mt-3">
              Click to change avatar
            </p>
          </div>

          <form onSubmit={handleSave} className="space-y-6">
            <div>
              <label className="block text-sm font-medium text-slate-400 mb-2">
                Email
              </label>
              <input
                type="email"
                value={currentUser?.email || ""}
                disabled
                className="w-full bg-[#000814]/50 border border-white/5 rounded-lg px-4 py-3 text-slate-500 cursor-not-allowed"
              />
              <p className="text-xs text-slate-600 mt-1">
                Email cannot be changed here
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-400 mb-2">
                Display Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your display name"
                className="w-full bg-[#000814] border border-white/10 rounded-lg px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] transition-colors"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-400 mb-2">
                Bio
              </label>
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Tell us about yourself..."
                rows={4}
                className="w-full bg-[#000814] border border-white/10 rounded-lg px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] transition-colors resize-none"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-400 mb-2">
                Avatar URL
              </label>
              <input
                type="url"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://example.com/avatar.jpg"
                className="w-full bg-[#000814] border border-white/10 rounded-lg px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] transition-colors"
              />
              <p className="text-xs text-slate-600 mt-1">
                Or paste a direct image URL
              </p>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full bg-[#5eb3f8] hover:bg-[#4aa3e8] disabled:opacity-50 disabled:cursor-not-allowed text-white py-3 rounded-lg font-medium transition-colors"
            >
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </form>
        </div>

        <div className="mt-6 bg-[#0a1628] border border-white/5 rounded-xl p-6">
          <h2 className="text-lg font-semibold text-white mb-4">Account Information</h2>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">User ID</span>
              <span className="text-slate-300 font-mono text-xs">{currentUser?.$id}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Account Created</span>
              <span className="text-slate-300">
                {currentUser?.$createdAt
                  ? new Date(currentUser.$createdAt).toLocaleDateString()
                  : "N/A"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Role</span>
              <span className="text-[#5eb3f8] font-medium">Administrator</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
