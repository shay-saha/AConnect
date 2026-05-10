"use client";

import { useState, useEffect, useRef } from "react";
import { account, databases, client } from "@/lib/appwrite";
import { Query, ID } from "appwrite";
import { notify } from "@/lib/notify";

const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "alumniconnect_db";
const COMMUNITIES_COLLECTION_ID = process.env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID || "communities";
const MEMBERSHIPS_COLLECTION_ID = process.env.NEXT_PUBLIC_MEMBERSHIPS_COLLECTION_ID || "memberships";
const PROFILES_COLLECTION_ID = process.env.NEXT_PUBLIC_PROFILES_COLLECTION_ID || "profiles";
const MESSAGES_COLLECTION_ID = process.env.NEXT_PUBLIC_MESSAGES_COLLECTION_ID || "messages";
const CHAT_MEMBERS_PANEL_COLLAPSE_BREAKPOINT = 1350;

/**
 * Render the admin direct-message view and manage member lookup,
 * conversation loading, realtime updates, and message sending.
 */
export default function AdminChatPage() {
  const [currentUser, setCurrentUser] = useState(null);
  const [community, setCommunity] = useState(null);
  const [members, setMembers] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [memberSearch, setMemberSearch] = useState("");

  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [isNarrowLayout, setIsNarrowLayout] = useState(false);
  const [membersPanelOpen, setMembersPanelOpen] = useState(true);

  const messagesEndRef = useRef(null);
  const unsubscribeRef = useRef(null);
  const pollRef = useRef(null);

  /**
   * Keep the latest messages visible when the conversation updates.
   */
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(max-width: ${CHAT_MEMBERS_PANEL_COLLAPSE_BREAKPOINT}px)`);

    const syncLayoutMode = (isNarrow) => {
      setIsNarrowLayout(isNarrow);
      setMembersPanelOpen(!isNarrow);
    };

    syncLayoutMode(mediaQuery.matches);

    const handleMediaChange = (event) => {
      syncLayoutMode(event.matches);
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener("change", handleMediaChange);
    } else {
      mediaQuery.addListener(handleMediaChange);
    }

    return () => {
      if (mediaQuery.removeEventListener) {
        mediaQuery.removeEventListener("change", handleMediaChange);
      } else {
        mediaQuery.removeListener(handleMediaChange);
      }
    };
  }, []);

  useEffect(() => {
    /**
     * Load the current admin, their community, the member list, and
     * lightweight profile data for the contacts panel.
     */
    async function init() {
      try {
        const user = await account.get();
        setCurrentUser(user);

        const commResponse = await databases.listDocuments(
          DATABASE_ID,
          COMMUNITIES_COLLECTION_ID,
          [Query.equal("adminUserId", user.$id)]
        );

        if (commResponse.documents.length === 0) {
          setError("No community found. Please create a community first.");
          notify.error("No community found", {
            description: "Please create a community first.",
          });
          setLoading(false);
          return;
        }

        const comm = commResponse.documents[0];
        setCommunity(comm);

        const membersResponse = await databases.listDocuments(
          DATABASE_ID,
          MEMBERSHIPS_COLLECTION_ID,
          [Query.equal("communityId", comm.$id), Query.limit(100)]
        );

        const membersList = membersResponse.documents;
        setMembers(membersList);

        const profilesMap = {};
        for (const member of membersList) {
          try {
            const profile = await databases.getDocument(
              DATABASE_ID,
              PROFILES_COLLECTION_ID,
              member.userId
            );
            profilesMap[member.userId] = profile;
          } catch {
            profilesMap[member.userId] = {
              displayName: "Unknown User",
              avatarUrl: "",
            };
          }
        }
        setProfiles(profilesMap);
      } catch (err) {
        console.error("Init failed:", err);
        setError("Failed to load chat data.");
        notify.error("Failed to load chat data.");
      } finally {
        setLoading(false);
      }
    }
    init();
  }, []);

  useEffect(() => {
    /**
     * Load the active conversation, subscribe to realtime message events,
     * and poll periodically as a fallback if realtime drops.
     */
    if (!activeConversationId || !currentUser) return;

    const conversationId = [currentUser.$id, activeConversationId].sort().join("_");
    const dmId = `dm_${conversationId}`;

    async function fetchMessages() {
      setMessagesLoading(true);
      try {
        const response = await databases.listDocuments(
          DATABASE_ID,
          MESSAGES_COLLECTION_ID,
          [Query.equal("conversationId", dmId), Query.orderAsc("$createdAt"), Query.limit(100)]
        );
        setMessages(response.documents);
      } catch (err) {
        console.error("Failed to fetch messages:", err);
        setMessages([]);
      } finally {
        setMessagesLoading(false);
      }
    }

    fetchMessages();

    if (unsubscribeRef.current) {
      unsubscribeRef.current();
    }

    if (pollRef.current) {
      clearInterval(pollRef.current);
    }

    const channel = `databases.${DATABASE_ID}.collections.${MESSAGES_COLLECTION_ID}.documents`;
    unsubscribeRef.current = client.subscribe(channel, (response) => {
      const payload = response.payload;
      if (payload.conversationId === dmId) {
        if (response.events.includes(`databases.${DATABASE_ID}.collections.${MESSAGES_COLLECTION_ID}.documents.*.create`)) {
          setMessages((prev) => [...prev, payload]);
        }
      }
    });

    pollRef.current = setInterval(fetchMessages, 10000);

    return () => {
      if (unsubscribeRef.current) {
        unsubscribeRef.current();
      }
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [activeConversationId, currentUser]);

  /**
   * Send a new direct message to the currently selected member.
   */
  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!newMessage.trim() || !activeConversationId || sendingMessage) return;

    const conversationId = [currentUser.$id, activeConversationId].sort().join("_");
    const dmId = `dm_${conversationId}`;

    setSendingMessage(true);
    try {
      await databases.createDocument(
        DATABASE_ID,
        MESSAGES_COLLECTION_ID,
        ID.unique(),
        {
          senderId: currentUser.$id,
          conversationId: dmId,
          communityId: community?.$id || null,
          body: newMessage.trim(),
        }
      );
      setNewMessage("");
    } catch (err) {
      console.error("Failed to send message:", err);
    } finally {
      setSendingMessage(false);
    }
  };

  /**
   * Derive display metadata for a member from the loaded profile map.
   */
  const getDisplayInfo = (userId) => {
    const profile = profiles[userId];
    return {
      name: profile?.displayName || "Unknown User",
      avatar: profile?.avatarUrl || "",
      initials: (profile?.displayName || "U").charAt(0).toUpperCase(),
    };
  };

  const filteredMembers = members.filter((member) => {
    if (!memberSearch.trim()) return member.userId !== currentUser?.$id;
    const info = profiles[member.userId];
    const name = info?.displayName || "";
    return (
      member.userId !== currentUser?.$id &&
      name.toLowerCase().includes(memberSearch.trim().toLowerCase())
    );
  });

  if (loading) {
    return (
      <div className="min-h-screen bg-[#000814] text-slate-300 flex items-center justify-center">
        <p className="text-slate-400">Loading chat...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#000814] text-slate-300 flex items-center justify-center">
        <p className="text-red-400">{error}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#000814] text-slate-300 overflow-x-hidden">
      <header className="bg-[#0d2442] border-b border-white/5 h-20 px-6 flex flex-col justify-center">
        <h1 className="text-xl font-semibold text-white">Messages</h1>
        <p className="text-sm text-slate-500">Chat with your community members</p>
      </header>

      <div className="relative flex h-[calc(100vh-80px)] overflow-hidden">
        {isNarrowLayout && !membersPanelOpen && (
          <button
            onClick={() => setMembersPanelOpen(true)}
            className="absolute left-4 top-4 z-20 rounded-lg border border-[#5eb3f8]/40 bg-[#01294D]/95 px-3 py-2 text-xs font-medium text-[#5eb3f8] shadow-lg shadow-[#01294D]/30 transition-colors hover:bg-[#023e73]"
          >
            Open Members
          </button>
        )}

        {isNarrowLayout && membersPanelOpen && (
          <button
            aria-label="Close members panel"
            onClick={() => setMembersPanelOpen(false)}
            className="absolute inset-0 z-20 bg-black/45"
          />
        )}

        <aside
          className={`${isNarrowLayout
              ? "absolute inset-y-0 left-0 z-30 w-80 max-w-[85vw] transform transition-transform duration-300"
              : "w-80"
            } ${isNarrowLayout && !membersPanelOpen ? "-translate-x-full pointer-events-none" : "translate-x-0"
            } bg-[#0a1628] border-r border-white/5 overflow-y-auto panel-scrollbar`}
        >
          <div className="p-4">
            <h2 className="text-sm font-medium text-slate-400 mb-3">
              Community Members ({members.length})
            </h2>
            <input
              type="text"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Search members"
              className="w-full mb-3 bg-[#000814] border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8]"
            />
            <div className="space-y-1">
              {filteredMembers.map((member) => {
                const info = getDisplayInfo(member.userId);
                const isActive = activeConversationId === member.userId;
                const isAdmin = member.userId === currentUser?.$id;

                if (isAdmin) return null;

                return (
                  <button
                    key={member.$id}
                    onClick={() => {
                      setActiveConversationId(member.userId);
                      if (isNarrowLayout) {
                        setMembersPanelOpen(false);
                      }
                    }}
                    className={`w-full flex items-center gap-3 p-3 rounded-lg transition-colors ${
                      isActive ? "bg-[#01294D] text-white" : "hover:bg-white/5 text-slate-300"
                    }`}
                  >
                    {info.avatar ? (
                      <img
                        src={info.avatar}
                        alt={info.name}
                        className="w-10 h-10 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#01294D] flex items-center justify-center text-[#5eb3f8] font-medium">
                        {info.initials}
                      </div>
                    )}
                    <div className="flex-1 text-left">
                      <p className="font-medium truncate">{info.name}</p>
                      <p className="text-xs text-slate-500 truncate">Member</p>
                    </div>
                  </button>
                );
              })}

              {members.filter((m) => m.userId !== currentUser?.$id).length === 0 && (
                <p className="text-sm text-slate-500 text-center py-4">No members yet</p>
              )}
              {filteredMembers.length === 0 && members.filter((m) => m.userId !== currentUser?.$id).length > 0 && (
                <p className="text-sm text-slate-500 text-center py-4">No matches</p>
              )}
            </div>
          </div>
        </aside>

        <div className="min-w-0 flex-1 flex flex-col">
          {activeConversationId ? (
            <>
              <div className="bg-[#0a1628] border-b border-white/5 px-6 py-4">
                <div className="flex items-center gap-3">
                  {(() => {
                    const info = getDisplayInfo(activeConversationId);
                    return (
                      <>
                        {info.avatar ? (
                          <img
                            src={info.avatar}
                            alt={info.name}
                            className="w-10 h-10 rounded-full object-cover"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-[#01294D] flex items-center justify-center text-[#5eb3f8] font-medium">
                            {info.initials}
                          </div>
                        )}
                        <div>
                          <p className="font-medium text-white">{info.name}</p>
                          <p className="text-xs text-slate-500">Online</p>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto panel-scrollbar p-6 space-y-4">
                {messagesLoading ? (
                  <div className="flex items-center justify-center h-full">
                    <p className="text-slate-500">Loading messages...</p>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex items-center justify-center h-full">
                    <div className="text-center">
                      <p className="text-slate-500">No messages yet</p>
                      <p className="text-sm text-slate-600 mt-1">Start the conversation!</p>
                    </div>
                  </div>
                ) : (
                  messages.map((message) => {
                    const isOwn = message.senderId === currentUser.$id;
                    return (
                      <div
                        key={message.$id}
                        className={`flex ${isOwn ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[70%] rounded-2xl px-4 py-2 ${
                            isOwn
                              ? "bg-[#5eb3f8] text-white rounded-br-md"
                              : "bg-[#0a1628] border border-white/10 text-slate-200 rounded-bl-md"
                          }`}
                        >
                          <p className="text-sm">{message.body || message.content}</p>
                          <p
                            className={`text-xs mt-1 text-right ${
                              isOwn ? "text-white/70" : "text-slate-500"
                            }`}
                          >
                            {new Date(message.$createdAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                              hour12: false,
                            })}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              <div className="bg-[#0a1628] border-t border-white/5 p-4">
                <form onSubmit={handleSendMessage} className="flex gap-3">
                  <input
                    type="text"
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder="Type a message..."
                    className="flex-1 bg-[#000814] border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={sendingMessage || !newMessage.trim()}
                    className="bg-[#5eb3f8] hover:bg-[#4aa3e8] disabled:opacity-50 disabled:cursor-not-allowed text-white px-6 py-3 rounded-xl font-medium transition-colors"
                  >
                    {sendingMessage ? "..." : "Send"}
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="text-center">
                <div className="w-16 h-16 bg-[#0a1628] rounded-full flex items-center justify-center mx-auto mb-4">
                  <svg
                    className="w-8 h-8 text-slate-500"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                    />
                  </svg>
                </div>
                <p className="text-slate-400 font-medium">Select a conversation</p>
                <p className="text-sm text-slate-600 mt-1">Choose a member from the list to start chatting</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
