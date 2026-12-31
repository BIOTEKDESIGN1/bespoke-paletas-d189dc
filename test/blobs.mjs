// Local stand-in for Netlify's file storage, used only by the tests.
import { BlobsServer } from '@netlify/blobs/server'; import { mkdtemp } from 'node:fs/promises';
const s = new BlobsServer({ directory: await mkdtemp('/tmp/blobs-'), token: 'test' }), { port } = await s.start();
const u = `http://localhost:${port}`;
process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ edgeURL: u, uncachedEdgeURL: u, apiURL: u, token: 'test', siteID: 'site', primaryRegion: 'us-east-2' })).toString('base64');
