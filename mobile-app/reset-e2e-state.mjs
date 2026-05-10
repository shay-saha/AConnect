import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { Client, TablesDB, Query, ID, Users } from 'node-appwrite';

const loadEnv = () => {
  const candidates = ['.env.local', '.env', '.env.ci'];
  for (const file of candidates) {
    const fullPath = path.resolve(process.cwd(), file);
    if (fs.existsSync(fullPath)) {
      dotenv.config({ path: fullPath });
      return file;
    }
  }
  return null;
};

const envFile = loadEnv();
if (!envFile) {
  console.warn('No .env.local, .env, or .env.ci file found. Relying on process env only.');
}

const requireEnv = (key) => {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required env var: ${key}`);
  }
  return value;
};

const endpoint = requireEnv('EXPO_PUBLIC_APPWRITE_ENDPOINT');
const projectId = requireEnv('EXPO_PUBLIC_APPWRITE_PROJECT_ID');
const apiKey = requireEnv('APPWRITE_API_KEY');
const databaseId = requireEnv('EXPO_PUBLIC_DATABASE_ID');
const communitiesCollectionId = requireEnv('EXPO_PUBLIC_COMMUNITIES_COLLECTION_ID');
const membershipsCollectionId = requireEnv('EXPO_PUBLIC_MEMBERSHIPS_COLLECTION_ID');
const profilesCollectionId = requireEnv('EXPO_PUBLIC_PROFILES_COLLECTION_ID');
const onboardingFlowsCollectionId = requireEnv('EXPO_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID');
const postsCollectionId = requireEnv('EXPO_PUBLIC_POSTS_COLLECTION_ID');

const e2eUserId = requireEnv('E2E_USER_ID');
const e2eCommunityId = requireEnv('E2E_COMMUNITY_ID');
const seedPostId = process.env.E2E_POST_ID || 'e2e_seed_post';

const client = new Client()
  .setEndpoint(endpoint)
  .setProject(projectId)
  .setKey(apiKey);

const tables = new TablesDB(client);
const users = new Users(client);
const log = (msg) => console.log(`[mobile-e2e] ${msg}`);

const isNotFound = (err) => {
  const msg = String(err?.message || err || '').toLowerCase();
  return err?.code === 404 || msg.includes('not found');
};

const isUnknownAttribute = (err) => {
  const msg = String(err?.message || err || '');
  return msg.includes('Unknown attribute:');
};

const ensureCommunity = async () => {
  await tables.getRow({
    databaseId,
    tableId: communitiesCollectionId,
    rowId: e2eCommunityId,
  });
};

const clearUserSessions = async () => {
  await users.deleteSessions({
    userId: e2eUserId,
  });
  log('Existing user sessions cleared.');
};

const ensureMembership = async () => {
  const res = await tables.listRows({
    databaseId,
    tableId: membershipsCollectionId,
    queries: [
      Query.equal('userId', e2eUserId),
      Query.equal('communityId', e2eCommunityId),
      Query.limit(1),
    ],
  });

  if (res.rows?.length) {
    const membership = res.rows[0];
    await tables.updateRow({
      databaseId,
      tableId: membershipsCollectionId,
      rowId: membership.$id,
      data: {
        userId: e2eUserId,
        communityId: e2eCommunityId,
        role: membership.role || 'member',
      },
    });
    log('Membership verified.');
    return;
  }

  await tables.createRow({
    databaseId,
    tableId: membershipsCollectionId,
    rowId: ID.unique(),
    data: {
      userId: e2eUserId,
      communityId: e2eCommunityId,
      role: 'member',
    },
  });
  log('Membership created.');
};

const getLatestOnboardingVersion = async () => {
  const response = await tables.listRows({
    databaseId,
    tableId: onboardingFlowsCollectionId,
    queries: [
      Query.equal('communityId', e2eCommunityId),
      Query.orderDesc('version'),
      Query.limit(1),
    ],
  });

  const version = Number(response.rows?.[0]?.version ?? 0);
  return Number.isFinite(version) && version > 0 ? version : 0;
};

const ensureProfile = async () => {
  const latestOnboardingVersion = await getLatestOnboardingVersion();
  const basePayload = {
    displayName: 'E2E Member',
    bio: 'Seeded profile for mobile E2E tests.',
    avatarUrl: null,
    status: 'online',
  };
  const payloads = [
    {
      ...basePayload,
      onboardingStatus: 'done',
      ...(latestOnboardingVersion > 0
        ? {
            onboardingVersion: latestOnboardingVersion,
            onboardingAnswers: '{}',
          }
        : {}),
    },
    {
      ...basePayload,
      onboardingStatus: 'done',
      ...(latestOnboardingVersion > 0
        ? {
            onboardingVersion: latestOnboardingVersion,
          }
        : {}),
    },
    {
      ...basePayload,
      onboardingStatus: 'done',
    },
    basePayload,
  ];

  const writeProfile = async (mode) => {
    let lastError;

    for (const data of payloads) {
      try {
        if (mode === 'update') {
          await tables.updateRow({
            databaseId,
            tableId: profilesCollectionId,
            rowId: e2eUserId,
            data,
          });
        } else {
          await tables.createRow({
            databaseId,
            tableId: profilesCollectionId,
            rowId: e2eUserId,
            data,
          });
        }

        return true;
      } catch (err) {
        if (mode === 'update' && isNotFound(err)) {
          return false;
        }

        if (!isUnknownAttribute(err)) {
          throw err;
        }

        lastError = err;
      }
    }

    throw lastError;
  };

  if (await writeProfile('update')) {
    log('Profile updated.');
    return;
  }

  await writeProfile('create');
  log('Profile created.');
};

const ensureSeedPost = async () => {
  const payload = {
    communityId: e2eCommunityId,
    authorId: e2eUserId,
    type: 'Article',
    title: 'E2E Seed Post',
    content: 'Seeded post for mobile E2E tests.',
    mediaUrls: [],
    likeCount: 0,
    commentCount: 0,
    shareCount: 0,
  };

  try {
    await tables.updateRow({
      databaseId,
      tableId: postsCollectionId,
      rowId: seedPostId,
      data: payload,
    });
    log('Seed post updated.');
  } catch (err) {
    if (!isNotFound(err)) throw err;
    await tables.createRow({
      databaseId,
      tableId: postsCollectionId,
      rowId: seedPostId,
      data: payload,
    });
    log('Seed post created.');
  }
};

const run = async () => {
  log(`Loaded env from ${envFile ?? 'process.env'}.`);
  await clearUserSessions();
  await ensureCommunity();
  await ensureProfile();
  await ensureMembership();
  await ensureSeedPost();
  log('Mobile E2E seed complete.');
};

run().catch((err) => {
  console.error('[mobile-e2e] Failed:', err);
  process.exit(1);
});
