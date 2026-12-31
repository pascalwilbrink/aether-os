/** Why a scanned document's pages couldn't be read, and whether trying again may help. */
export class PageReaderError extends Error {
  constructor(
    message: string,
    /** False when only a change of configuration helps (no key, no such model). */
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'PageReaderError';
  }
}

/**
 * Reading a scanned PDF's text (OCR): its pages rendered as images and read
 * by a model, through Pylon (`PylonPageReader`, Seshat's own token, charged
 * to the project; `OCR_MODEL`). `null` model (`NoPageReader`) when none is
 * set: a PDF without a text layer stays unreadable.
 */
export abstract class PageReader {
  abstract readonly model: string | null;

  /** The pages' Markdown, in order, apart by a blank line. */
  abstract read(
    organizationId: string,
    projectId: string,
    pdf: Uint8Array,
  ): Promise<string>;
}

/** No OCR model: scanned documents aren't read. */
export class NoPageReader extends PageReader {
  readonly model = null;

  read(): Promise<string> {
    return Promise.reject(
      new PageReaderError('No model is set to read pages (OCR_MODEL)', false),
    );
  }
}
