import { MigrationInterface, QueryRunner } from 'typeorm';

/** Terms agents looked up that matched no concept, counted per label and project. */
export class ConceptLookupMisses1797200000000 implements MigrationInterface {
  name = 'ConceptLookupMisses1797200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "concept_lookup_misses" (
                "id" uuid NOT NULL,
                "organization_id" uuid NOT NULL,
                "label" text NOT NULL,
                "term" text NOT NULL,
                "project_id" uuid,
                "count" integer NOT NULL,
                "first_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "last_seen_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_concept_lookup_misses" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "ux_concept_lookup_misses_label" ON "concept_lookup_misses" ("organization_id", "label", "project_id") NULLS NOT DISTINCT
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_concept_lookup_misses_count" ON "concept_lookup_misses" ("organization_id", "count")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "concept_lookup_misses"`);
  }
}
