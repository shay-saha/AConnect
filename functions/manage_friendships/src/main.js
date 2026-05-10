import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { Client, Databases, Query, Permission, Role } from 'node-appwrite';

const CONFLICT_ERROR_CODE = 409;

const normalizeStatus = (status) => String(status || '').toLowerCase();

const isRunningInDocker = () => {
  if (process.env.APPWRITE_FUNCTION_RUNTIME_NAME || process.env.APPWRITE_FUNCTION_RUNTIME_VERSION) {
    return true;
  }
  try {
    if (fs.existsSync("/.dockerenv")) return true;
  } catch {
    // ignore
  }
  try {
    const cgroup = fs.readFileSync("/proc/1/cgroup", "utf8");
    return cgroup.includes("docker") || cgroup.includes("containerd");
  } catch {
    return false;
  }
};

const hexLittleEndianToIpv4 = (hex) => {
  if (typeof hex !== "string" || !/^[0-9A-Fa-f]{8}$/.test(hex)) return null;
  const b1 = parseInt(hex.slice(6, 8), 16);
  const b2 = parseInt(hex.slice(4, 6), 16);
  const b3 = parseInt(hex.slice(2, 4), 16);
  const b4 = parseInt(hex.slice(0, 2), 16);
  return [b1, b2, b3, b4].join(".");
};

const getDefaultGatewayIpv4 = () => {
  try {
    const content = fs.readFileSync("/proc/net/route", "utf8");
    const lines = content.split("\n").slice(1);
    for (const line of lines) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 3) continue;
      const destination = cols[1];
      const gateway = cols[2];
      if (destination === "00000000") {
        return hexLittleEndianToIpv4(gateway);
      }
    }
  } catch {
    // ignore
  }
  return null;
};

const normalizeEndpointForDocker = ({ endpoint, log }) => {
  let nextEndpoint = String(endpoint || "").trim();
  if (!nextEndpoint) return nextEndpoint;
  if (!isRunningInDocker()) return nextEndpoint;

  const dockerHostOverride = (
    process.env.APPWRITE_FUNCTION_DOCKER_HOST ||
    process.env.APPWRITE_DOCKER_HOST ||
    ""
  ).trim();
  const dockerGateway = getDefaultGatewayIpv4();
  const dockerHost = dockerHostOverride || dockerGateway || "host.docker.internal";

  try {
    const url = new URL(nextEndpoint);
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      const originalEndpoint = nextEndpoint;
      url.hostname = dockerHost;
      nextEndpoint = url.toString();
      log?.(`[manage_friendships] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
    }
  } catch {
    if (nextEndpoint.includes("localhost") || nextEndpoint.includes("127.0.0.1")) {
      const originalEndpoint = nextEndpoint;
      nextEndpoint = nextEndpoint
        .replace("://localhost", `://${dockerHost}`)
        .replace("://127.0.0.1", `://${dockerHost}`)
        .replace(/^localhost/, dockerHost)
        .replace(/^127\\.0\\.0\\.1/, dockerHost);
      log?.(`[manage_friendships] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
    }
  }

  return nextEndpoint;
};

export const buildFriendshipDocumentId = (leftUserId, rightUserId) => {
  const sortedPair = [String(leftUserId || ''), String(rightUserId || '')].sort();
  const digest = createHash('sha256').update(JSON.stringify(sortedPair)).digest('hex');
  return `fr_${digest.slice(0, 32)}`;
};

const isConflictError = (err) => {
  if (err?.code === CONFLICT_ERROR_CODE) return true;
  return String(err?.message || '').toLowerCase().includes('already exists');
};

const isNotFoundError = (err) => {
  if (err?.code === 404) return true;
  return String(err?.message || '').toLowerCase().includes('not found');
};

const getSortTimestamp = (friendship) =>
  String(friendship?.$updatedAt || friendship?.updatedAt || friendship?.createdAt || friendship?.$createdAt || '');

const choosePreferredFriendship = (friendships = []) => {
  const statusRank = {
    accepted: 2,
    pending: 1,
  };

  return [...friendships].sort((left, right) => {
    const statusDelta =
      (statusRank[normalizeStatus(right?.status)] || 0) -
      (statusRank[normalizeStatus(left?.status)] || 0);
    if (statusDelta !== 0) return statusDelta;

    const timestampDelta = getSortTimestamp(right).localeCompare(getSortTimestamp(left));
    if (timestampDelta !== 0) return timestampDelta;

    return String(left?.$id || '').localeCompare(String(right?.$id || ''));
  })[0] || null;
};

const listAllPairFriendships = async (
  databases,
  databaseId,
  collectionId,
  leftUserId,
  rightUserId,
  pageSize = 100
) => {
  const friendships = [];
  let cursor = null;

  while (true) {
    const queries = [
      Query.equal('userA', [leftUserId, rightUserId]),
      Query.equal('userB', [rightUserId, leftUserId]),
      Query.orderAsc('$id'),
      Query.limit(pageSize),
    ];

    if (cursor) {
      queries.push(Query.cursorAfter(cursor));
    }

    const page = await databases.listDocuments(
      databaseId,
      collectionId,
      queries
    );

    const docs = Array.isArray(page?.documents) ? page.documents : [];
    friendships.push(...docs);

    if (docs.length < pageSize) {
      break;
    }

    cursor = docs[docs.length - 1]?.$id;
    if (!cursor) {
      break;
    }
  }

  return friendships;
};

const buildSendActionResponse = async ({
  databases,
  databaseId,
  collectionId,
  friendship,
  currentUserId,
}) => {
  const normalizedStatus = normalizeStatus(friendship?.status);

  if (normalizedStatus === 'pending' && friendship?.userB === currentUserId) {
    const updated = await databases.updateDocument(
      databaseId,
      collectionId,
      friendship.$id,
      {
        status: 'accepted',
        lastInteractionAt: new Date().toISOString(),
      }
    );

    return {
      success: true,
      data: {
        friendshipId: updated.$id,
        status: 'accepted',
        friendId: friendship.userA,
      },
    };
  }

  return {
    success: true,
    data: {
      friendshipId: friendship?.$id,
      status: normalizedStatus === 'accepted' ? 'accepted' : 'pending',
      friendId: friendship?.userA === currentUserId ? friendship?.userB : friendship?.userA,
    },
  };
};

export default async ({ req, res, log, error }) => {
  try {
    // Initialize client
    const rawEndpoint = (
      process.env.APPWRITE_FUNCTION_API_ENDPOINT ||
      process.env.APPWRITE_ENDPOINT ||
      ""
    ).trim();
    const endpoint = normalizeEndpointForDocker({ endpoint: rawEndpoint, log });
    const projectId = process.env.APPWRITE_FUNCTION_PROJECT_ID;
    const apiKey = process.env.APPWRITE_API_KEY;

    if (!endpoint || !projectId || !apiKey) {
      return res.json({ success: false, error: "Server configuration error" }, 500);
    }

    const client = new Client()
      .setEndpoint(endpoint)
      .setProject(projectId)
      .setKey(apiKey);

    const databases = new Databases(client);
    
    const DATABASE_ID = process.env.APPWRITE_DATABASE_ID || "69443cdc0025709cffb9";
    const FRIENDSHIPS_COLLECTION_ID = process.env.FRIENDSHIPS_COLLECTION_ID || "friendships";
    const BLOCKED_USERS_COLLECTION_ID = process.env.BLOCKED_USERS_COLLECTION_ID || "blocked_users";

    // Parse request body
    if (!req.body) {
      return res.json({ success: false, error: "Missing request body" }, 400);
    }

    let body;
    try {
      body = JSON.parse(req.body);
    } catch (parseErr) {
      return res.json({ success: false, error: "Invalid JSON" }, 400);
    }

    const { action, userId, targetUserId, friendshipId, communityId } = body;

    // Get authenticated user from request
    const authenticatedUserId = req.headers['x-appwrite-user-id'] || 
                                req.headers['x-appwrite-userid'] || 
                                req.variables?.APPWRITE_FUNCTION_USER_ID;

    if (!authenticatedUserId) {
      return res.json({ success: false, error: "Authentication required" }, 401);
    }

    // Only send needs a caller-supplied userId; the other actions authenticate
    // against the fetched friendship document instead of trusting client input.
    if (action === 'send' && userId !== authenticatedUserId) {
      return res.json({ 
        success: false, 
        error: "Unauthorized: You can only perform actions on your own behalf" 
      }, 403);
    }

    // ACTION: SEND FRIEND REQUEST
    if (action === 'send') {
      if (!userId || !targetUserId) {
        return res.json({ success: false, error: 'Missing required fields' }, 400);
      }

      if (userId === targetUserId) {
        return res.json({ success: false, error: 'Cannot send friend request to yourself' }, 400);
      }

      // Check if either user has blocked the other
      const blockCheck = await checkBlockStatus(databases, DATABASE_ID, BLOCKED_USERS_COLLECTION_ID, userId, targetUserId);
      
      if (blockCheck.anyBlock) {
        return res.json({ 
          success: false, 
          error: 'Cannot send friend request due to blocking', 
          blockDetails: blockCheck
        }, 403);
      }

      // Check if friendship already exists for this pair, including legacy duplicate rows.
      const existingPairFriendships = await listAllPairFriendships(
        databases,
        DATABASE_ID,
        FRIENDSHIPS_COLLECTION_ID,
        userId,
        targetUserId
      );
      const existingFriendship = choosePreferredFriendship(existingPairFriendships);

      if (existingFriendship) {
        return res.json(
          await buildSendActionResponse({
            databases,
            databaseId: DATABASE_ID,
            collectionId: FRIENDSHIPS_COLLECTION_ID,
            friendship: existingFriendship,
            currentUserId: userId,
          })
        );
      }

      const friendshipDocumentId = buildFriendshipDocumentId(userId, targetUserId);
      let friendship;

      try {
        friendship = await databases.createDocument(
          DATABASE_ID,
          FRIENDSHIPS_COLLECTION_ID,
          friendshipDocumentId,
          {
            userA: userId,
            userB: targetUserId,
            status: 'pending',
            lastInteractionAt: null,
          },
          [
            Permission.read(Role.users()),
            Permission.update(Role.user(userId)),
            Permission.update(Role.user(targetUserId)),
            Permission.delete(Role.user(userId)),
            Permission.delete(Role.user(targetUserId))
          ]
        );
      } catch (err) {
        if (!isConflictError(err)) {
          throw err;
        }

        let conflictFriendship = null;
        try {
          conflictFriendship = await databases.getDocument(
            DATABASE_ID,
            FRIENDSHIPS_COLLECTION_ID,
            friendshipDocumentId
          );
        } catch (getErr) {
          if (!isNotFoundError(getErr)) {
            throw getErr;
          }
        }

        if (!conflictFriendship) {
          const conflictPairFriendships = await listAllPairFriendships(
            databases,
            DATABASE_ID,
            FRIENDSHIPS_COLLECTION_ID,
            userId,
            targetUserId
          );
          conflictFriendship = choosePreferredFriendship(conflictPairFriendships);
        }

        if (!conflictFriendship) {
          throw err;
        }

        return res.json(
          await buildSendActionResponse({
            databases,
            databaseId: DATABASE_ID,
            collectionId: FRIENDSHIPS_COLLECTION_ID,
            friendship: conflictFriendship,
            currentUserId: userId,
          })
        );
      }

      return res.json({
        success: true,
        data: {
          friendshipId: friendship.$id,
          status: 'pending'
        }
      });
    }

    // ACTION: ACCEPT FRIEND REQUEST
    else if (action === 'accept') {
      if (!friendshipId) {
        return res.json({ success: false, error: 'Missing friendshipId' }, 400);
      }

      // Get the friendship document
      let friendship;
      try {
        friendship = await databases.getDocument(
          DATABASE_ID,
          FRIENDSHIPS_COLLECTION_ID,
          friendshipId
        );
      } catch (err) {
        return res.json({ success: false, error: 'Friendship not found' }, 404);
      }

      // Verify the authenticated user is the recipient (userB)
      if (friendship.userB !== authenticatedUserId) {
        return res.json({ 
          success: false, 
          error: 'Unauthorized: You can only accept requests sent to you' 
        }, 403);
      }

      if (friendship.status !== 'pending') {
        return res.json({ 
          success: false, 
          error: `Cannot accept friendship with status: ${friendship.status}` 
        }, 400);
      }

      // Check if either user has blocked the other
      const blockCheck = await checkBlockStatus(
        databases, 
        DATABASE_ID, 
        BLOCKED_USERS_COLLECTION_ID, 
        friendship.userA, 
        friendship.userB
      );
      
      if (blockCheck.anyBlock) {
        // If a block exists, delete the pending request
        await databases.deleteDocument(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, friendshipId);
        
        return res.json({ 
          success: false, 
          error: 'Cannot accept friend request due to blocking. Request has been deleted.',
          blockDetails: blockCheck
        }, 403);
      }

      // Accept the friendship
      const updated = await databases.updateDocument(
        DATABASE_ID,
        FRIENDSHIPS_COLLECTION_ID,
        friendshipId,
        {
          status: 'accepted',
          lastInteractionAt: new Date().toISOString()
        }
      );

      return res.json({
        success: true,
        data: {
          friendshipId: updated.$id,
          status: 'accepted',
          friendId: friendship.userA
        }
      });
    }

    // ACTION: DECLINE FRIEND REQUEST
    else if (action === 'decline') {
      if (!friendshipId) {
        return res.json({ success: false, error: 'Missing friendshipId' }, 400);
      }

      // Get the friendship document
      let friendship;
      try {
        friendship = await databases.getDocument(
          DATABASE_ID,
          FRIENDSHIPS_COLLECTION_ID,
          friendshipId
        );
      } catch (err) {
        return res.json({ success: false, error: 'Friendship not found' }, 404);
      }

      // Verify the authenticated user is the recipient (userB)
      if (friendship.userB !== authenticatedUserId) {
        return res.json({ 
          success: false, 
          error: 'Unauthorized: You can only decline requests sent to you' 
        }, 403);
      }

      if (friendship.status !== 'pending') {
        return res.json({ 
          success: false, 
          error: `Cannot decline friendship with status: ${friendship.status}` 
        }, 400);
      }

      // Delete the pending request
      await databases.deleteDocument(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, friendshipId);

      return res.json({
        success: true,
        data: {
          deleted: true
        }
      });
    }

    // ACTION: CANCEL FRIEND REQUEST (sent by user)
    else if (action === 'cancel') {
      if (!friendshipId) {
        return res.json({ success: false, error: 'Missing friendshipId' }, 400);
      }

      // Get the friendship document
      let friendship;
      try {
        friendship = await databases.getDocument(
          DATABASE_ID,
          FRIENDSHIPS_COLLECTION_ID,
          friendshipId
        );
      } catch (err) {
        return res.json({ success: false, error: 'Friendship not found' }, 404);
      }

      // Verify the authenticated user is the sender (userA)
      if (friendship.userA !== authenticatedUserId) {
        return res.json({ 
          success: false, 
          error: 'Unauthorized: You can only cancel requests you sent' 
        }, 403);
      }

      if (friendship.status !== 'pending') {
        return res.json({ 
          success: false, 
          error: `Cannot cancel friendship with status: ${friendship.status}` 
        }, 400);
      }

      // Delete the pending request
      await databases.deleteDocument(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, friendshipId);

      return res.json({
        success: true,
        data: {
          deleted: true
        }
      });
    }

    else {
      return res.json({ success: false, error: 'Invalid action' }, 400);
    }

  } catch (err) {
    error(`Error: ${err.message}`);
    return res.json({ 
      success: false, 
      error: err.message || 'Operation failed' 
    }, 500);
  }
}

/**
 * Check if either user has blocked the other
 */
async function checkBlockStatus(databases, databaseId, collectionId, userId1, userId2) {
  try {
    const [blocksFrom1, blocksFrom2] = await Promise.all([
      databases.listDocuments(
        databaseId,
        collectionId,
        [
          Query.equal('userId', userId1),
          Query.equal('blockedUserId', userId2),
          Query.limit(1)
        ]
      ),
      databases.listDocuments(
        databaseId,
        collectionId,
        [
          Query.equal('userId', userId2),
          Query.equal('blockedUserId', userId1),
          Query.limit(1)
        ]
      )
    ]);

    return {
      user1BlockedUser2: blocksFrom1.documents.length > 0,
      user2BlockedUser1: blocksFrom2.documents.length > 0,
      anyBlock: blocksFrom1.documents.length > 0 || blocksFrom2.documents.length > 0
    };
  } catch (err) {
    console.error('Error checking block status:', err);
    return { user1BlockedUser2: false, user2BlockedUser1: false, anyBlock: false };
  }
}
