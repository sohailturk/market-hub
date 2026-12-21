import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

/**
 * Argon2id password hashing only (US-01, ADR-0004 Decision 8).
 * Parameters: m=65536 KiB, t=3, p=4 (the installed argon2 defaults).
 */
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
} as const;

/**
 * A fixed Argon2id digest of a throwaway string, used only to equalize work
 * when an unknown email is submitted to login. It is not a credential.
 */
const DUMMY_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$MscVDXbiarpwWNb5INFDcg$2gdvvyG80jkEYDq8fk1/bmEepr13tdBGXicKq1xbv0g';

@Injectable()
export class PasswordService {
  hash(password: string): Promise<string> {
    return argon2.hash(password, ARGON2_OPTIONS);
  }

  async verify(digest: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(digest, password);
    } catch {
      return false;
    }
  }

  async verifyDummy(password: string): Promise<void> {
    await this.verify(DUMMY_HASH, password);
  }
}
