import { createHash, createHmac } from 'node:crypto';

/** Where and as whom to write objects: an S3-compatible bucket. */
export interface S3BucketOptions {
  /** The storage's address, e.g. `https://s3.eu-west-1.amazonaws.com`. */
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  timeoutMs?: number;
}

const sha256 = (data: string | Buffer) =>
  createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string) =>
  createHmac('sha256', key).update(data).digest();

/** RFC 3986: what S3's canonical path leaves unescaped. */
const encodeSegment = (segment: string) =>
  encodeURIComponent(segment).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/**
 * The headers of a signed `PUT` of one object, addressed by path
 * (`<endpoint>/<bucket>/<key>`, which every S3-compatible store takes):
 * AWS Signature Version 4, the body's SHA-256 signed with it. Pure, so it
 * can be checked against AWS's own signer (`s3-put.spec.ts`).
 */
export function signPut(
  options: S3BucketOptions,
  key: string,
  body: string,
  contentType: string,
  now: Date,
): { url: string; headers: Record<string, string> } {
  const endpoint = new URL(options.endpoint);
  const path = `${endpoint.pathname.replace(/\/$/, '')}/${[options.bucket, ...key.split('/')].map(encodeSegment).join('/')}`;
  const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const day = amzDate.slice(0, 8);
  const payloadHash = sha256(body);
  const headers: Record<string, string> = {
    'content-type': contentType,
    host: endpoint.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  const signed = Object.keys(headers).sort();
  const canonical = [
    'PUT',
    path,
    '',
    ...signed.map((name) => `${name}:${headers[name].trim()}`),
    '',
    signed.join(';'),
    payloadHash,
  ].join('\n');
  const scope = `${day}/${options.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join(
    '\n',
  );
  let signingKey = hmac(`AWS4${options.secretAccessKey}`, day);
  for (const part of [options.region, 's3', 'aws4_request']) {
    signingKey = hmac(signingKey, part);
  }
  const signature = createHmac('sha256', signingKey)
    .update(toSign)
    .digest('hex');
  return {
    url: `${endpoint.protocol}//${endpoint.host}${path}`,
    headers: {
      ...headers,
      authorization: `AWS4-HMAC-SHA256 Credential=${options.accessKeyId}/${scope}, SignedHeaders=${signed.join(';')}, Signature=${signature}`,
    },
  };
}

/** Writes one object; throws with the storage's status when it's refused. */
export async function putObject(
  options: S3BucketOptions,
  key: string,
  body: string,
  contentType = 'application/json',
): Promise<void> {
  const { url, headers } = signPut(options, key, body, contentType, new Date());
  // `host` is the connection's own; fetch refuses to set it.
  const { host: _host, ...sent } = headers;
  const response = await fetch(url, {
    method: 'PUT',
    headers: sent,
    body,
    signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
  });
  if (!response.ok) {
    throw new Error(
      `the storage answered ${response.status} writing ${options.bucket}/${key}`,
    );
  }
}
