import { MigrationInterface, QueryRunner } from 'typeorm';

/** Versions' structured fields (a concept's) and their labels for lookup. */
export class ConceptFields1797100000000 implements MigrationInterface {
  name = 'ConceptFields1797100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "knowledge_versions"
            ADD "fields" jsonb
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_versions"
            ADD "labels" text array
        `);
    await queryRunner.query(`
            CREATE INDEX "ix_knowledge_versions_labels" ON "knowledge_versions" USING gin ("labels")
            WHERE labels IS NOT NULL
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "ix_knowledge_versions_labels"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_versions" DROP COLUMN "labels"
        `);
    await queryRunner.query(`
            ALTER TABLE "knowledge_versions" DROP COLUMN "fields"
        `);
  }
}
