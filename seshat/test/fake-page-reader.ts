import { PageReader, PageReaderError } from '@seshat/knowledge';

/**
 * Pylon reading scanned pages, faked: answers `text` (or fails with
 * `failure`) and records each document it was given.
 */
export class FakePageReader extends PageReader {
  model: string | null = 'anthropic/claude-sonnet-5-5';
  text = 'Scanned page text: the archive is kept for seven years.';
  failure?: PageReaderError;
  readonly reads: {
    organizationId: string;
    projectId: string;
    bytes: number;
  }[] = [];

  read(
    organizationId: string,
    projectId: string,
    pdf: Uint8Array,
  ): Promise<string> {
    this.reads.push({ organizationId, projectId, bytes: pdf.length });
    return this.failure
      ? Promise.reject(this.failure)
      : Promise.resolve(this.text);
  }

  reset(): void {
    this.model = 'anthropic/claude-sonnet-5-5';
    this.text = 'Scanned page text: the archive is kept for seven years.';
    this.failure = undefined;
    this.reads.length = 0;
  }
}
