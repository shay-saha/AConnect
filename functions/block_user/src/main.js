// appwrite-functions/block-user/src/index.js
import { Client, Databases, Query, ID, Permission, Role } from 'node-appwrite';
import fs from "node:fs";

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
      log?.(`[block_user] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
    }
  } catch {
    if (nextEndpoint.includes("localhost") || nextEndpoint.includes("127.0.0.1")) {
      const originalEndpoint = nextEndpoint;
      nextEndpoint = nextEndpoint
        .replace("://localhost", `://${dockerHost}`)
        .replace("://127.0.0.1", `://${dockerHost}`)
        .replace(/^localhost/, dockerHost)
        .replace(/^127\\.0\\.0\\.1/, dockerHost);
      log?.(`[block_user] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`);
    }
  }

  return nextEndpoint;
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

const listProfilesByIds = async (
  databases,
  databaseId,
  collectionId,
  userIds
) => {
  const uniqueUserIds = [...new Set((userIds || []).filter(Boolean))];
  if (uniqueUserIds.length === 0) {
    return {};
  }

  const response = await databases.listDocuments(
    databaseId,
    collectionId,
    [
      Query.equal('$id', uniqueUserIds),
      Query.limit(uniqueUserIds.length),
    ]
  );

  return Object.fromEntries(
    (response.documents || []).map((profile) => [
      profile.$id,
      {
        $id: profile.$id,
        displayName: profile.displayName || 'Unknown User',
        avatarUrl: profile.avatarUrl || null,
      },
    ])
  );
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
    const projectId = (
      process.env.APPWRITE_FUNCTION_PROJECT_ID ||
      process.env.APPWRITE_PROJECT_ID ||
      "696e11d9003bb5f75c5d"
    ).trim();
    const apiKey = process.env.APPWRITE_API_KEY;

    if (!endpoint || !projectId || !apiKey) {
      return res.json({ 
        success: false, 
        error: "Server configuration error" 
      }, 500);
    }

    const client = new Client()
      .setEndpoint(endpoint)
      .setProject(projectId)
      .setKey(apiKey);

    const databases = new Databases(client);
    
    const DATABASE_ID = process.env.APPWRITE_DATABASE_ID || "696e19f50000300e3158";
    if (!DATABASE_ID) {
      return res.json({ 
        success: false, 
        error: "Missing DATABASE_ID" 
      }, 500);
    }

    const BLOCKED_USERS_COLLECTION_ID = process.env.BLOCKED_USERS_COLLECTION_ID || "blocked_users";
    const SHUFFLE_GROUPS_COLLECTION_ID = process.env.SHUFFLE_GROUPS_COLLECTION_ID || "shuffle_groups";
    const FRIENDSHIPS_COLLECTION_ID = process.env.FRIENDSHIPS_COLLECTION_ID || "friendships";
    const PROFILES_COLLECTION_ID = process.env.PROFILES_COLLECTION_ID || "profiles";
    
    const MAX_BLOCKED_USERS = 50;
  
    // Extract authenticated user from request
    const authenticatedUserId = req.headers['x-appwrite-user-id'] || 
                                req.headers['x-appwrite-userid'] || 
                                req.variables?.APPWRITE_FUNCTION_USER_ID;

    if (!authenticatedUserId) {
      return res.json({ 
        success: false, 
        error: "Authentication required" 
      }, 401);
    }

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

    const { action, blockerId, targetUserId, communityId, limit = 50, offset = 0 } = body;

    // Validate action
    if (!action) {
      return res.json({ success: false, error: 'Missing action' }, 400);
    }

    if (action === 'block' || action === 'unblock' || action === 'list' || action === 'stats') {
      if (blockerId !== authenticatedUserId) {
        return res.json({ 
          success: false, 
          error: "Unauthorized: You can only perform actions on your own behalf" 
        }, 403);
      }
    }

    if (action === 'check') {
      // For check action, validate that at least one of the users is the authenticated user
      if (blockerId !== authenticatedUserId && targetUserId !== authenticatedUserId) {
        return res.json({ 
          success: false, 
          error: "Unauthorized: You can only check block status involving yourself" 
        }, 403);
      }
    }

    // ACTION: BLOCK USER
    if (action === 'block') {
      if (!blockerId || !targetUserId || !communityId) {
        return res.json({ success: false, error: 'Missing required fields' }, 400);
      }

      // Prevent self-blocking
      if (blockerId === targetUserId) {
        return res.json({ success: false, error: 'Cannot block yourself' }, 400);
      }

      // Check if already blocked (fast query)
      const existingBlocks = await databases.listDocuments(
        DATABASE_ID,
        BLOCKED_USERS_COLLECTION_ID,
        [
          Query.equal('userId', blockerId),
          Query.equal('blockedUserId', targetUserId),
          Query.limit(1)
        ]
      );

      if (existingBlocks.documents.length > 0) {
        return res.json({ success: false, error: 'User already blocked' }, 400);
      }

      // Check block limit (fast query)
      const userBlocks = await databases.listDocuments(
        DATABASE_ID,
        BLOCKED_USERS_COLLECTION_ID,
        [
          Query.equal('userId', blockerId),
          Query.limit(MAX_BLOCKED_USERS)
        ]
      );

      if (userBlocks.documents.length >= MAX_BLOCKED_USERS) {
        return res.json({ 
          success: false, 
          error: `Max ${MAX_BLOCKED_USERS} blocks reached` 
        }, 400);
      }

      // Check if they've ever been in a group together - COMPREHENSIVE PAGINATED SCAN
      let sharedGroup = false;
      const pageSize = 100; // Max Appwrite page size (can be up to 100)
      let cursor = null;
      let hasMore = true;
      let totalGroupsChecked = 0;

      log(`Checking group history for blocker ${blockerId} and target ${targetUserId} in community ${communityId}`);

      // Strategy 1: Check groups where blocker is a member (most efficient)
      while (!sharedGroup && hasMore) {
        const queries = [
          Query.equal('communityId', communityId),
          Query.contains('members', blockerId),
          Query.orderDesc('$createdAt'), // Check newest first (most likely to have recent activity)
          Query.limit(pageSize),
        ];
        
        if (cursor) {
          queries.push(Query.cursorAfter(cursor));
        }

        const groupsWithBlocker = await databases.listDocuments(
          DATABASE_ID,
          SHUFFLE_GROUPS_COLLECTION_ID,
          queries
        );

        const docs = groupsWithBlocker.documents || [];
        totalGroupsChecked += docs.length;
        
        for (const group of docs) {
          // Check if target is in the members array
          if (group.members && Array.isArray(group.members) && group.members.includes(targetUserId)) {
            sharedGroup = true;
            log(`Found shared group: ${group.$id} (round ${group.roundNumber || 'unknown'})`);
            break;
          }
        }

        // Check if we need to fetch more
        if (docs.length < pageSize) {
          hasMore = false;
        } else {
          cursor = docs[docs.length - 1]?.$id;
          if (!cursor) {
            hasMore = false;
          }
        }
      }

      // Strategy 2: If still not found, check groups where target is a member
      // This handles cases where blocker wasn't in the members array of groups we checked
      if (!sharedGroup) {
        log('No shared group found in blocker groups, checking target groups...');
        cursor = null;
        hasMore = true;
        
        while (!sharedGroup && hasMore) {
          const queries = [
            Query.equal('communityId', communityId),
            Query.contains('members', targetUserId),
            Query.orderDesc('$createdAt'),
            Query.limit(pageSize),
          ];
          
          if (cursor) {
            queries.push(Query.cursorAfter(cursor));
          }

          const groupsWithTarget = await databases.listDocuments(
            DATABASE_ID,
            SHUFFLE_GROUPS_COLLECTION_ID,
            queries
          );

          const docs = groupsWithTarget.documents || [];
          totalGroupsChecked += docs.length;
          
          for (const group of docs) {
            if (group.members && Array.isArray(group.members) && group.members.includes(blockerId)) {
              sharedGroup = true;
              log(`Found shared group in target groups: ${group.$id} (round ${group.roundNumber || 'unknown'})`);
              break;
            }
          }

          if (docs.length < pageSize) {
            hasMore = false;
          } else {
            cursor = docs[docs.length - 1]?.$id;
            if (!cursor) {
              hasMore = false;
            }
          }
        }
      }

      log(`Checked ${totalGroupsChecked} groups total`);

      if (!sharedGroup) {
        log(`No shared group found between ${blockerId} and ${targetUserId} in community ${communityId}`);
        return res.json({ 
          success: false, 
          error: 'You can only block users you have been in a group with at least once' 
        }, 400);
      }

      log(`Shared group confirmed between ${blockerId} and ${targetUserId}`);

      // Delete any friendship records for this pair, including historical duplicates.
      const pairFriendships = await listAllPairFriendships(
        databases,
        DATABASE_ID,
        FRIENDSHIPS_COLLECTION_ID,
        blockerId,
        targetUserId
      );

      const wasFriend = pairFriendships.some(
        (friendship) => String(friendship.status || '').toLowerCase() === 'accepted'
      );

      if (pairFriendships.length > 0) {
        await Promise.all(
          pairFriendships.map((friendship) =>
            databases.deleteDocument(DATABASE_ID, FRIENDSHIPS_COLLECTION_ID, friendship.$id)
          )
        );
      }

      // Create block record
      const blockDoc = await databases.createDocument(
        DATABASE_ID,
        BLOCKED_USERS_COLLECTION_ID,
        ID.unique(),
        {
          userId: blockerId,
          blockedUserId: targetUserId,
          blockedAt: new Date().toISOString()
        },
        [
          Permission.read(Role.user(blockerId)),
          Permission.delete(Role.user(blockerId))
        ]
      );

      return res.json({
        success: true,
        data: {
          blockId: blockDoc.$id,
          wasFriend,
          blockedAt: blockDoc.blockedAt
        }
      });
    }

    // ACTION: UNBLOCK USER
    else if (action === 'unblock') {
      if (!blockerId || !targetUserId) {
        return res.json({ success: false, error: 'Missing required fields' }, 400);
      }

      const blocks = await databases.listDocuments(
        DATABASE_ID,
        BLOCKED_USERS_COLLECTION_ID,
        [
          Query.equal('userId', blockerId),
          Query.equal('blockedUserId', targetUserId),
          Query.limit(1)
        ]
      );

      if (blocks.documents.length === 0) {
        return res.json({ success: false, error: 'User not blocked' }, 404);
      }

      await databases.deleteDocument(
        DATABASE_ID,
        BLOCKED_USERS_COLLECTION_ID,
        blocks.documents[0].$id
      );

      return res.json({ success: true });
    }

    // ACTION: CHECK BLOCK STATUS
    else if (action === 'check') {
      if (!blockerId || !targetUserId) {
        return res.json({ success: false, error: 'Missing required fields' }, 400);
      }

      const [blocksFromUser, blocksFromTarget] = await Promise.all([
        databases.listDocuments(
          DATABASE_ID,
          BLOCKED_USERS_COLLECTION_ID,
          [
            Query.equal('userId', blockerId),
            Query.equal('blockedUserId', targetUserId),
            Query.limit(1)
          ]
        ),
        databases.listDocuments(
          DATABASE_ID,
          BLOCKED_USERS_COLLECTION_ID,
          [
            Query.equal('userId', targetUserId),
            Query.equal('blockedUserId', blockerId),
            Query.limit(1)
          ]
        )
      ]);

      return res.json({
        success: true,
        data: {
          userBlockedTarget: blocksFromUser.documents.length > 0,
          targetBlockedUser: blocksFromTarget.documents.length > 0,
          anyBlock: blocksFromUser.documents.length > 0 || blocksFromTarget.documents.length > 0
        }
      });
    }

    // ACTION: GET BLOCKED USERS
    else if (action === 'list') {
      if (!blockerId) {
        return res.json({ success: false, error: 'Missing blockerId' }, 400);
      }

      const blocks = await databases.listDocuments(
        DATABASE_ID,
        BLOCKED_USERS_COLLECTION_ID,
        [
          Query.equal('userId', blockerId),
          Query.orderDesc('blockedAt'),
          Query.limit(limit),
          Query.offset(offset)
        ]
      );

      const profilesById = await listProfilesByIds(
        databases,
        DATABASE_ID,
        PROFILES_COLLECTION_ID,
        (blocks.documents || []).map((block) => block.blockedUserId)
      );

      return res.json({
        success: true,
        data: {
          total: blocks.total,
          blocks: (blocks.documents || []).map((block) => ({
            ...block,
            profile: profilesById[block.blockedUserId] || null,
          }))
        }
      });
    }

    // ACTION: GET BLOCK STATS
    else if (action === 'stats') {
      if (!blockerId) {
        return res.json({ success: false, error: 'Missing blockerId' }, 400);
      }

      const blocks = await databases.listDocuments(
        DATABASE_ID,
        BLOCKED_USERS_COLLECTION_ID,
        [
          Query.equal('userId', blockerId),
          Query.limit(MAX_BLOCKED_USERS)
        ]
      );

      return res.json({
        success: true,
        data: {
          totalBlocked: blocks.documents.length,
          maxAllowed: MAX_BLOCKED_USERS,
          remaining: Math.max(0, MAX_BLOCKED_USERS - blocks.documents.length)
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
};
