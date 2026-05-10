import { functions } from "../lib/appwrite";

export const BLOCK_USER_FUNCTION_ID = 
  process.env.EXPO_PUBLIC_BLOCK_USER_FUNCTION_ID || "block_user";

export const MAX_BLOCKED_USERS = 50;

export type BlockAction = 'block' | 'unblock' | 'check' | 'list' | 'stats';

export interface BlockUserResult {
  success: boolean;
  error?: string;
  data?: any;
}

/**
 * Execute a block-user action through the Appwrite function.
 */
export async function blockUserAction(
  action: BlockAction,
  params: {
    blockerId?: string;
    targetUserId?: string;
    communityId?: string;
    limit?: number;
    offset?: number;
  }
): Promise<BlockUserResult> {

  if (!BLOCK_USER_FUNCTION_ID) {
    return { 
      success: false, 
      error: "Block function is not configured. Please check your environment variables." 
    };
  }

  try {
    const payload = JSON.stringify({
      action,
      ...params
    });
    
    const execution = await functions.createExecution(
      BLOCK_USER_FUNCTION_ID,
      payload,
      false
    );

    if (!execution) {
      return { success: false, error: "No response from function" };
    }

    if (!execution.responseBody) {
      return { success: false, error: "Empty response from function" };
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
    if (error.response) {
      console.error("Error response:", error.response);
    }
    if (error.code) {
      console.error("Error code:", error.code);
    }
    if (error.message) {
      console.error("Error message:", error.message);
    }
    
    return { 
      success: false, 
      error: error?.message || "Operation failed" 
    };
  }
}

/**
 * Block a target user in the current community.
 */
export const blockUser = (blockerId: string, targetUserId: string, communityId: string) =>
  blockUserAction('block', { blockerId, targetUserId, communityId });

/**
 * Remove a previously blocked user.
 */
export const unblockUser = (blockerId: string, targetUserId: string) =>
  blockUserAction('unblock', { blockerId, targetUserId });

/**
 * Check whether one user has blocked another.
 */
export const checkBlockStatus = (blockerId: string, targetUserId: string) =>
  blockUserAction('check', { blockerId, targetUserId });

/**
 * List blocked users for the current blocker.
 */
export const getBlockedUsers = (blockerId: string, limit = 50, offset = 0) =>
  blockUserAction('list', { blockerId, limit, offset });

/**
 * Fetch aggregate block statistics for the current blocker.
 */
export const getBlockStats = (blockerId: string) =>
  blockUserAction('stats', { blockerId });
