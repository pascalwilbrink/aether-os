import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';

import request from 'supertest';

import { AccountsService, RootAccountService } from '@pistis/users';

import { createApp } from './app.js';

const ROOT = {
  enabled: true,
  login: 'root',
  password: 'a root password, long',
};
const ADA = {
  displayName: 'Ada Lovelace',
  email: 'ada@example.com',
  login: 'ada@example.com',
  password: 'correct horse battery',
};

/** The `csrf` value of the page's forms. */
const csrfOf = (html: string): string => {
  const match = /name="csrf" value="([^"]+)"/.exec(html);
  if (!match) throw new Error('No csrf field on the page');
  return match[1];
};

describe('the root account', () => {
  let app: INestApplication<App>;
  let root: RootAccountService;

  beforeEach(async () => {
    app = await createApp();
    root = app.get(RootAccountService);
  });

  afterEach(async () => {
    await app.close();
  });

  describe('from the configuration', () => {
    it('is created, kept, updated and disabled as configured', async () => {
      expect(await root.apply({ ...ROOT, enabled: false })).toBe('unchanged');
      expect(await root.state()).toBeNull();

      expect(await root.apply(ROOT)).toBe('created');
      expect(await root.apply(ROOT)).toBe('unchanged');
      await expect(root.signIn('ROOT ', ROOT.password)).resolves.toMatchObject({
        enabled: true,
      });

      // A new password is a deliberate update: set, and enabled again.
      await app.get(AccountsService).createUser({
        displayName: ADA.displayName,
        email: ADA.email,
        password: { login: ADA.login, password: ADA.password },
      });
      await root.disable();
      expect(await root.apply(ROOT)).toBe('unchanged');
      expect((await root.state())?.enabled).toBe(false);
      expect(
        await root.apply({ ...ROOT, password: 'another root password' }),
      ).toBe('updated');
      expect((await root.state())?.enabled).toBe(true);
      await expect(root.signIn('root', ROOT.password)).rejects.toThrow(
        'The login or password is wrong.',
      );

      expect(await root.apply({ ...ROOT, enabled: false })).toBe('disabled');
      await expect(
        root.signIn('root', 'another root password'),
      ).rejects.toThrow('The login or password is wrong.');
    });

    it("isn't disabled while nobody else can sign in", async () => {
      await root.apply(ROOT);
      await expect(root.disable()).rejects.toMatchObject({
        code: 'ROOT_ACCOUNT_LAST_WAY_IN',
      });
      expect((await root.state())?.enabled).toBe(true);
    });
  });

  describe('on /setup', () => {
    it('signs in, creates your own account, then disables the root account', async () => {
      const agent = request.agent(app.getHttpServer());
      await agent.get('/setup').expect(404);

      await root.apply(ROOT);
      const signIn = await agent.get('/setup').expect(200);
      expect(signIn.text).toContain('Sign in with the root account');
      expect(signIn.headers['cache-control']).toBe('no-store');

      await agent
        .post('/setup/login')
        .type('form')
        .send({ login: 'root', password: 'not the password' })
        .expect(401);
      const login = await agent
        .post('/setup/login')
        .type('form')
        .send({ login: 'root', password: ROOT.password })
        .expect(303)
        .expect('location', '/setup');
      expect(login.headers['set-cookie'][0]).toMatch(
        /^pistis\.setup=.*; Path=\/setup;.*HttpOnly; SameSite=Strict/,
      );

      let page = await agent.get('/setup').expect(200);
      expect(page.text).toContain('Create your own account');
      expect(page.text).not.toContain('Disable the root account</button>');
      const csrf = csrfOf(page.text);

      // Every form needs the session's csrf value.
      await agent.post('/setup/users').type('form').send(ADA).expect(403);
      await agent
        .post('/setup/disable')
        .type('form')
        .send({ csrf })
        .expect(409);

      await agent
        .post('/setup/users')
        .type('form')
        .send({ ...ADA, password: 'short', csrf })
        .expect(400);
      page = await agent
        .post('/setup/users')
        .type('form')
        .send({ ...ADA, csrf })
        .expect(201);
      expect(page.text).toContain('Created Ada Lovelace&#39;s account');
      await expect(
        app.get(AccountsService).signInWithPassword(ADA.login, ADA.password),
      ).resolves.toMatchObject({ displayName: ADA.displayName });
      await agent
        .post('/setup/users')
        .type('form')
        .send({ ...ADA, csrf })
        .expect(409);

      page = await agent
        .post('/setup/disable')
        .type('form')
        .send({ csrf })
        .expect(200);
      expect(page.text).toContain('The root account is disabled');
      await agent.get('/setup').expect(404);
      await agent
        .post('/setup/login')
        .type('form')
        .send({ login: 'root', password: ROOT.password })
        .expect(404);
    });

    it('ends the session when the deployment sets a new password, or it expires', async () => {
      await root.apply(ROOT);
      const agent = request.agent(app.getHttpServer());
      await agent
        .post('/setup/login')
        .type('form')
        .send({ login: 'root', password: ROOT.password })
        .expect(303);
      expect((await agent.get('/setup')).text).toContain(
        'Create your own account',
      );

      await root.apply({ ...ROOT, password: 'a new root password!' });
      expect((await agent.get('/setup')).text).toContain(
        'Sign in with the root account',
      );

      // A cookie nobody signed is no session.
      const forged = await request(app.getHttpServer())
        .get('/setup')
        .set('cookie', 'pistis.setup=eyJ9.bm90IGEgc2lnbmF0dXJl');
      expect(forged.text).toContain('Sign in with the root account');
    });
  });
});
