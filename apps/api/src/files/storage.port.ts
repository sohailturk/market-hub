/**
 * Injection token for the storage provider. Kept behind a port so the
 * cloud swap (SeaweedFS <-> S3) is configuration only (AGENTS.md §6).
 */
export const STORAGE_PORT = Symbol('STORAGE_PORT');

export interface PresignPostResult {
  /** URL the browser POSTs the object to directly. */
  uploadUrl: string;
  /** Form fields the browser must include with the file (policy, signature, ...). */
  fields: Record<string, string>;
}

/**
 * Provider-neutral object storage boundary.
 */
export interface StoragePort {
  presignPost(input: {
    objectKey: string;
    contentType: string;
    sizeBytes: number;
  }): Promise<PresignPostResult>;

  uploadObject(input: {
    objectKey: string;
    body: Buffer;
    contentType: string;
  }): Promise<void>;

  getObject(objectKey: string): Promise<Buffer>;

  getObjectUrl(objectKey: string): Promise<string>;

  deleteObject(objectKey: string): Promise<void>;
}

export abstract class StoragePortToken {
  static readonly token = STORAGE_PORT;
}
