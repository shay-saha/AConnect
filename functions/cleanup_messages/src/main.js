import { Client, Databases, Query } from 'node-appwrite';

export default async function main({ req, res, log, error }) {
    const client = new Client()
        .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT)
        .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID)
        .setKey(process.env.APPWRITE_API_KEY);

    const db = new Databases(client);
    const DB_ID = process.env.APPWRITE_DATABASE_ID;
    const MSG_COL_ID = process.env.MESSAGES_COLLECTION_ID;

    // 1. Calculate cutoff (15 days ago)
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 15);

    log(`Running Cleanup. Deleting messages before ${cutoffDate.toISOString()}`);

    try {
        let totalDeleted = 0;
        let hasMore = true;

        // Loop to handle pagination - delete in batches of 100
        while (hasMore) {
            // 2. Fetch old messages (Limit 100 at a time for safety)
            const response = await db.listDocuments(
                DB_ID, MSG_COL_ID,
                [
                    Query.lessThan('$createdAt', cutoffDate.toISOString()),
                    Query.limit(100)
                ]
            );

            // 3. Delete them
            const tasks = response.documents.map(doc =>
                db.deleteDocument(DB_ID, MSG_COL_ID, doc.$id)
            );

            await Promise.all(tasks);
            totalDeleted += tasks.length;

            // Check if there are more documents to delete
            hasMore = response.documents.length === 100;

            if (hasMore) {
                log(`Deleted batch of 100. Total so far: ${totalDeleted}`);
            }
        }

        log(`Cleanup complete. Deleted ${totalDeleted} old messages.`);
        return res.json({ success: true, deleted: totalDeleted });
    } catch (err) {
        error(err.message);
        return res.json({ success: false, error: err.message }, 500);
    }
}
