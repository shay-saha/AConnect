const { Client, Storage } = require('node-appwrite');
const { InputFile } = require('node-appwrite/file');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { finished } = require('stream/promises');

// Set ffmpeg binary path
ffmpeg.setFfmpegPath(ffmpegPath);

const SOURCE_BUCKET_ID = process.env.MEDIA_BUCKET_ID || '69457a120032ce0b23ae';
const THUMBNAILS_BUCKET_ID = process.env.THUMBNAILS_BUCKET_ID || 'thumbnails';

module.exports = async ({ req, res, log, error }) => {
  let eventData;
  try {
    eventData = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch (parseError) {
    error(`Failed to parse event body: ${parseError.message}`);
    return res.json({ success: false, error: 'Invalid event payload' }, 400);
  }

  const { $id: fileId, bucketId, mimeType, name: fileName } = eventData;

  // Initialize Client & Storage early (needed for both delete and create operations)
  const client = new Client()
    .setEndpoint(process.env.APPWRITE_ENDPOINT)
    .setProject(process.env.APPWRITE_PROJECT_ID)
    .setKey(process.env.APPWRITE_API_KEY);

  const storage = new Storage(client);

  // ─────────────────────────────────────────────────────────────────────────────
  // Handle Delete Event
  // ─────────────────────────────────────────────────────────────────────────────
  const eventType = req.headers['x-appwrite-event'];

  if (eventType && eventType.endsWith('.delete')) {
    if (bucketId !== SOURCE_BUCKET_ID) return res.json({ success: true, skipped: true });

    log(`Source file deleted (${fileId}). Removing thumbnail...`);
    try {
      // Attempt to delete the thumbnail with the same ID
      await storage.deleteFile(THUMBNAILS_BUCKET_ID, fileId);
      log('Thumbnail deleted successfully.');
    } catch (err) {
      // Ignore 404 errors (if thumbnail was already gone or never existed)
      if (err.code !== 404) {
        error(`Failed to delete thumbnail: ${err.message}`);
      } else {
        log('Thumbnail not found, skipping cleanup.');
      }
    }
    return res.json({ success: true, type: 'delete' });
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Guards (for create events)
  // ─────────────────────────────────────────────────────────────────────────────
  if (bucketId === THUMBNAILS_BUCKET_ID) return res.json({ success: true, skipped: true });
  if (bucketId !== SOURCE_BUCKET_ID) return res.json({ success: true, skipped: true });
  if (!mimeType || !mimeType.startsWith('video/')) return res.json({ success: true, skipped: true });

  log(`Processing: ${fileName} (${fileId})`);

  // Define paths
  const tempDir = '/tmp';
  const inputVideoPath = path.join(tempDir, `input_${fileId}.mp4`);
  const outputThumbnailPath = path.join(tempDir, `thumb_${fileId}.jpg`);

  try {
    // ─────────────────────────────────────────────────────────────────────────────
    // 2. Download Video to Disk (Streamed)
    // ─────────────────────────────────────────────────────────────────────────────
    // We use Node native fetch + streams to avoid loading 500MB into RAM
    // and to bypass the FFmpeg DNS issue.

    const fileUrl = `${process.env.APPWRITE_ENDPOINT}/storage/buckets/${bucketId}/files/${fileId}/view?project=${process.env.APPWRITE_PROJECT_ID}`;

    log(`Downloading video stream to ${inputVideoPath}...`);

    const response = await fetch(fileUrl, {
      headers: {
        'X-Appwrite-Project': process.env.APPWRITE_PROJECT_ID,
        'X-Appwrite-Key': process.env.APPWRITE_API_KEY
      }
    });

    if (!response.ok) throw new Error(`Failed to fetch video: ${response.statusText}`);

    // Pipe the Web Stream to a Node File Stream
    const fileStream = fs.createWriteStream(inputVideoPath);
    await finished(Readable.fromWeb(response.body).pipe(fileStream));

    log(`Download complete.`);

    // ─────────────────────────────────────────────────────────────────────────────
    // 3. Generate Thumbnail (Local File)
    // ─────────────────────────────────────────────────────────────────────────────
    log(`Generating thumbnail from local file...`);

    await new Promise((resolve, reject) => {
      ffmpeg(inputVideoPath)
        .on('start', () => log(`FFmpeg processing started`))
        .on('error', (err, stdout, stderr) => {
          if (stderr) error(`FFmpeg stderr: ${stderr}`);
          reject(err);
        })
        .on('end', () => resolve())
        .screenshots({
          timestamps: ['00:00:01'],
          filename: `thumb_${fileId}.jpg`,
          folder: tempDir,
          size: '640x?',
        });
    });

    // Verify thumbnail creation
    if (!fs.existsSync(outputThumbnailPath)) {
      throw new Error('Thumbnail file was not created');
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 4. Upload Thumbnail
    // ─────────────────────────────────────────────────────────────────────────────
    log(`Uploading thumbnail...`);

    // InputFile.fromPath streams the upload (Low Memory)
    const thumbnailInput = InputFile.fromPath(outputThumbnailPath, `${fileId}.jpg`);

    try {
      await storage.createFile(THUMBNAILS_BUCKET_ID, fileId, thumbnailInput);
    } catch (uploadError) {
      if (uploadError.code === 409) {
        log(`Thumbnail exists, updating...`);
        await storage.deleteFile(THUMBNAILS_BUCKET_ID, fileId);
        await storage.createFile(
          THUMBNAILS_BUCKET_ID,
          fileId,
          InputFile.fromPath(outputThumbnailPath, `${fileId}.jpg`)
        );
      } else {
        throw uploadError;
      }
    }

    // Cleanup
    await cleanup([inputVideoPath, outputThumbnailPath], log);

    return res.json({ success: true, fileId });

  } catch (err) {
    error(`Error: ${err.message}`);
    await cleanup([inputVideoPath, outputThumbnailPath], log);
    return res.json({ success: false, error: err.message }, 500);
  }
};

async function cleanup(files, log) {
  for (const f of files) {
    try {
      if (fs.existsSync(f)) await fs.promises.unlink(f);
    } catch (e) {
      log(`Cleanup failed for ${f}: ${e.message}`);
    }
  }
}