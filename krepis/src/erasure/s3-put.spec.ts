import { describe, expect, it } from 'vitest';

import { signPut } from './s3-put.js';

describe('signPut', () => {
  it('signs as AWS’s own signer does', () => {
    // The expected signature is what @smithy/signature-v4 (the AWS SDK's
    // signer) gives for the same request.
    const { url, headers } = signPut(
      {
        endpoint: 'https://backups.example.com',
        bucket: 'aether-backups',
        region: 'eu-west-1',
        accessKeyId: 'AKIDEXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
      },
      'prod/erasures/20261229T101500.123Z-pistis-user.deleted-e1.json',
      '{"eventId":"e1"}',
      'application/json',
      new Date('2026-12-29T10:15:00Z'),
    );
    expect(url).toBe(
      'https://backups.example.com/aether-backups/prod/erasures/20261229T101500.123Z-pistis-user.deleted-e1.json',
    );
    expect(headers['x-amz-date']).toBe('20261229T101500Z');
    expect(headers['x-amz-content-sha256']).toBe(
      'e88b9f819e77d99a9d9244df066be599376c003ac0e34b05c5e87e0bfacc3cdc',
    );
    expect(headers.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261229/eu-west-1/s3/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=e1b6d6187f6d130c18d6584d033ff0f5f085d14b61d5cae6719c23cf84dafadc',
    );
  });

  it('keeps an endpoint’s port and path', () => {
    const { url, headers } = signPut(
      {
        endpoint: 'http://rustfs:9000/s3/',
        bucket: 'b',
        region: 'us-east-1',
        accessKeyId: 'k',
        secretAccessKey: 's',
      },
      'a b/c',
      '',
      'application/json',
      new Date('2026-12-29T00:00:00Z'),
    );
    expect(url).toBe('http://rustfs:9000/s3/b/a%20b/c');
    expect(headers.host).toBe('rustfs:9000');
  });
});
