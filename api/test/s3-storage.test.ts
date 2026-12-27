import { randomUUID } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import { Readable } from 'node:stream';
import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { createStorage } from '../src/lib/create-storage';
import { createFileLinkSigner } from '../src/lib/file-links';
import { createS3Client, createS3Storage } from '../src/lib/s3-storage';
import { testEnv } from './helpers/env';
import { describeFileStorage } from './helpers/storage-contract';

const prefix = 'orgs/11111111-1111-4111-8111-111111111111/';
const signedUrl = createFileLinkSigner({ secret: 'z'.repeat(40), publicBaseUrl: 'http://x' });

type Answer = (command: { input: Record<string, unknown> }) => unknown;

/** Storage over a client that records its commands and answers from answers, by command class. */
function stubbed(answers: Map<unknown, Answer>) {
  const calls: { type: unknown; input: Record<string, unknown> }[] = [];
  const client = {
    send(command: { input: Record<string, unknown> }) {
      const type = command.constructor;
      calls.push({ type, input: command.input });
      return Promise.resolve().then(() => answers.get(type)?.(command) ?? {});
    },
  } as unknown as S3Client;
  return { storage: createS3Storage({ client, bucket: 'files', signedUrl }), calls };
}

const objects = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ Key: `${prefix}f${String(from + i)}`, Size: 2 }));

/** 2,500 keys in 3 pages, the last one short. */
const listing: Answer = ({ input }) => {
  const page = Number(input.ContinuationToken ?? 0);
  return {
    Contents: objects(page * 1000, page === 2 ? 500 : 1000),
    IsTruncated: page < 2,
    NextContinuationToken: page < 2 ? String(page + 1) : undefined,
  };
};

describe('S3 storage', () => {
  it('deletePrefix pages through the listing and deletes at most 1000 keys per call', async () => {
    const { storage, calls } = stubbed(new Map([[ListObjectsV2Command, listing]]));
    await storage.deletePrefix(prefix);
    const deletes = calls
      .filter((call) => call.type === DeleteObjectsCommand)
      .map((call) => (call.input.Delete as { Objects: { Key: string }[] }).Objects);
    expect(deletes.map((keys) => keys.length)).toEqual([1000, 1000, 500]);
    expect(new Set(deletes.flat().map(({ Key }) => Key)).size).toBe(2500);
  });

  it('usage adds up every page', async () => {
    const { storage } = stubbed(new Map([[ListObjectsV2Command, listing]]));
    expect(await storage.usage(prefix)).toBe(5000);
  });

  it('deletePrefix deletes nothing when the workspace has no files', async () => {
    const { storage, calls } = stubbed(new Map([[ListObjectsV2Command, () => ({})]]));
    await storage.deletePrefix(prefix);
    expect(calls.map((call) => call.type)).toEqual([ListObjectsV2Command]);
  });

  it('deletePrefix rejects when the store reports a key it could not delete', async () => {
    const { storage } = stubbed(
      new Map<unknown, Answer>([
        [ListObjectsV2Command, () => ({ Contents: objects(0, 2) })],
        [DeleteObjectsCommand, () => ({ Errors: [{ Key: `${prefix}f0`, Code: 'InternalError' }] })],
      ]),
    );
    await expect(storage.deletePrefix(prefix)).rejects.toThrow('could not delete 1 file');
  });

  it('open maps NoSuchKey to null and rethrows any other error', async () => {
    const missing = stubbed(
      new Map([
        [
          GetObjectCommand,
          () => {
            throw new NoSuchKey({ message: 'gone', $metadata: {} });
          },
        ],
      ]),
    );
    expect(await missing.storage.open('a/b.png')).toBeNull();
    const down = stubbed(
      new Map([
        [
          GetObjectCommand,
          () => {
            throw new Error('connect ECONNREFUSED');
          },
        ],
      ]),
    );
    await expect(down.storage.open('a/b.png')).rejects.toThrow('ECONNREFUSED');
  });

  it('open returns the body and its size', async () => {
    const { storage } = stubbed(
      new Map([[GetObjectCommand, () => ({ Body: Readable.from(['hello']), ContentLength: 5 })]]),
    );
    const file = await storage.open('a/b.png');
    expect(file?.size).toBe(5);
    expect((await buffer(file!.body)).toString()).toBe('hello');
  });

  it('put stores the content type, and never asks for public access', async () => {
    const { storage, calls } = stubbed(new Map());
    await storage.put('a/b.png', Buffer.from('x'), 'image/png');
    expect(calls).toEqual([
      {
        type: PutObjectCommand,
        input: {
          Bucket: 'files',
          Key: 'a/b.png',
          Body: Buffer.from('x'),
          ContentType: 'image/png',
        },
      },
    ]);
  });
});

describe('createStorage', () => {
  const at = { ttlSeconds: 60, now: new Date('2026-12-02T09:05:00Z') };

  it('both drivers give a file the same link', () => {
    const local = createStorage(testEnv);
    const s3 = createStorage({
      ...testEnv,
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: 'http://localhost:9',
      S3_BUCKET: 'files',
      S3_ACCESS_KEY_ID: 'id',
      S3_SECRET_ACCESS_KEY: 'key',
    });
    expect(s3.signedUrl('a/b.png', at)).toBe(local.signedUrl('a/b.png', at));
  });
});

const endpoint = process.env.TEST_S3_ENDPOINT;
if (endpoint) {
  describeFileStorage('S3 storage over the network', async () => {
    const client = createS3Client({
      endpoint,
      region: 'us-east-1',
      accessKeyId: 'test',
      secretAccessKey: 'test-secret',
    });
    const bucket = `staffhub-${randomUUID()}`;
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    return createS3Storage({ client, bucket, signedUrl });
  });
} else {
  // CI sets TEST_S3_REQUIRED, so a missing service there fails instead of skipping in silence.
  (process.env.TEST_S3_REQUIRED === 'true' ? it : it.skip)(
    'the storage contract against a real S3 server (needs TEST_S3_ENDPOINT)',
    () => {
      throw new Error('TEST_S3_REQUIRED is set, but TEST_S3_ENDPOINT is not');
    },
  );
}
