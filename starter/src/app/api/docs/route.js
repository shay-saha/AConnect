import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

/**
 * Serve the local markdown documentation file as plain text for the docs page.
 */
export async function GET() {
  try {
    const docsPath = path.join(process.cwd(), 'public', 'docs.md');
    const content = fs.readFileSync(docsPath, 'utf-8');
    return new NextResponse(content, {
      headers: {
        'Content-Type': 'text/plain',
      },
    });
  } catch (error) {
    console.error('Failed to read docs.md:', error);
    return new NextResponse('# Documentation Not Found\n\nThe docs.md file could not be loaded.', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain',
      },
    });
  }
}
