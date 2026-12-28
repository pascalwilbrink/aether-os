/**
 * Second factors in a browser (`../docs/mfa.md`), against a running
 * Aether-os: a person adds an authenticator app and a passkey on Pistis's
 * Security page, signs in to Atlas with their password and the app's code
 * (a TOTP computed here), then with the passkey alone. The passkey lives in
 * Chromium's virtual authenticator (WebAuthn over the DevTools protocol),
 * which keeps discoverable credentials and verifies the person.
 *
 * Its own person, its own page; the tests run in order.
 */
import { createHmac, randomUUID } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';

import { call } from '../src/http.ts';
import { clientToken } from '../src/sign-in.ts';
import { browserConfig as config } from './config.ts';

test.describe.configure({ mode: 'serial' });

const run = randomUUID().slice(0, 8);
const person = {
  name: `Second factor ${run}`,
  login: `factors-${run}@example.com`,
  password: `factors-password-${randomUUID()}`,
};

let page: Page;
/** The authenticator app's secret, from the Security page. */
let secret: Buffer;

/** Base32 (RFC 4648) without padding, as the Security page shows a key. */
function base32(text: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of text.replace(/[\s=]/g, '').toUpperCase()) {
    const value = alphabet.indexOf(char);
    if (value < 0) throw new Error(`Not base32: ${char}`);
    bits += value.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

/**
 * The app's code (RFC 6238: SHA-1, 6 digits, 30 seconds), `stepsAhead`
 * steps on: Pistis never takes a step twice, and allows one ahead.
 */
function totp(key: Buffer, stepsAhead = 0): string {
  const step = Math.floor(Date.now() / 30_000) + stepsAhead;
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const value = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(value).padStart(6, '0');
}

test.beforeAll(async ({ browser }) => {
  const operator = await clientToken(
    config.pistis,
    config.operatorClientId,
    config.operatorClientSecret,
    'platform:read platform:manage',
  );
  await call('POST', `${config.pistis}/v1/users`, {
    token: operator,
    body: {
      displayName: person.name,
      email: person.login,
      password: { login: person.login, password: person.password },
    },
  });
  page = await browser.newPage();
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('WebAuthn.enable');
  await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
});

test.afterAll(async () => {
  await page?.close();
});

/** Pistis's sign-in form, as the person fills it in. */
async function password() {
  await page.getByLabel('Email or login').fill(person.login);
  await page.getByLabel('Password').fill(person.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('adds an authenticator app and a passkey on the Security page', async () => {
  await page.goto(`${config.pistis}/account/security`);
  await password();
  await expect(
    page.getByRole('heading', { name: "Your sign-in's security" }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Add an authenticator app' }).click();
  secret = base32(await page.locator('p.secret code').innerText());
  await page.getByLabel('The 6-digit code it shows').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(
    page.getByRole('heading', { name: 'Your recovery codes' }),
  ).toBeVisible();
  await page.getByRole('link', { name: "I've saved them" }).click();

  await page.getByPlaceholder('Laptop, or YubiKey').fill('Laptop');
  await page
    .getByRole('button', { name: 'Add a passkey or security key' })
    .click();
  await page.getByRole('button', { name: 'Create the passkey' }).click();
  await expect(page.getByText('The passkey is added.')).toBeVisible();
});

test("signs in to Atlas with the password and the app's code", async () => {
  await page.context().clearCookies();
  await page.goto(config.atlas);
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await password();
  await expect(
    page.getByRole('heading', { name: "Confirm it's you" }),
  ).toBeVisible();
  // The step after the one the app was confirmed with.
  await page.getByLabel('Code').fill(totp(secret, 1));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(`${config.atlas}/orgs`);
  await expect(page.getByText(`Signed in as ${person.name}`)).toBeVisible();
});

test('signs in to Atlas with the passkey alone', async () => {
  await page.context().clearCookies();
  await page.goto(config.atlas);
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await page.getByRole('link', { name: 'Sign in with a passkey' }).click();
  await page.getByRole('button', { name: 'Use a passkey' }).click();
  await expect(page).toHaveURL(`${config.atlas}/orgs`);
  await expect(page.getByText(`Signed in as ${person.name}`)).toBeVisible();
});
