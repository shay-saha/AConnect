import { functions, MANAGE_FRIENDSHIP_FUNCTION_ID } from "../lib/appwrite";

export type FriendshipAction = 'send' | 'accept' | 'decline' | 'cancel';

export interface FriendshipResult {
  success: boolean;
  error?: string;
  data?: {
    friendshipId?: string;
    status?: string;
    friendId?: string;
    deleted?: boolean;
  };
  blockDetails?: {
    user1BlockedUser2: boolean;
    user2BlockedUser1: boolean;
    anyBlock: boolean;
  };
}

/**
 * Execute a friendship action through the Appwrite function.
 */
export async function manageFriendship(
  action: FriendshipAction,
  params: {
    userId?: string;
    targetUserId?: string;
    friendshipId?: string;
    communityId?: string;
  }
): Promise<FriendshipResult> {
  if (!MANAGE_FRIENDSHIP_FUNCTION_ID) {
    return { 
      success: false, 
      error: "Friendship function is not configured" 
    };
  }

  try {
    const payload = JSON.stringify({
      action,
      ...params
    });

    let execution: any;
    try {
      execution = await functions.createExecution({
        functionId: MANAGE_FRIENDSHIP_FUNCTION_ID,
        body: payload,
        async: false,
      });
    } catch (error: any) {
      const message = String(error?.message || error).toLowerCase();
      if (message.includes("function with the requested id could not be found")) {
        const endpoint = process.env.EXPO_PUBLIC_APPWRITE_ENDPOINT || "(missing)";
        const projectId = process.env.EXPO_PUBLIC_APPWRITE_PROJECT_ID || "(missing)";
        return {
          success: false,
          error:
            `Friendship function not found (or execute permission is missing).\n` +
            `Endpoint: ${endpoint}\n` +
            `Project: ${projectId}\n` +
            `FunctionId: ${MANAGE_FRIENDSHIP_FUNCTION_ID}`,
        };
      }
      throw error;
    }

    if (!execution || !execution.responseBody) {
      return { success: false, error: "No response from function" };
    }

    try {
      const result = JSON.parse(execution.responseBody);
      return result;
    } catch (parseError) {
      return { 
        success: false, 
        error: `Invalid response from function: ${execution.responseBody.substring(0, 100)}` 
      };
    }
  } catch (error: any) {
    console.error("Friendship function error:", error);
    return { 
      success: false, 
      error: error?.message || "Operation failed" 
    };
  }
}

/**
 * Send a new friend request to another user.
 */
export const sendFriendRequest = (userId: string, targetUserId: string) =>
  manageFriendship('send', { userId, targetUserId });

/**
 * Accept an incoming friend request.
 */
export const acceptFriendRequest = (friendshipId: string) =>
  manageFriendship('accept', { friendshipId });

/**
 * Decline an incoming friend request.
 */
export const declineFriendRequest = (friendshipId: string) =>
  manageFriendship('decline', { friendshipId });

/**
 * Cancel a previously sent friend request.
 */
export const cancelFriendRequest = (friendshipId: string) =>
  manageFriendship('cancel', { friendshipId });
