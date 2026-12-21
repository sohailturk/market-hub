import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { Inject } from "@nestjs/common";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHmac } from 'node:crypto';
import type { AppConfig } from '@markethub/config';
import { APP_CONFIG } from '../config.module';
import type {
  StoragePort,
  PresignPostResult,
} from './storage.port';

/**
 * SeaweedFS (S3-compatible) implementation of StoragePort.
 *
 * Presigned POST fields are produced client-side (the AWS SDK v3 package
 * installed here no longer exports `createPresignedPost`), so the policy
 * is base64-encoded and signed with the Signature V4 derived key. The
 * resulting `policy` + `X-Amz-Signature` fields are what S3/SeaweedFS
 * verify on the direct browser POST.
 */
@Injectable()
export class S3StorageAdapter implements StoragePort, OnModuleDestroy {
  private readonly client: S3Client;
  private readonly endpoint: string;
  private readonly bucket: string;
  private readonly region: string;
  private readonly accessKey: string;
  private readonly secretKey: string;
  private readonly forcePathStyle: boolean;
  private readonly publicUrl?: string;

  // PinoLogger (not @nestjs/common Logger): nestjs-pino's LoggerModule is
  // what registers an injectable logger app-wide; the common Logger token
  // is unresolvable and prevented the compiled API from booting at all.
  constructor(@Inject(APP_CONFIG) config: AppConfig, private readonly logger: PinoLogger) {
    const endpoint = config.S3_ENDPOINT;
    this.endpoint = endpoint;
    this.bucket = config.S3_BUCKET;
    this.region = config.S3_REGION;
    this.accessKey = config.S3_ACCESS_KEY;
    this.secretKey = config.S3_SECRET_KEY;
    this.forcePathStyle = config.S3_FORCE_PATH_STYLE;
    this.publicUrl = config.S3_PUBLIC_URL;

    this.client = new S3Client({
      endpoint,
      region: this.region,
      credentials: {
        accessKeyId: this.accessKey,
        secretAccessKey: this.secretKey,
      },
      forcePathStyle: this.forcePathStyle,
      // AWS SDK v3 adds x-amz-checksum-mode to presigned GETs by default;
      // SeaweedFS rejects those signatures. Only send checksums when required.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      logger: undefined,
    });
  }

  async presignPost(input: {
    objectKey: string;
    contentType: string;
    sizeBytes: number;
  }): Promise<PresignPostResult> {
    const now = new Date();
    const amzDate = toAmzDate(now);
    const dateStamp = amzDate.slice(0, 8);
    const expiration = new Date(now.getTime() + 15 * 60 * 1000).toISOString();

    const conditions: unknown[] = [
      { bucket: this.bucket },
      { key: input.objectKey },
      { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256' },
      {
        'X-Amz-Credential': `${this.accessKey}/${dateStamp}/${this.region}/s3/aws4_request`,
      },
      { 'X-Amz-Date': amzDate },
      { 'Content-Type': input.contentType },
      { 'success_action_status': '201' },
      ['content-length-range', input.sizeBytes, input.sizeBytes],
    ];

    const policy = { expiration, conditions };
    const policyBase64 = Buffer.from(JSON.stringify(policy), 'utf8').toString('base64');
    const signature = signPolicy(policyBase64, this.secretKey, dateStamp, this.region);

    const uploadUrl = this.uploadUrl();

    return {
      uploadUrl,
      fields: {
        key: input.objectKey,
        bucket: this.bucket,
        'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
        'X-Amz-Credential': `${this.accessKey}/${dateStamp}/${this.region}/s3/aws4_request`,
        'X-Amz-Date': amzDate,
        'Content-Type': input.contentType,
        'success_action_status': '201',
        policy: policyBase64,
        'X-Amz-Signature': signature,
      },
    };
  }

  async uploadObject(input: {
    objectKey: string;
    body: Buffer;
    contentType: string;
  }): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: input.objectKey,
        Body: input.body,
        ContentType: input.contentType,
      }),
    );
  }

  async getObject(objectKey: string): Promise<Buffer> {
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: objectKey }),
    );
    const chunks: Buffer[] = [];
    for await (const chunk of response.Body as AsyncIterable<Buffer>) {
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async getObjectUrl(objectKey: string): Promise<string> {
    if (this.publicUrl) {
      const encoded = objectKey.split('/').map(encodeURIComponent).join('/');
      return `${this.publicUrl.replace(/\/$/, '')}/${encoded}`;
    }
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: objectKey }),
      { expiresIn: 900 },
    );
  }

  async deleteObject(objectKey: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: objectKey }),
    );
  }

  onModuleDestroy(): void {
    this.client.destroy();
  }

  private uploadUrl(): string {
    return this.forcePathStyle
      ? `${this.endpoint.replace(/\/$/, '')}/${this.bucket}`
      : this.endpoint;
  }
}

function toAmzDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function signPolicy(
  policyBase64: string,
  secretAccessKey: string,
  dateStamp: string,
  region: string,
): string {
  const kDate = createHmac('sha256', 'AWS4' + secretAccessKey)
    .update(dateStamp, 'utf8')
    .digest();
  const kRegion = createHmac('sha256', kDate).update(region, 'utf8').digest();
  const kService = createHmac('sha256', kRegion).update('s3', 'utf8').digest();
  const signingKey = createHmac('sha256', kService)
    .update('aws4_request', 'utf8')
    .digest();
  return createHmac('sha256', signingKey)
    .update(policyBase64, 'utf8')
    .digest('hex');
}
