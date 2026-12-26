import type { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type _Object,
} from '@aws-sdk/client-s3';
import type { FileLinkSigner } from './file-links';
import { assertValidOrgPrefix, assertValidStorageKey, type FileStorage } from './storage';

/** The most keys one DeleteObjects call may name. */
const DELETE_BATCH = 1000;

/** A client for any S3-compatible store. */
export function createS3Client(opts: {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}): S3Client {
  return new S3Client({
    endpoint: opts.endpoint,
    region: opts.region,
    credentials: { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey },
    forcePathStyle: true,
    // The SDK's newer default checksums are not accepted by every S3-compatible store.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

function isMissing(err: unknown): boolean {
  return err instanceof Error && (err.name === 'NoSuchKey' || err.name === 'NotFound');
}

/**
 * Stores files in a private S3-compatible bucket. Nothing in it is ever public: files are read
 * through the API's signed `/files/...` links, like locally stored ones.
 */
export function createS3Storage(opts: {
  client: S3Client;
  bucket: string;
  signedUrl: FileLinkSigner;
}): FileStorage {
  const { client, bucket, signedUrl } = opts;

  /** Every object under a workspace's prefix, one listing page at a time. */
  async function* pages(prefix: string): AsyncGenerator<_Object[]> {
    let token: string | undefined;
    do {
      const page = await client.send(
        new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
      );
      yield page.Contents ?? [];
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }

  return {
    async put(key, body, contentType) {
      assertValidStorageKey(key);
      await client.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },

    async open(key) {
      assertValidStorageKey(key);
      try {
        const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        // In Node the SDK always answers with a Readable.
        return { body: object.Body as Readable, size: object.ContentLength ?? 0 };
      } catch (err) {
        if (isMissing(err)) return null;
        throw err;
      }
    },

    async delete(key) {
      assertValidStorageKey(key);
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },

    async deletePrefix(prefix) {
      assertValidOrgPrefix(prefix);
      // Listed in full first: deleting while paging can make a store skip keys.
      const keys: string[] = [];
      for await (const page of pages(prefix)) {
        for (const { Key } of page) if (Key !== undefined) keys.push(Key);
      }
      let failed = 0;
      for (let i = 0; i < keys.length; i += DELETE_BATCH) {
        const result = await client.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: {
              Objects: keys.slice(i, i + DELETE_BATCH).map((Key) => ({ Key })),
              Quiet: true,
            },
          }),
        );
        failed += result.Errors?.length ?? 0;
      }
      if (failed > 0) {
        throw new Error(`The file store could not delete ${String(failed)} file(s)`);
      }
    },

    async usage(prefix) {
      assertValidOrgPrefix(prefix);
      let total = 0;
      for await (const page of pages(prefix)) {
        for (const { Size } of page) total += Size ?? 0;
      }
      return total;
    },

    signedUrl,
  };
}
