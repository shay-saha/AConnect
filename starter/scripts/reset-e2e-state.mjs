import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { Client, TablesDB, Query, ID } from 'node-appwrite';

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

const endpoint = requireEnv('NEXT_PUBLIC_APPWRITE_ENDPOINT');
const projectId = requireEnv('NEXT_PUBLIC_APPWRITE_PROJECT_ID');
const apiKey = requireEnv('APPWRITE_API_KEY');
const databaseId = requireEnv('NEXT_PUBLIC_APPWRITE_DATABASE_ID');
const communitiesCollectionId = requireEnv('NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID');
const onboardingFlowsCollectionId = requireEnv('NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID');
const postsCollectionId = requireEnv('NEXT_PUBLIC_POSTS_COLLECTION_ID');
const profilesCollectionId = requireEnv('NEXT_PUBLIC_PROFILES_COLLECTION_ID');
const communitySettingsCollectionId = requireEnv('NEXT_PUBLIC_COMMUNITY_SETTINGS_COLLECTION_ID');
const adminUserId = process.env.ADMIN_USER_ID || '';
const e2eCommunityId = process.env.E2E_COMMUNITY_ID || '';

const client = new Client()
  .setEndpoint(endpoint)
  .setProject(projectId)
  .setKey(apiKey);

const tables = new TablesDB(client);
const log = (msg) => console.log(`[reset-e2e] ${msg}`);

const findCommunity = async () => {
  if (e2eCommunityId) {
    const community = await tables.getRow({
      databaseId,
      tableId: communitiesCollectionId,
      rowId: e2eCommunityId,
    });
    return community;
  }

  if (!adminUserId) {
    throw new Error('Missing ADMIN_USER_ID or E2E_COMMUNITY_ID. Provide one to locate the community.');
  }

  const res = await tables.listRows({
    databaseId,
    tableId: communitiesCollectionId,
    queries: [Query.equal('adminUserId', adminUserId), Query.limit(1)],
  });
  const community = res.rows?.[0];
  if (!community) {
    throw new Error(`No community found for admin user: ${adminUserId}`);
  }
  return community;
};

const resetOnboardingFlow = async (communityId) => {
  const res = await tables.listRows({
    databaseId,
    tableId: onboardingFlowsCollectionId,
    queries: [Query.equal('communityId', communityId), Query.orderDesc('version'), Query.limit(1)],
  });

  const rootId = 'q_root';
  const structure = {
    root_question_id: rootId,
    questions: {
      [rootId]: {
        id: rootId,
        text: 'Are you a student or alumni?',
        type: 'single_select',
        options: [
          { label: 'Student', value: 'student', next_question_id: null },
          { label: 'Alumni', value: 'alumni', next_question_id: null },
        ],
      },
    },
  };

  if (res.rows.length > 0) {
    const doc = res.rows[0];
    const nextVersion = (doc.version || 0) + 1;
    await tables.updateRow({
      databaseId,
      tableId: onboardingFlowsCollectionId,
      rowId: doc.$id,
      data: {
        communityId,
        version: nextVersion,
        structure: JSON.stringify(structure),
      },
    });
    log(`Onboarding flow reset (version ${nextVersion}).`);
  } else {
    await tables.createRow({
      databaseId,
      tableId: onboardingFlowsCollectionId,
      rowId: ID.unique(),
      data: {
        communityId,
        version: 1,
        structure: JSON.stringify(structure),
      },
    });
    log('Onboarding flow created (version 1).');
  }
};

const resetAdminProfile = async () => {
  if (!adminUserId) {
    log('Skipping admin profile reset (ADMIN_USER_ID not set).');
    return;
  }
  await tables.updateRow({
    databaseId,
    tableId: profilesCollectionId,
    rowId: adminUserId,
    data: {
      displayName: 'Administrator',
      bio: 'Community Administrator',
    },
  });
  log('Admin profile reset.');
};

const resetCommunitySettings = async (communityId) => {
  const res = await tables.listRows({
    databaseId,
    tableId: communitySettingsCollectionId,
    queries: [Query.equal('communityId', communityId), Query.limit(1)],
  });

  const payload = {
    communityId,
    icebreakerEnabled: false,
    aiProvider: 'deepseek',
    icebreakerBotId: 'icebreaker-bot',
    systemPrompt: '',
    blockedKeywords: [],
    enableModerationApi: false,
    openaiApiKey: '',
    moderationFailPolicy: 'open',
    enableAudit: false,
    auditGuidelines: '',
    useChatKeyForAudit: true,
    auditApiKey: '',
    auditFailPolicy: 'open',
    chatModel: 'deepseek-chat',
    auditModel: 'deepseek-chat',
  };

  if (res.rows.length > 0) {
    await tables.updateRow({
      databaseId,
      tableId: communitySettingsCollectionId,
      rowId: res.rows[0].$id,
      data: payload,
    });
    log('Community settings reset.');
  } else {
    await tables.createRow({
      databaseId,
      tableId: communitySettingsCollectionId,
      rowId: ID.unique(),
      data: payload,
    });
    log('Community settings created.');
  }
};

const deleteE2ePosts = async (communityId) => {
  let deleted = 0;
  const pageSize = 100;
  let cursor = null;

  while (true) {
    const queries = [
      Query.equal('communityId', communityId),
      Query.limit(pageSize),
    ];
    if (cursor) {
      queries.push(Query.cursorAfter(cursor));
    }

    const res = await tables.listRows({
      databaseId,
      tableId: postsCollectionId,
      queries,
    });

    const matches = res.rows.filter((post) =>
      typeof post.title === 'string' && post.title.startsWith('Test Post ')
    );

    for (const post of matches) {
      await tables.deleteRow({
        databaseId,
        tableId: postsCollectionId,
        rowId: post.$id,
      });
      deleted += 1;
    }

    if (res.rows.length < pageSize) break;
    cursor = res.rows[res.rows.length - 1].$id;
  }

  log(`Deleted ${deleted} E2E posts.`);
};

const run = async () => {
  log(`Loaded env from ${envFile ?? 'process.env'}.`);
  const community = await findCommunity();

  log(`Using community ${community.$id}.`);
  await resetOnboardingFlow(community.$id);
  await resetCommunitySettings(community.$id);
  await resetAdminProfile();
  await deleteE2ePosts(community.$id);

  log('Reset complete.');
};

run().catch((err) => {
  console.error('[reset-e2e] Failed:', err);
  process.exit(1);
});
