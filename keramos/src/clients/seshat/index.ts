import { answer } from '../problem.js';
import { createClient } from './generated/client/index.js';
import {
  createKnowledgeDocument,
  searchKnowledge,
} from './generated/sdk.gen.js';
import type {
  CreateKnowledgeDocumentRequest,
  KnowledgeItemResponse,
  KnowledgeItemType,
  KnowledgeSearchResponse,
  SearchKnowledgeRequest,
} from './generated/types.gen.js';

/**
 * Seshat's HTTP API, generated from ../contracts/seshat.openapi.yaml
 * (`pnpm generate:api`, never edited by hand): a project's knowledge,
 * searched and given documents. Every call takes the organization's token.
 */
export type KnowledgeItem = KnowledgeItemResponse;
export type KnowledgeType = KnowledgeItemType;
export type SearchResults = KnowledgeSearchResponse;
export type Search = SearchKnowledgeRequest;
export type NewDocument = CreateKnowledgeDocumentRequest;

export interface Seshat {
  /** The project's hybrid search (keywords and meaning). */
  search(
    token: string,
    organizationId: string,
    projectId: string,
    request: Search,
  ): Promise<SearchResults>;
  /** A file of the project in Loculus (available) as a `document` item, indexed in the background. */
  createDocument(
    token: string,
    organizationId: string,
    projectId: string,
    request: NewDocument,
  ): Promise<KnowledgeItem>;
}

export class HttpSeshat implements Seshat {
  constructor(private readonly url: string) {}

  private client(token: string) {
    return createClient({ baseUrl: this.url, auth: token });
  }

  search(
    token: string,
    organizationId: string,
    projectId: string,
    request: Search,
  ) {
    return answer('Seshat', this.url, () =>
      searchKnowledge({
        client: this.client(token),
        path: { organizationId, projectId },
        body: request,
      }),
    );
  }

  createDocument(
    token: string,
    organizationId: string,
    projectId: string,
    request: NewDocument,
  ) {
    return answer('Seshat', this.url, () =>
      createKnowledgeDocument({
        client: this.client(token),
        path: { organizationId, projectId },
        body: request,
      }),
    );
  }
}
