import {
  createHash,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  sign,
} from 'node:crypto';

/**
 * A WebAuthn authenticator in the test process (`docs/mfa.md`, Passkeys and
 * security keys): an ES256 key per credential, `none` attestation, a
 * signature counter (none for a synced passkey, as they keep none), and the
 * JSON a browser's page posts (`credential`). Enough for Pistis's checks,
 * nothing more.
 */
export class SoftAuthenticator {
  readonly credentialId = randomBytes(16);
  private readonly key: KeyObject;
  private readonly publicJwk: { x: string; y: string };
  /** The signature counter; a synced passkey keeps none (always 0). */
  counter = 0;
  /** Whether it checks it's the person (a PIN, biometrics): the UV flag. */
  verifiesUser = true;
  /** The account's user handle it keeps from `create` (base64url), returned by `get`. */
  userHandle: string | null = null;

  constructor(
    private readonly origin: string,
    /** A synced passkey (backed up) rather than a key bound to one device. */
    readonly synced = false,
  ) {
    const { privateKey, publicKey } = generateKeyPairSync('ec', {
      namedCurve: 'P-256',
    });
    this.key = privateKey;
    const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
    this.publicJwk = { x: jwk.x, y: jwk.y };
  }

  get id(): string {
    return this.credentialId.toString('base64url');
  }

  /** `navigator.credentials.create`'s answer to `options` (as a page gets them). */
  create(options: {
    challenge: string;
    rp: { id: string };
    user?: { id: string };
  }): unknown {
    this.userHandle = options.user?.id ?? null;
    const clientData = this.clientData('webauthn.create', options.challenge);
    const coseKey = new Map<number, unknown>([
      [1, 2], // kty: EC2
      [3, -7], // alg: ES256
      [-1, 1], // crv: P-256
      [-2, Buffer.from(this.publicJwk.x, 'base64url')],
      [-3, Buffer.from(this.publicJwk.y, 'base64url')],
    ]);
    const idLength = Buffer.alloc(2);
    idLength.writeUInt16BE(this.credentialId.length);
    const authData = Buffer.concat([
      this.authDataHead(options.rp.id, 0x40), // AT: attested credential data
      Buffer.alloc(16), // AAGUID: none given
      idLength,
      this.credentialId,
      cbor(coseKey),
    ]);
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      response: {
        clientDataJSON: clientData.toString('base64url'),
        attestationObject: cbor(
          new Map<string, unknown>([
            ['fmt', 'none'],
            ['attStmt', new Map()],
            ['authData', authData],
          ]),
        ).toString('base64url'),
        transports: this.synced ? ['internal', 'hybrid'] : ['usb'],
      },
      clientExtensionResults: {},
    };
  }

  /** `navigator.credentials.get`'s answer to `options`. */
  get(
    options: { challenge: string; rpId: string },
    origin = this.origin,
  ): unknown {
    if (!this.synced) this.counter += 1;
    const clientData = this.clientData(
      'webauthn.get',
      options.challenge,
      origin,
    );
    const authData = this.authDataHead(options.rpId, 0);
    const signature = sign(
      'sha256',
      Buffer.concat([
        authData,
        createHash('sha256').update(clientData).digest(),
      ]),
      this.key,
    );
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      response: {
        clientDataJSON: clientData.toString('base64url'),
        authenticatorData: authData.toString('base64url'),
        signature: signature.toString('base64url'),
        ...(this.userHandle ? { userHandle: this.userHandle } : {}),
      },
      clientExtensionResults: {},
    };
  }

  private clientData(
    type: string,
    challenge: string,
    origin = this.origin,
  ): Buffer {
    return Buffer.from(
      JSON.stringify({ type, challenge, origin, crossOrigin: false }),
    );
  }

  /** rpIdHash, flags (user present and verified, backed up when synced, `extra`), counter. */
  private authDataHead(rpId: string, extra: number): Buffer {
    const flags =
      0x01 |
      (this.verifiesUser ? 0x04 : 0) |
      (this.synced ? 0x08 | 0x10 : 0) |
      extra;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    return Buffer.concat([
      createHash('sha256').update(rpId).digest(),
      Buffer.from([flags]),
      counter,
    ]);
  }
}

/** Just enough CBOR (RFC 8949) for attestation objects and COSE keys. */
export function cbor(value: unknown): Buffer {
  const head = (major: number, length: number): Buffer => {
    if (length < 24) return Buffer.from([(major << 5) | length]);
    if (length < 0x100) return Buffer.from([(major << 5) | 24, length]);
    const b = Buffer.alloc(3);
    b[0] = (major << 5) | 25;
    b.writeUInt16BE(length, 1);
    return b;
  };
  if (typeof value === 'number') {
    return value >= 0 ? head(0, value) : head(1, -1 - value);
  }
  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8');
    return Buffer.concat([head(3, bytes.length), bytes]);
  }
  if (Buffer.isBuffer(value)) {
    return Buffer.concat([head(2, value.length), value]);
  }
  if (value instanceof Map) {
    return Buffer.concat([
      head(5, value.size),
      ...[...value].flatMap(([k, v]) => [cbor(k), cbor(v)]),
    ]);
  }
  throw new Error(`cbor: can't encode ${typeof value}`);
}

/** The passkey offer in a page: its WebAuthn options, challenge ID and form action. */
export function passkeyOfferIn(html: string): {
  // Creation options (`rp`) or request options (`rpId`), as the page sent them.
  options: { challenge: string; rpId: string; rp: { id: string } };
  challengeId: string;
  action: string;
} {
  const json =
    /<script type="application\/json" id="passkey-options">([^<]*)<\/script>/.exec(
      html,
    );
  const form =
    /<form method="post" action="([^"]+)" id="passkey-form">[\s\S]*?name="challengeId" value="([^"]+)"/.exec(
      html,
    );
  if (!json || !form) throw new Error('No passkey offer in the page');
  return {
    options: JSON.parse(json[1]) as never,
    action: form[1].replace(/&amp;/g, '&'),
    challengeId: form[2],
  };
}
