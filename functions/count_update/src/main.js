import { Client, Databases, Query } from 'node-appwrite';
import fs from 'node:fs';

const intOr = (value, fallback = 0) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.floor(value);
};

const parseBody = (req) => {
  if (!req?.body) return {};
  if (typeof req.body === 'object') return req.body;
  if (typeof req.body !== 'string') return {};
  try {
    return JSON.parse(req.body);
  } catch {
    return null;
  }
};

const json = (res, status, payload) => res.json(payload, status);

const isRunningInDocker = () => {
  if (process.env.APPWRITE_FUNCTION_RUNTIME_NAME || process.env.APPWRITE_FUNCTION_RUNTIME_VERSION) {
    return true;
  }
  try {
    if (fs.existsSync('/.dockerenv')) return true;
  } catch {
    // ignore
  }
  try {
    const cgroup = fs.readFileSync('/proc/1/cgroup', 'utf8');
    return cgroup.includes('docker') || cgroup.includes('containerd');
  } catch {
    return false;
  }
};

const hexLittleEndianToIpv4 = (hex) => {
  if (typeof hex !== 'string' || !/^[0-9A-Fa-f]{8}$/.test(hex)) return null;
  const b1 = parseInt(hex.slice(6, 8), 16);
  const b2 = parseInt(hex.slice(4, 6), 16);
  const b3 = parseInt(hex.slice(2, 4), 16);
  const b4 = parseInt(hex.slice(0, 2), 16);
  return [b1, b2, b3, b4].join('.');
};

const getDefaultGatewayIpv4 = () => {
  try {
    const content = fs.readFileSync('/proc/net/route', 'utf8');
    const lines = content.split('\n').slice(1);
    for (const line of lines) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 3) continue;
      const destination = cols[1];
      const gateway = cols[2];
      if (destination === '00000000') {
        return hexLittleEndianToIpv4(gateway);
      }
    }
  } catch {
    // ignore
  }
  return null;
};

const normalizeEndpointForDocker = ({ endpoint, log }) => {
  let nextEndpoint = String(endpoint || '').trim();
  if (!nextEndpoint) return nextEndpoint;
  if (!isRunningInDocker()) return nextEndpoint;

  const dockerHostOverride = (
    process.env.APPWRITE_FUNCTION_DOCKER_HOST ||
    process.env.APPWRITE_DOCKER_HOST ||
    ''
  ).trim();
  const dockerGateway = getDefaultGatewayIpv4();
  const dockerHost = dockerHostOverride || dockerGateway || 'host.docker.internal';

  try {
    const url = new URL(nextEndpoint);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
      const originalEndpoint = nextEndpoint;
      url.hostname = dockerHost;
      nextEndpoint = url.toString();
      log?.(
        `[count_update] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`
      );
    }
  } catch {
    if (nextEndpoint.includes('localhost') || nextEndpoint.includes('127.0.0.1')) {
      const originalEndpoint = nextEndpoint;
      nextEndpoint = nextEndpoint
        .replace('://localhost', `://${dockerHost}`)
        .replace('://127.0.0.1', `://${dockerHost}`)
        .replace(/^localhost/, dockerHost)
        .replace(/^127\\.0\\.0\\.1/, dockerHost);
      log?.(
        `[count_update] localhost endpoint detected; rewrote ${originalEndpoint} -> ${nextEndpoint}`
      );
    }
  }

  return nextEndpoint;
};

const buildClient = ({ req, log }) => {
  const rawEndpoint = (
    process.env.APPWRITE_FUNCTION_API_ENDPOINT ||
    process.env.APPWRITE_ENDPOINT ||
    ''
  ).trim();
  const endpoint = normalizeEndpointForDocker({ endpoint: rawEndpoint, log });
  const projectId = (
    process.env.APPWRITE_FUNCTION_PROJECT_ID ||
    process.env.APPWRITE_PROJECT_ID ||
    ''
  ).trim();

  if (!endpoint) {
    throw new Error('Missing APPWRITE_FUNCTION_API_ENDPOINT');
  }
  if (!projectId) {
    throw new Error('Missing APPWRITE_FUNCTION_PROJECT_ID');
  }

  const apiKey = (
    process.env.APPWRITE_API_KEY ||
    process.env.APPWRITE_FUNCTION_API_KEY ||
    req?.headers?.['x-appwrite-key'] ||
    ''
  ).trim();

  if (!apiKey) {
    throw new Error('Missing APPWRITE_API_KEY');
  }

  const client = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setKey(apiKey);

  client.setSelfSigned(true);
  return client;
};

const getConfig = () => {
  const databaseId = (
    process.env.APPWRITE_DATABASE_ID ||
    process.env.DATABASE_ID ||
    ''
  ).trim();

  if (!databaseId) {
    throw new Error('Missing APPWRITE_DATABASE_ID');
  }

  return {
    databaseId,
    postsCollectionId: (process.env.POSTS_COLLECTION_ID || 'posts').trim(),
    postLikesCollectionId: (process.env.POST_LIKES_COLLECTION_ID || 'post_likes').trim(),
    postCommentsCollectionId: (process.env.POST_COMMENTS_COLLECTION_ID || 'post_comments').trim(),
    postExternalSharesCollectionId: (
      process.env.POST_EXTERNAL_SHARES_COLLECTION_ID || 'post_external_shares'
    ).trim(),
    profilesCollectionId: (process.env.PROFILES_COLLECTION_ID || 'profiles').trim(),
    profileKudosCollectionId: (process.env.PROFILE_KUDOS_COLLECTION_ID || 'profile_kudos').trim(),
  };
};

const countByPostId = async ({ databases, databaseId, collectionId, postId }) => {
  const response = await databases.listDocuments(databaseId, collectionId, [
    Query.equal('postId', postId),
    Query.limit(1),
  ]);

  if (typeof response?.total === 'number') return Math.max(0, intOr(response.total, 0));
  return Array.isArray(response?.documents) ? response.documents.length : 0;
};

const countByProfileId = async ({ databases, databaseId, collectionId, profileId }) => {
  const response = await databases.listDocuments(databaseId, collectionId, [
    Query.equal('profileId', profileId),
    Query.limit(1),
  ]);
  if (typeof response?.total === 'number') return Math.max(0, intOr(response.total, 0));
  return Array.isArray(response?.documents) ? response.documents.length : 0;
};

const updatePostCounters = async ({ databases, databaseId, postsCollectionId, postId, counters }) => {
  const payload = {};
  if (typeof counters.likeCount === 'number') payload.likeCount = Math.max(0, intOr(counters.likeCount, 0));
  if (typeof counters.commentCount === 'number') payload.commentCount = Math.max(0, intOr(counters.commentCount, 0));
  if (typeof counters.shareCount === 'number') payload.shareCount = Math.max(0, intOr(counters.shareCount, 0));

  if (Object.keys(payload).length === 0) {
    throw new Error('No counter payload provided');
  }

  const updated = await databases.updateDocument(databaseId, postsCollectionId, postId, payload);
  return {
    likeCount: intOr(updated?.likeCount, payload.likeCount ?? 0),
    commentCount: intOr(updated?.commentCount, payload.commentCount ?? 0),
    shareCount: intOr(updated?.shareCount, payload.shareCount ?? 0),
  };
};

const requirePostId = (body) => {
  const postId = typeof body?.postId === 'string' ? body.postId.trim() : '';
  if (!postId) throw new Error('Missing postId');
  return postId;
};

const requireCommentId = (body) => {
  const commentId = typeof body?.commentId === 'string' ? body.commentId.trim() : '';
  if (!commentId) throw new Error('Missing commentId');
  return commentId;
};

const readHeader = (req, key) => {
  const direct = req?.headers?.[key];
  const lower = req?.headers?.[key.toLowerCase()];
  const value = direct ?? lower;
  if (Array.isArray(value)) return String(value[0] || '').trim();
  return String(value || '').trim();
};

const requireRequesterUserId = (req) => {
  const userId = readHeader(req, 'x-appwrite-user-id');
  if (!userId) throw new Error('Missing requester user id');
  return userId;
};

const listDocumentsPaginated = async ({ databases, databaseId, collectionId, queries = [] }) => {
  const pageSize = 100;
  const allDocs = [];
  let cursorAfter = '';

  while (true) {
    const response = await databases.listDocuments(databaseId, collectionId, [
      ...queries,
      Query.limit(pageSize),
      ...(cursorAfter ? [Query.cursorAfter(cursorAfter)] : []),
    ]);

    const docs = Array.isArray(response?.documents) ? response.documents : [];
    if (docs.length === 0) break;

    allDocs.push(...docs);
    cursorAfter = docs[docs.length - 1]?.$id || '';
    if (docs.length < pageSize || !cursorAfter) break;
  }

  return allDocs;
};

const collectCascadeCommentIds = ({ comments, parentCommentId }) => {
  const rootId = typeof parentCommentId === 'string' ? parentCommentId.trim() : '';
  if (!rootId) return [];

  const childrenByParent = new Map();
  for (const comment of comments || []) {
    const parentId =
      typeof comment?.parentCommentId === 'string' ? comment.parentCommentId.trim() : '';
    if (!parentId) continue;
    const children = childrenByParent.get(parentId) || [];
    children.push(comment.$id);
    childrenByParent.set(parentId, children);
  }

  const ids = new Set();
  const stack = [rootId];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || ids.has(current)) continue;

    ids.add(current);
    const children = childrenByParent.get(current) || [];
    for (const childId of children) {
      if (!ids.has(childId)) stack.push(childId);
    }
  }

  return Array.from(ids);
};

const chunkIds = (ids, size) => {
  const chunks = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
};

const deleteByPostId = async ({ databases, databaseId, collectionId, postId }) => {
  const pageSize = 100;
  let deleted = 0;

  while (true) {
    const response = await databases.listDocuments(databaseId, collectionId, [
      Query.equal('postId', postId),
      Query.limit(pageSize),
    ]);

    const docs = Array.isArray(response?.documents) ? response.documents : [];
    if (docs.length === 0) break;

    await Promise.all(
      docs.map((doc) => databases.deleteDocument(databaseId, collectionId, doc.$id))
    );

    deleted += docs.length;
    if (docs.length < pageSize) break;
  }

  return deleted;
};

const reconcileKudosCount = async ({
  databases,
  databaseId,
  profilesCollectionId,
  profileKudosCollectionId,
  profileId,
  log,
  maxAttempts = 5,
}) => {
  let lastObserved = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const observed = await countByProfileId({
      databases,
      databaseId,
      collectionId: profileKudosCollectionId,
      profileId,
    });
    lastObserved = Math.max(0, intOr(observed, 0));

    const updated = await databases.updateDocument(
      databaseId,
      profilesCollectionId,
      profileId,
      { kudosCount: lastObserved }
    );
    const written = Math.max(0, intOr(updated?.kudosCount, lastObserved));

    const observedAfterWrite = await countByProfileId({
      databases,
      databaseId,
      collectionId: profileKudosCollectionId,
      profileId,
    });
    const canonical = Math.max(0, intOr(observedAfterWrite, 0));
    if (canonical === written) {
      if (attempt > 1) {
        log(
          `[count_update] reconcileKudosCount stabilized profile=${profileId} attempt=${attempt} kudosCount=${canonical}`
        );
      } else {
        log(`[count_update] reconcileKudosCount profile=${profileId} kudosCount=${canonical}`);
      }
      return canonical;
    }

    log(
      `[count_update] reconcileKudosCount retry profile=${profileId} attempt=${attempt} wrote=${written} observed=${canonical}`
    );
    lastObserved = canonical;
  }

  const updated = await databases.updateDocument(
    databaseId,
    profilesCollectionId,
    profileId,
    { kudosCount: lastObserved }
  );
  const finalCount = Math.max(0, intOr(updated?.kudosCount, lastObserved));
  log(
    `[count_update] reconcileKudosCount max-attempts profile=${profileId} kudosCount=${finalCount}`
  );
  return finalCount;
};

export default async ({ req, res, log, error }) => {
  try {
    const body = parseBody(req);
    if (body === null) return json(res, 400, { ok: false, error: 'Invalid JSON body' });

    // ── Appwrite DB-event path (profile_kudos create / delete) ────────────
    // When wired as an event trigger the request carries no "action" field;
    // instead req.body is the raw kudos document and x-appwrite-event tells
    // us what happened.
    const event = readHeader(req, 'x-appwrite-event');
    if (event) {
      const config = getConfig();
      const isKudosEvent = event.includes(config.profileKudosCollectionId);
      if (!isKudosEvent) return json(res, 200, { ok: true, skipped: true });

      const isCreate = event.includes('.create');
      const isDelete = event.includes('.delete');
      if (!isCreate && !isDelete) return json(res, 200, { ok: true, skipped: true });

      const profileId = typeof body?.profileId === 'string' ? body.profileId.trim() : '';
      if (!profileId) {
        log('[count_update] event: missing profileId in kudos document');
        return json(res, 200, { ok: true, skipped: true });
      }

      const client = buildClient({ req, log });
      const databases = new Databases(client);
      const eventType = isCreate ? 'create' : 'delete';
      const kudosCount = await reconcileKudosCount({
        databases,
        databaseId: config.databaseId,
        profilesCollectionId: config.profilesCollectionId,
        profileKudosCollectionId: config.profileKudosCollectionId,
        profileId,
        log,
      });
      log(`[count_update] event syncKudosCount profile=${profileId} type=${eventType} kudosCount=${kudosCount}`);

      return json(res, 200, { ok: true, profileId, kudosCount });
    }

    const action = typeof body.action === 'string' ? body.action : '';
    if (!action) return json(res, 400, { ok: false, error: 'Missing action' });

    const config = getConfig();
    const client = buildClient({ req, log });
    const databases = new Databases(client);

    if (action === 'syncLikeCount') {
      const postId = requirePostId(body);
      const likeCount = await countByPostId({
        databases,
        databaseId: config.databaseId,
        collectionId: config.postLikesCollectionId,
        postId,
      });

      const updated = await updatePostCounters({
        databases,
        databaseId: config.databaseId,
        postsCollectionId: config.postsCollectionId,
        postId,
        counters: { likeCount },
      });

      log(`[count_update] syncLikeCount post=${postId} likeCount=${updated.likeCount}`);
      return json(res, 200, { ok: true, postId, likeCount: updated.likeCount });
    }

    if (action === 'syncCommentCount') {
      const postId = requirePostId(body);
      const commentCount = await countByPostId({
        databases,
        databaseId: config.databaseId,
        collectionId: config.postCommentsCollectionId,
        postId,
      });

      const updated = await updatePostCounters({
        databases,
        databaseId: config.databaseId,
        postsCollectionId: config.postsCollectionId,
        postId,
        counters: { commentCount },
      });

      log(`[count_update] syncCommentCount post=${postId} commentCount=${updated.commentCount}`);
      return json(res, 200, { ok: true, postId, commentCount: updated.commentCount });
    }

    if (action === 'bumpShareCount') {
      const postId = requirePostId(body);
      const by = Math.max(-10, Math.min(10, intOr(body.by, 1)));

      const post = await databases.getDocument(config.databaseId, config.postsCollectionId, postId);
      const current = Math.max(0, intOr(post?.shareCount, 0));
      const nextShareCount = Math.max(0, current + by);

      const updated = await updatePostCounters({
        databases,
        databaseId: config.databaseId,
        postsCollectionId: config.postsCollectionId,
        postId,
        counters: { shareCount: nextShareCount },
      });

      log(`[count_update] bumpShareCount post=${postId} by=${by} shareCount=${updated.shareCount}`);
      return json(res, 200, { ok: true, postId, shareCount: updated.shareCount });
    }

    if (action === 'cleanupPostArtifacts') {
      const postId = requirePostId(body);

      const [likesDeleted, commentsDeleted, externalSharesDeleted] = await Promise.all([
        deleteByPostId({
          databases,
          databaseId: config.databaseId,
          collectionId: config.postLikesCollectionId,
          postId,
        }),
        deleteByPostId({
          databases,
          databaseId: config.databaseId,
          collectionId: config.postCommentsCollectionId,
          postId,
        }),
        deleteByPostId({
          databases,
          databaseId: config.databaseId,
          collectionId: config.postExternalSharesCollectionId,
          postId,
        }),
      ]);

      log(
        `[count_update] cleanupPostArtifacts post=${postId} likes=${likesDeleted} comments=${commentsDeleted} externalShares=${externalSharesDeleted}`
      );

      return json(res, 200, {
        ok: true,
        postId,
        deleted: {
          likes: likesDeleted,
          comments: commentsDeleted,
          externalShares: externalSharesDeleted,
        },
      });
    }

    if (action === 'deleteCommentCascade') {
      const postId = requirePostId(body);
      const commentId = requireCommentId(body);
      const requesterUserId = requireRequesterUserId(req);

      const targetComment = await databases.getDocument(
        config.databaseId,
        config.postCommentsCollectionId,
        commentId
      );

      if (String(targetComment?.postId || '') !== postId) {
        return json(res, 400, {
          ok: false,
          error: 'Comment does not belong to this post',
        });
      }

      if (String(targetComment?.userId || '') !== requesterUserId) {
        return json(res, 403, {
          ok: false,
          error: 'Only the comment owner can delete this comment',
        });
      }

      const parentCommentId =
        typeof targetComment?.parentCommentId === 'string'
          ? targetComment.parentCommentId.trim()
          : '';
      const rootCommentId =
        typeof targetComment?.rootCommentId === 'string'
          ? targetComment.rootCommentId.trim()
          : '';

      let candidateComments = [];
      if (!parentCommentId) {
        candidateComments = await listDocumentsPaginated({
          databases,
          databaseId: config.databaseId,
          collectionId: config.postCommentsCollectionId,
          queries: [Query.equal('postId', postId), Query.equal('rootCommentId', commentId)],
        });
      } else if (rootCommentId) {
        candidateComments = await listDocumentsPaginated({
          databases,
          databaseId: config.databaseId,
          collectionId: config.postCommentsCollectionId,
          queries: [Query.equal('postId', postId), Query.equal('rootCommentId', rootCommentId)],
        });
      } else {
        candidateComments = await listDocumentsPaginated({
          databases,
          databaseId: config.databaseId,
          collectionId: config.postCommentsCollectionId,
          queries: [Query.equal('postId', postId)],
        });
      }

      const idsToDelete = collectCascadeCommentIds({
        comments: candidateComments,
        parentCommentId: commentId,
      });

      if (!idsToDelete.includes(commentId)) {
        idsToDelete.unshift(commentId);
      }

      for (const batch of chunkIds(idsToDelete, 25)) {
        await Promise.all(
          batch.map((id) =>
            databases.deleteDocument(config.databaseId, config.postCommentsCollectionId, id)
          )
        );
      }

      const commentCount = await countByPostId({
        databases,
        databaseId: config.databaseId,
        collectionId: config.postCommentsCollectionId,
        postId,
      });

      const updated = await updatePostCounters({
        databases,
        databaseId: config.databaseId,
        postsCollectionId: config.postsCollectionId,
        postId,
        counters: { commentCount },
      });

      log(
        `[count_update] deleteCommentCascade post=${postId} comment=${commentId} deleted=${idsToDelete.length} by=${requesterUserId}`
      );

      return json(res, 200, {
        ok: true,
        postId,
        commentId,
        deletedCount: idsToDelete.length,
        deletedCommentIds: idsToDelete,
        commentCount: updated.commentCount,
      });
    }

    if (action === 'syncKudosCount') {
      const profileId = typeof body?.profileId === 'string' ? body.profileId.trim() : '';
      if (!profileId) return json(res, 400, { ok: false, error: 'Missing profileId' });

      const kudosCount = await reconcileKudosCount({
        databases,
        databaseId: config.databaseId,
        profilesCollectionId: config.profilesCollectionId,
        profileKudosCollectionId: config.profileKudosCollectionId,
        profileId,
        log,
      });
      return json(res, 200, { ok: true, profileId, kudosCount });
    }

    // Removed: bumpKudosCount HTTP action — kudosCount deltas are now
    // handled by the DB-event path above (profile_kudos create / delete
    // triggers), so no client-initiated HTTP bump is needed.
    //
    // if (action === 'bumpKudosCount') {
    //   const profileId = typeof body?.profileId === 'string' ? body.profileId.trim() : '';
    //   if (!profileId) return json(res, 400, { ok: false, error: 'Missing profileId' });
    //   const by = Math.max(-1, Math.min(1, intOr(body.by, 1)));
    //   const kudosCount = await bumpKudosCounter({
    //     databases, databaseId: config.databaseId,
    //     profilesCollectionId: config.profilesCollectionId,
    //     profileId, by, log,
    //   });
    //   return json(res, 200, { ok: true, profileId, kudosCount });
    // }

    return json(res, 400, { ok: false, error: `Unknown action: ${action}` });
  } catch (err) {
    const message = String(err?.message || err || 'Unknown error');
    error(`[count_update] ${message}`);
    return json(res, 500, { ok: false, error: message });
  }
};
