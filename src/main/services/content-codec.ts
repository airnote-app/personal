export interface EncodedPageContent {
  contentJson: string;
  contentText: string;
  encryptionVer: number;
}

export interface ContentCodec {
  readonly version: number;
  encode(contentJson: string, contentText: string): EncodedPageContent;
  decode(stored: EncodedPageContent): { contentJson: string; contentText: string };
}

export class PlaintextContentCodec implements ContentCodec {
  public readonly version = 0;

  encode(contentJson: string, contentText: string): EncodedPageContent {
    return {
      contentJson,
      contentText,
      encryptionVer: this.version,
    };
  }

  decode(stored: EncodedPageContent): { contentJson: string; contentText: string } {
    if (stored.encryptionVer !== 0) {
      throw new Error(`Unsupported page encryption_ver: ${stored.encryptionVer}`);
    }
    return {
      contentJson: stored.contentJson,
      contentText: stored.contentText,
    };
  }
}

export const defaultContentCodec: ContentCodec = new PlaintextContentCodec();
