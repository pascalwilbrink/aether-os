import { Command } from 'commander';
import { NotImplementedError } from '../errors.js';

interface Declared {
  readonly resource: string;
  readonly description: string;
  readonly actions: readonly {
    readonly name: string;
    readonly description: string;
    /** Local actions change files here; remote ones call the platform. */
    readonly local?: boolean;
    readonly step: string;
  }[];
}

const AUTH = 'step 3, authentication';
const ORGANIZATIONS = 'step 4, organizations';
const PROJECTS = 'step 6, projects';
const CLIENTS = 'step 7, clients and services';
const AGENTS = 'step 8, agents and knowledge';

/**
 * The commands of the design (CLAUDE.md, Command structure) not built yet:
 * listed in help, each failing with exit code 2 and the roadmap step that
 * brings it. Building one moves it into a resource's own file.
 */
export const DECLARED: readonly Declared[] = [
  {
    resource: 'account',
    description: 'Signing in through Pistis',
    actions: [
      { name: 'login', description: 'Sign in in the browser', step: AUTH },
      {
        name: 'logout',
        description: 'Sign out and forget the tokens',
        step: AUTH,
      },
      {
        name: 'whoami',
        description: 'The signed-in person, organization and role',
        step: AUTH,
      },
      {
        name: 'status',
        description: "Whether you're signed in, and until when",
        step: AUTH,
      },
    ],
  },
  {
    resource: 'organization',
    description: 'Organizations in Polis',
    actions: [
      { name: 'list', description: 'Your organizations', step: ORGANIZATIONS },
      { name: 'show', description: 'One organization', step: ORGANIZATIONS },
      {
        name: 'use',
        description: 'Choose the organization commands act in',
        step: ORGANIZATIONS,
      },
      {
        name: 'create',
        description: 'Create an organization (you become its owner)',
        step: ORGANIZATIONS,
      },
    ],
  },
  {
    resource: 'workspace',
    description: 'A local workspace: keramos.yaml in a directory',
    actions: [
      {
        name: 'init',
        description: 'Make keramos.yaml in a directory',
        local: true,
        step: 'step 5, the local workspace',
      },
    ],
  },
  {
    resource: 'project',
    description: "Projects in Polis: a local workspace's remote side",
    actions: [
      {
        name: 'list',
        description: "The organization's projects you can read",
        step: PROJECTS,
      },
      { name: 'show', description: 'One project', step: PROJECTS },
      {
        name: 'use',
        description: 'Choose the project commands act in',
        step: PROJECTS,
      },
      { name: 'create', description: 'Create a project', step: PROJECTS },
      { name: 'archive', description: 'Archive a project', step: PROJECTS },
    ],
  },
  {
    resource: 'agent',
    description: 'Agents and their versions in Agora',
    actions: [
      { name: 'list', description: "The organization's agents", step: AGENTS },
      { name: 'show', description: 'One agent and its versions', step: AGENTS },
      {
        name: 'create',
        description: 'Create an agent, from flags or a file',
        step: AGENTS,
      },
      { name: 'publish', description: 'Publish a version', step: AGENTS },
      { name: 'deprecate', description: 'Deprecate a version', step: AGENTS },
      { name: 'archive', description: 'Archive an agent', step: AGENTS },
      {
        name: 'run',
        description: 'Run the agent on a task in Hephaestus and follow it',
        step: AGENTS,
      },
    ],
  },
  {
    resource: 'knowledge',
    description: "The project's knowledge in Seshat",
    actions: [
      { name: 'search', description: 'Search it', step: AGENTS },
      { name: 'ingest', description: 'Upload a document to it', step: AGENTS },
    ],
  },
  {
    resource: 'services',
    description: "The platform's services",
    actions: [
      {
        name: 'list',
        description: 'The services and their addresses',
        step: CLIENTS,
      },
      { name: 'status', description: "Each service's health", step: CLIENTS },
    ],
  },
];

export function declaredCommands(): Command[] {
  return DECLARED.map((declared) => {
    const resource = new Command(declared.resource).description(
      declared.description,
    );
    for (const entry of declared.actions) {
      resource
        .command(entry.name)
        .description(
          `${entry.description} (${entry.local ? 'local' : 'remote'}; not implemented yet)`,
        )
        .allowUnknownOption()
        .allowExcessArguments()
        .action(() => {
          throw new NotImplementedError(
            `${declared.resource} ${entry.name}`,
            entry.step,
          );
        });
    }
    return resource;
  });
}
