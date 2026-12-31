/**
 * Atlas and Iris in a browser, against a running Aether-os (`../CLAUDE.md`,
 * Browser): a person signs in to Atlas through Pistis, sets up an
 * organization with a project, manages it in Atlas (a department, a project
 * created, moved and archived, members,
 * the budget, a tool server, a council of two agents, the settings, an
 * export of its data), then
 * works in Iris, whose
 * organization pages send them back to Atlas where Atlas owns them, and
 * writes a workflow there step by step.
 *
 * The tests run in order on one page, each going on from where the one
 * before left off. Each run makes its own person and organization.
 */
import { createHash, randomUUID } from 'node:crypto';

import { expect, test, type Page } from '@playwright/test';

import { call } from '../src/http.ts';
import { clientToken, signIn } from '../src/sign-in.ts';
import { browserConfig as config } from './config.ts';

test.describe.configure({ mode: 'serial' });

const run = randomUUID().slice(0, 8);
const person = {
  name: `Browser ${run}`,
  login: `browser-${run}@example.com`,
  password: `browser-password-${randomUUID()}`,
};
const organization = { name: `Browser org ${run}`, slug: `browser-${run}` };
const project = { name: `Portal ${run}`, slug: `portal-${run}` };

let page: Page;
/** The organization's ID, from Atlas's address once it's made. */
let organizationId = '';
/** The onboarding's project's ID, from Iris's address once it's opened. */
let projectId = '';
/** The council's chair, an agent made through Agora's API. */
let chairId = '';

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
});

test.afterAll(async () => {
  await page?.close();
});

/** Pistis's sign-in form, as the person fills it in. */
async function signInAtPistis() {
  await expect(
    page.getByRole('heading', { name: 'Sign in to Aether-os' }),
  ).toBeVisible();
  await page.getByLabel('Email or login').fill(person.login);
  await page.getByLabel('Password').fill(person.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const atlas = (path = '') => `${config.atlas}/orgs/${organizationId}${path}`;
const iris = (path = '') => `${config.iris}/orgs/${organizationId}${path}`;

test('signs in to Atlas through Pistis', async () => {
  await page.goto(config.atlas);
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await signInAtPistis();
  await expect(page).toHaveURL(`${config.atlas}/orgs`);
  await expect(page.getByText(`Signed in as ${person.name}`)).toBeVisible();
});

test('sets up an organization with a project (Atlas onboarding)', async () => {
  await page.getByRole('link', { name: 'Set up a new organization' }).click();
  await expect(
    page.getByRole('heading', { name: 'Create your organization' }),
  ).toBeVisible();
  await page.getByLabel('Organization name').fill(organization.name);
  await page.getByLabel('Slug').fill(organization.slug);
  await page.getByRole('button', { name: 'Create organization' }).click();

  // A token for the new organization, then the steps that follow.
  await page.getByRole('button', { name: 'Skip' }).click(); // structure
  await page.getByRole('button', { name: 'Skip' }).click(); // models
  // GitHub: without Proxenos (or a GitHub App) it says so; skipped either way.
  await expect(
    page.getByRole('heading', { name: 'Connect GitHub' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Skip' }).click(); // GitHub
  await page.getByLabel('Project name').fill(project.name);
  await page.getByLabel('Slug').fill(project.slug);
  // It may start from any kit: the shared agent kit, or one that writes
  // files (the presentation), which asks for its setup agent's model.
  const startFrom = page.getByLabel('Start from');
  await expect(
    startFrom.getByRole('option', { name: /An agent for the project's work/ }),
  ).toBeAttached();
  const presentation = startFrom.getByRole('option', {
    name: /presentation/i,
  });
  await expect(presentation).toBeAttached();
  await startFrom.selectOption({
    label: (await presentation.textContent())!.trim(),
  });
  await expect(page.getByLabel("The setup agent's model")).toBeVisible();
  // This one starts empty.
  await startFrom.selectOption({ label: 'An empty project' });
  await expect(page.getByLabel("The setup agent's model")).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Skip' }).click(); // people
  await page.getByRole('button', { name: 'Finish and open Atlas' }).click();

  // On to the catalog, its project's kits (the shared ones Archeion loads).
  await expect(page).toHaveURL(/\/orgs\/[0-9a-f-]{36}\/catalog\?welcome=1$/);
  await expect(page.getByText('Your organization is set up.')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: "The platform's starter kits" }),
  ).toBeVisible();
  organizationId = new URL(page.url()).pathname.split('/')[2];
});

test('adds a department', async () => {
  const name = `Engineering ${run}`;
  await page.goto(atlas('/departments'));
  await page.getByRole('button', { name: 'New department' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Slug').fill(`engineering-${run}`);
  await dialog.getByRole('button', { name: 'Create department' }).click();
  // Creating it opens its page: wait for that before going back to the list.
  await expect(page).toHaveURL(/\/departments\/[0-9a-f-]{36}$/);
  await page.goto(atlas('/departments'));
  await expect(page.getByRole('link', { name })).toBeVisible();
});

test('creates a project in the department, moves it out and archives it (Projects)', async () => {
  const department = `Engineering ${run}`;
  const name = `Billing ${run}`;
  await page.goto(atlas('/projects'));
  await page.getByRole('button', { name: 'New project' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(name);
  // The slug follows the name.
  await expect(dialog.getByLabel('Slug')).toHaveValue(`billing-${run}`);
  await dialog.getByLabel('Department').selectOption({ label: department });
  await dialog.getByRole('button', { name: 'Create project' }).click();

  // Its automation for assigned work made too: no `?automation=missing`.
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  // Next keeps the Projects page (its dialog and filter) in the page, hidden.
  const placement = page.getByLabel('Department').filter({ visible: true });
  await expect(placement).toHaveValue(/[0-9a-f-]{36}/);

  await placement.selectOption({ label: 'None' });
  await page.getByRole('button', { name: 'Move project' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();

  page.once('dialog', (confirm) => confirm.accept());
  await page.getByRole('button', { name: 'Archive project' }).click();
  await expect(
    page.getByText('Archived', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Archive project' }),
  ).toHaveCount(0);
});

test('lists them as the owner (Members)', async () => {
  await page.goto(atlas('/members'));
  const entry = page.getByRole('listitem').filter({ hasText: person.login });
  await expect(entry).toContainText('Owner (you)');
});

test('sets the monthly budget (Models & providers)', async () => {
  await page.goto(atlas('/models'));
  await page.getByLabel('Monthly limit (US dollars)').fill('250');
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(page.getByText('$250.00').first()).toBeVisible();
});

test('adds a tool server and removes it (Capabilities)', async () => {
  await page.goto(atlas('/capabilities'));
  await page.getByRole('button', { name: 'Add tool server' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Name/).fill('docs');
  await dialog.getByLabel('MCP endpoint').fill('http://127.0.0.1:9/mcp');
  await dialog.getByRole('button', { name: 'Add tool server' }).click();

  await expect(page).toHaveURL(/\/capabilities\/tool-servers\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'docs' })).toBeVisible();
  // Nothing answers there: the page says so instead of failing.
  await expect(page.getByText('Tools it offers')).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Remove tool server' }).click();
  await expect(page).toHaveURL(atlas('/capabilities'));
  await expect(page.getByRole('link', { name: 'docs' })).toHaveCount(0);
});

test('puts together a council of two agents and archives it (Councils)', async () => {
  // The agents come from Agora's API (Atlas's agent wizard is a page of its
  // own): published, as a council's agents have to be.
  const token = await signIn({
    pistis: config.pistis,
    clientId: 'iris',
    redirectUri: `${config.iris}/auth/callback`,
    login: person.login,
    password: person.password,
    organizationId,
  });
  const models = await call<{ items: { provider: string; model: string }[] }>(
    'GET',
    `${config.pylon}/v1/models?status=active&kind=chat&limit=1`,
    { token },
  );
  const model = models.items[0];
  if (!model) throw new Error("Pylon's catalogue has no active chat model");
  const agents = `${config.agora}/v1/organizations/${organizationId}/agents`;
  for (const name of [`Chair ${run}`, `Critic ${run}`]) {
    const agent = await call<{ id: string }>('POST', agents, {
      token,
      body: { name, description: 'Takes part in a council.' },
    });
    const version = await call<{ id: string }>(
      'POST',
      `${agents}/${agent.id}/versions`,
      {
        token,
        body: {
          instructions: 'You take part in a council.',
          model: {
            provider: model.provider,
            model: model.model,
            maxTokens: 512,
          },
          capabilities: [],
          tools: [],
          skills: [],
          runtime: {
            provider: 'mastra',
            executionMode: 'standard',
            sandboxRequired: false,
          },
        },
      },
    );
    await call('POST', `${agents}/${agent.id}/versions/${version.id}/publish`, {
      token,
    });
    if (name.startsWith('Chair')) chairId = agent.id;
  }

  await page.goto(atlas('/councils'));
  await page.getByRole('button', { name: 'New council' }).click();
  const dialog = page.getByRole('dialog', { name: 'New council' });
  await dialog.getByLabel('Name').fill(`Review board ${run}`);
  await expect(dialog.getByLabel('Key')).toHaveValue(`review-board-${run}`);
  await dialog.getByLabel("What it's for").fill('Reviews designs.');
  await dialog.getByRole('button', { name: 'Create council' }).click();
  await expect(page).toHaveURL(/\/councils\/[0-9a-f-]{36}\?tab=versions$/);

  await page.getByLabel(/^Facilitator/).selectOption({ label: `Chair ${run}` });
  await page
    .getByLabel('Member 1', { exact: true })
    .selectOption({ label: `Critic ${run}` });
  await page.getByLabel("Member 1's role here").fill('Challenges assumptions');
  await page.getByLabel('Publish it: new sessions use it').check();
  await page.getByRole('button', { name: 'Save version 1' }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Version 1 is published: new sessions use it.',
  );
  await expect(page.getByText('Live', { exact: true })).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Council sections' })
    .getByRole('link', { name: 'Members' })
    .click();
  const members = page.getByRole('main');
  await expect(members.getByText(`Chair ${run}`).first()).toBeVisible();
  await expect(members.getByText('Challenges assumptions')).toBeVisible();

  page.once('dialog', (confirm) => confirm.accept());
  await page.getByRole('button', { name: 'Archive council' }).click();
  await expect(
    page.getByRole('button', { name: 'Archive council' }),
  ).toBeHidden();
  await expect(
    page.getByText('Archived', { exact: true }).first(),
  ).toBeVisible();
});

test('lists the agents without finished tasks yet (Agent quality)', async () => {
  await page.goto(atlas('/agent-quality'));
  await expect(
    page.getByRole('heading', { name: 'Agent quality' }),
  ).toBeVisible();
  const chair = page.getByRole('row').filter({ hasText: `Chair ${run}` });
  await expect(chair).toContainText('No finished tasks');
  await expect(
    chair.getByRole('link', { name: `Chair ${run}` }),
  ).toHaveAttribute('href', iris(`/agents/${chairId}/outcomes`));
});

test('turns the verified email requirement off and on (Settings)', async () => {
  await page.goto(atlas('/settings'));
  const main = page.getByRole('main');
  // The identifiers (the slug is also in the delete form's label).
  await expect(
    main.getByRole('definition').filter({ hasText: organization.slug }),
  ).toBeVisible();
  await expect(main.getByText(organizationId)).toBeVisible();
  await expect(
    page.getByText('Verified email address required: on'),
  ).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Turn off' }).click();
  await expect(
    page.getByText('Verified email address required: off'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(
    page.getByText('Verified email address required: on'),
  ).toBeVisible();

  await page.goto(atlas('/invitations'));
  await expect(
    page.getByRole('link', { name: 'Change it in Settings' }),
  ).toBeVisible();
});

test('asks for the organization to be deleted, then keeps it (Settings)', async () => {
  // Deleting needs a sign-in under 5 minutes old (docs/mfa.md): confirm
  // it's them first, on Pistis's form, as "Confirm it's you" would.
  await page.goto(
    `${config.atlas}/auth/reauthenticate?returnTo=${encodeURIComponent(`/orgs/${organizationId}/settings`)}&maxAge=0`,
  );
  await signInAtPistis();
  await expect(page).toHaveURL(atlas('/settings'));
  const remove = page.getByRole('button', { name: 'Delete this organization' });
  await expect(remove).toBeDisabled();
  await page
    .getByLabel(`Type ${organization.slug} to confirm`)
    .fill(organization.slug);
  await remove.click();

  // Next.js's route announcer is an alert too: find the notice by its heading.
  const notice = page.getByRole('alert').filter({
    has: page.getByRole('heading', {
      name: 'The organization is being deleted',
    }),
  });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('It will be deleted for good in 30 days.');
  await expect(page.getByText('Being deleted', { exact: true })).toBeVisible();

  await notice.getByRole('button', { name: 'Keep the organization' }).click();
  await expect(notice).toBeHidden();
  await expect(remove).toBeVisible();
});

/**
 * Settings' forms ask for a fresh sign-in (docs/mfa.md) when Polis wants one:
 * when "Confirm it's you" shows, the person confirms on Pistis's form and
 * comes back to Settings.
 */
async function confirmItsThemIfAsked(): Promise<boolean> {
  const confirm = page.getByRole('link', { name: "Confirm it's you" });
  if (!(await confirm.isVisible())) return false;
  await confirm.click();
  await signInAtPistis();
  await expect(page).toHaveURL(atlas('/settings'));
  return true;
}

test("exports the organization's data and downloads it (Settings)", async () => {
  // Every service writes its part in turn, on pollers of a few seconds.
  test.setTimeout(240_000);
  await page.goto(atlas('/settings'));
  const panel = page.locator('#export');
  await expect(
    panel.getByRole('heading', { name: "Export the organization's data" }),
  ).toBeVisible();
  const ask = panel.getByRole('button', {
    name: "Export the organization's data",
  });
  await ask.click();
  // The first click may only find that the sign-in is too old.
  const asked = panel.getByText(/^Asked on /);
  await expect(
    asked.or(page.getByRole('link', { name: "Confirm it's you" })),
  ).toBeVisible();
  if (await confirmItsThemIfAsked()) await ask.click();
  await expect(asked).toBeVisible();

  // Every service writes its part; Polis then writes the manifest.
  await expect
    .poll(
      async () => {
        await page.reload();
        return (await panel.getByText(/^Ready: /).count()) > 0;
      },
      { timeout: 180_000, intervals: [2_000, 5_000] },
    )
    .toBe(true);
  await expect(ask).toBeEnabled();

  await panel.getByRole('button', { name: 'Download' }).click();
  const manifestLink = panel.getByRole('link', { name: /-manifest\.json$/ });
  await expect(
    manifestLink.or(page.getByRole('link', { name: "Confirm it's you" })),
  ).toBeVisible();
  if (await confirmItsThemIfAsked()) {
    await panel.getByRole('button', { name: 'Download' }).click();
  }
  await expect(manifestLink).toBeVisible();

  // The links are signed downloads from Loculus's storage.
  const manifestResponse = await page.request.get(
    (await manifestLink.getAttribute('href'))!,
  );
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    organizationId: string;
    parts: { service: string; fileName: string; sha256: string }[];
  };
  expect(manifest.organizationId).toBe(organizationId);
  const polis = manifest.parts.find((part) => part.service === 'polis');
  expect(polis).toBeDefined();

  const partLink = panel.getByRole('link', { name: polis!.fileName });
  await expect(partLink).toBeVisible();
  const part = await page.request.get((await partLink.getAttribute('href'))!);
  expect(part.ok()).toBe(true);
  expect(
    createHash('sha256')
      .update(await part.body())
      .digest('hex'),
  ).toBe(polis!.sha256);
});

test('signs in to Iris and opens the organization', async () => {
  await page.goto(config.iris);
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  // Pistis may remember the person from Atlas's sign-in: then no form.
  const back = (url: URL) =>
    url.origin === config.iris && !url.pathname.startsWith('/auth/');
  await page.waitForURL(
    (url) => back(url) || url.pathname.startsWith('/interaction/'),
  );
  if (!back(new URL(page.url()))) await signInAtPistis();
  await page.waitForURL(back);

  await page.goto(`${config.iris}/orgs`);
  await expect(
    page.getByRole('link', { name: 'Set up a new organization' }),
  ).toHaveAttribute('href', `${config.atlas}/onboarding`);
  await page.getByRole('link', { name: new RegExp(organization.name) }).click();
  await expect(page).toHaveURL(iris());

  // The tour opens on a first visit; the person skips it.
  const tour = page.getByRole('dialog');
  await expect(tour).toBeVisible();
  await tour.getByRole('button', { name: 'Skip the tour' }).click();
  await expect(tour).toBeHidden();
});

test("shows the onboarding's project, its budget and where its roles are", async () => {
  await page.goto(iris('/projects'));
  await page
    .getByRole('main')
    .getByRole('link', { name: new RegExp(project.name) })
    .click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  projectId = new URL(page.url()).pathname.split('/')[4];

  await page
    .getByRole('navigation', { name: 'Project' })
    .getByRole('link', { name: 'Settings' })
    .click();
  await expect(page).toHaveURL(iris(`/projects/${projectId}/settings`));
  await expect(
    page.getByRole('link', { name: 'Roles in this project' }),
  ).toHaveAttribute('href', atlas(`/projects/${projectId}`));
  await expect(page.getByRole('link', { name: 'a budget' })).toHaveAttribute(
    'href',
    atlas('/models'),
  );
});

test('writes a workflow step by step and publishes it (Workflows)', async () => {
  await page.goto(iris(`/projects/${projectId}`));
  await page
    .getByRole('navigation', { name: 'Project' })
    .getByRole('link', { name: 'Workflows' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Workflows', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Name').fill(`Release ${run}`);
  await page.getByRole('button', { name: 'Create workflow' }).click();
  await expect(page).toHaveURL(/\/workflows\/[0-9a-f-]{36}$/);

  // The editor opens step by step, on the example: an approval, then the end.
  await expect(page.getByRole('tab', { name: 'Step by step' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const approval = page
    .getByRole('listitem')
    .filter({ hasText: 'Asks for approval' });
  await expect(approval.getByLabel('Its name')).toHaveValue('approve');

  // A wait after the approval, slotted in before where it went.
  await approval
    .getByLabel('Step type')
    .selectOption({ label: 'Wait: for a while' });
  await approval.getByRole('button', { name: '+ Add' }).click();
  const wait = page.getByRole('listitem').filter({ hasText: /^2\./ });
  await expect(wait.getByText('Waits 1 hour.')).toBeVisible();
  await wait.getByLabel('Wait for').fill('2');
  await expect(wait.getByText('Waits 2 hours.')).toBeVisible();

  await page
    .getByLabel('Publish it (runs start the published version)')
    .check();
  await page.getByRole('button', { name: 'Save as a new version' }).click();

  const version = page.getByRole('group').filter({ hasText: 'Version 1' });
  await expect(version).toContainText('Published');
  await expect(version.getByText('Waits 2 hours.')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Start a run' }),
  ).toBeVisible();

  // The next version starts from it, and its JSON has the wait.
  await page.getByRole('tab', { name: 'JSON' }).click();
  await expect(page.getByLabel('Definition (JSON)')).toHaveValue(
    /"type": "wait"/,
  );
});

test("opens an agent's outcomes from its page (Outcomes)", async () => {
  await page.goto(iris(`/agents/${chairId}`));
  await page.getByRole('link', { name: 'Outcomes' }).click();
  await expect(page).toHaveURL(iris(`/agents/${chairId}/outcomes`));
  await expect(page.getByRole('heading', { name: 'Outcomes' })).toBeVisible();
  // The owner sees the whole organization's: nothing has finished yet.
  await expect(
    page.getByText('No version has finished tasks yet.'),
  ).toBeVisible();
  // Exact: the sidebar and the copilot have their own "project" controls.
  await page
    .getByLabel('Project', { exact: true })
    .selectOption({ label: project.name });
  await page.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(page).toHaveURL(
    iris(`/agents/${chairId}/outcomes?projectId=${projectId}`),
  );
  await expect(page.getByText('No finished tasks yet.')).toBeVisible();
});

test('sends the pages Atlas owns to Atlas', async () => {
  for (const [from, to] of [
    ['/members', '/members'],
    ['/budget', '/models'],
    ['/model-keys', '/models#providers'],
    ['/tool-servers', '/capabilities'],
  ]) {
    await page.goto(iris(from));
    await expect(page).toHaveURL(atlas(to));
  }
  await expect(
    page.getByRole('heading', { name: 'Capabilities' }),
  ).toBeVisible();
});
