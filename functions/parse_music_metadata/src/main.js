const { Client, Storage, Databases, ID } = require('node-appwrite');
const { InputFile } = require('node-appwrite/file');
const mm = require('music-metadata');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { finished } = require('stream/promises');

// Configuration - uses same bucket as feed media
const SOURCE_BUCKET_ID = process.env.MEDIA_BUCKET_ID || '69457a120032ce0b23ae';
const THUMBNAILS_BUCKET_ID = process.env.THUMBNAILS_BUCKET_ID || 'thumbnails';
const DATABASE_ID = process.env.DATABASE_ID || '69443cdc0025709cffb9';
const COLLECTION_ID = process.env.MUSIC_METADATA_COLLECTION_ID || 'music_metadata';

module.exports = async ({ req, res, log, error }) => {
  // ─────────────────────────────────────────────────────────────────────────────
  // Parse Event Data
  // ─────────────────────────────────────────────────────────────────────────────
  let eventData;
  try {
    eventData = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch (parseError) {
    error(`Failed to parse event body: ${parseError.message}`);
    return res.json({ success: false, error: 'Invalid event payload' }, 400);
  }

  const { $id: fileId, bucketId, mimeType, name: fileName } = eventData;
  
  // Get event type from headers
  const eventType = req.headers['x-appwrite-event'] || '';
  const isDeleteEvent = eventType.includes('.delete');
  const isCreateEvent = eventType.includes('.create');

  log(`Event received: ${eventType}, fileId: ${fileId}, bucketId: ${bucketId}`);

  // Initialize Appwrite SDK
  const client = new Client()
    .setEndpoint(process.env.APPWRITE_ENDPOINT)
    .setProject(process.env.APPWRITE_PROJECT_ID)
    .setKey(process.env.APPWRITE_API_KEY);

  const storage = new Storage(client);
  const databases = new Databases(client);

  // ─────────────────────────────────────────────────────────────────────────────
  // Handle Delete Event - cleanup metadata and cover art when source file is deleted
  // ─────────────────────────────────────────────────────────────────────────────
  if (isDeleteEvent) {
    // Skip if not from source bucket
    if (bucketId && bucketId !== SOURCE_BUCKET_ID) {
      log(`Skipping delete: wrong bucket (${bucketId})`);
      return res.json({ success: true, skipped: 'Wrong bucket' });
    }

    log(`Source file deleted (${fileId}). Attempting to clean up metadata and cover art...`);
    
    let deletedCoverArt = false;
    let deletedMetadata = false;
    
    try {
      // Try to get the metadata document to find the cover art ID
      const metaDoc = await databases.getDocument(DATABASE_ID, COLLECTION_ID, fileId);
      log(`Found metadata document for ${fileId}`);
      
      // Delete cover art if it exists
      if (metaDoc.coverArtId) {
        try {
          await storage.deleteFile(THUMBNAILS_BUCKET_ID, metaDoc.coverArtId);
          deletedCoverArt = true;
          log(`Cover art deleted: ${metaDoc.coverArtId}`);
        } catch (coverErr) {
          if (coverErr.code === 404) {
            log('Cover art already deleted or not found.');
          } else {
            error(`Failed to delete cover art: ${coverErr.message}`);
          }
        }
      } else {
        log('No cover art associated with this file.');
      }

      // Delete metadata document
      await databases.deleteDocument(DATABASE_ID, COLLECTION_ID, fileId);
      deletedMetadata = true;
      log(`Metadata document deleted for ${fileId}`);
      
    } catch (err) {
      // 404 means metadata doesn't exist (file might not have been audio)
      if (err.code === 404) {
        log(`No metadata found for ${fileId} (file may not have been audio)`);
      } else {
        error(`Failed to cleanup metadata: ${err.message}`);
      }
    }
    
    return res.json({ 
      success: true, 
      deleted: true,
      deletedCoverArt,
      deletedMetadata
    });
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Guards for Create Event
  // ─────────────────────────────────────────────────────────────────────────────
  if (bucketId !== SOURCE_BUCKET_ID) {
    return res.json({ success: true, skipped: 'Wrong bucket' });
  }
  
  // Only process audio files
  if (!mimeType || !mimeType.startsWith('audio/')) {
    return res.json({ success: true, skipped: 'Not an audio file' });
  }

  // Define paths
  const tempDir = '/tmp';
  const inputAudioPath = path.join(tempDir, `input_${fileId}${path.extname(fileName || '.mp3')}`);
  let coverArtPath = null;

  log(`Processing music file: ${fileName} (${fileId})`);

  try {
    // ─────────────────────────────────────────────────────────────────────────────
    // 1. Download Audio File
    // ─────────────────────────────────────────────────────────────────────────────
    const fileUrl = `${process.env.APPWRITE_ENDPOINT}/storage/buckets/${bucketId}/files/${fileId}/view?project=${process.env.APPWRITE_PROJECT_ID}`;
    
    const response = await fetch(fileUrl, {
      headers: {
        'X-Appwrite-Project': process.env.APPWRITE_PROJECT_ID,
        'X-Appwrite-Key': process.env.APPWRITE_API_KEY
      }
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch audio: ${response.statusText}`);
    }

    const fileStream = fs.createWriteStream(inputAudioPath);
    await finished(Readable.fromWeb(response.body).pipe(fileStream));

    log('Audio file downloaded, parsing metadata...');

    // ─────────────────────────────────────────────────────────────────────────────
    // 2. Parse Metadata (Title, Artist, Album, Lyrics, Cover Art)
    // ─────────────────────────────────────────────────────────────────────────────
    const metadata = await mm.parseFile(inputAudioPath);
    const common = metadata.common;
    const format = metadata.format;

    const title = common.title || stripExtension(fileName);
    const artist = common.artist || null;
    const album = common.album || null;
    const year = common.year || null;
    const genre = common.genre ? common.genre.join(', ') : null;
    const trackNumber = common.track?.no || null;
    const duration = format.duration ? Math.round(format.duration) : null;

    // Lyrics can be an array of objects or strings depending on tag format
    let lyrics = null;
    if (common.lyrics && common.lyrics.length > 0) {
      // Handle both string arrays and structured lyrics objects
      lyrics = common.lyrics.map(l => typeof l === 'string' ? l : l.text).join('\n');
    }

    log(`Parsed: "${title}" by ${artist || 'Unknown'}, duration: ${duration}s`);

    let coverArtId = null;

    // ─────────────────────────────────────────────────────────────────────────────
    // 3. Extract and Upload Cover Art (if exists)
    // ─────────────────────────────────────────────────────────────────────────────
    if (common.picture && common.picture.length > 0) {
      const picture = common.picture[0]; // Take the first/primary image
      
      // Determine extension from MIME type
      let ext = 'jpg';
      if (picture.format) {
        if (picture.format.includes('png')) ext = 'png';
        else if (picture.format.includes('gif')) ext = 'gif';
        else if (picture.format.includes('webp')) ext = 'webp';
      }
      
      coverArtPath = path.join(tempDir, `cover_${fileId}.${ext}`);

      // Write buffer to disk
      await fs.promises.writeFile(coverArtPath, picture.data);

      log(`Uploading extracted cover art (${picture.data.length} bytes)...`);
      const coverInput = InputFile.fromPath(coverArtPath, `cover_${fileId}.${ext}`);

      // Upload to Thumbnails Bucket (same bucket used for video thumbnails)
      const coverFile = await storage.createFile(
        THUMBNAILS_BUCKET_ID,
        ID.unique(),
        coverInput
      );
      coverArtId = coverFile.$id;
      log(`Cover art uploaded: ${coverArtId}`);
    }

    // ─────────────────────────────────────────────────────────────────────────────
    // 4. Save Metadata to Database
    // ─────────────────────────────────────────────────────────────────────────────
    log(`Saving metadata to database...`);

    // Check if document already exists (in case of re-processing)
    let existingDoc = null;
    try {
      existingDoc = await databases.getDocument(DATABASE_ID, COLLECTION_ID, fileId);
    } catch (e) {
      // Document doesn't exist, that's fine
    }

    const metadataPayload = {
      fileId: fileId,
      bucketId: bucketId,
      fileName: fileName,
      title: title,
      artist: artist,
      album: album,
      year: year,
      genre: genre,
      trackNumber: trackNumber,
      duration: duration,
      lyrics: lyrics,
      coverArtId: coverArtId,
      mimeType: mimeType,
      processedAt: new Date().toISOString()
    };

    if (existingDoc) {
      // Update existing document
      // If there's an old cover art, delete it first
      if (existingDoc.coverArtId && existingDoc.coverArtId !== coverArtId) {
        try {
          await storage.deleteFile(THUMBNAILS_BUCKET_ID, existingDoc.coverArtId);
        } catch (e) {
          log(`Failed to delete old cover art: ${e.message}`);
        }
      }
      await databases.updateDocument(DATABASE_ID, COLLECTION_ID, fileId, metadataPayload);
      log('Metadata updated.');
    } else {
      // Create new document using fileId as document ID for easy linking
      await databases.createDocument(DATABASE_ID, COLLECTION_ID, fileId, metadataPayload);
      log('Metadata created.');
    }

    // Cleanup temp files
    await cleanup([inputAudioPath, coverArtPath], log);

    return res.json({ 
      success: true, 
      data: { 
        title, 
        artist, 
        album,
        duration,
        coverArtId,
        hasLyrics: !!lyrics
      } 
    });

  } catch (err) {
    error(`Error processing music file: ${err.message}`);
    error(err.stack);
    await cleanup([inputAudioPath, coverArtPath], log);
    return res.json({ success: false, error: err.message }, 500);
  }
};

/**
 * Remove file extension from filename
 */
function stripExtension(filename) {
  if (!filename) return 'Unknown Title';
  const lastDot = filename.lastIndexOf('.');
  return lastDot > 0 ? filename.substring(0, lastDot) : filename;
}

/**
 * Clean up temporary files
 */
async function cleanup(files, log) {
  for (const f of files) {
    if (f) {
      try {
        if (fs.existsSync(f)) {
          await fs.promises.unlink(f);
        }
      } catch (e) {
        log(`Cleanup failed for ${f}: ${e.message}`);
      }
    }
  }
}
