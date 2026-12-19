import type { Repository, RepositoryLink } from "./api/proxenos";

/** The organization's available repositories a project hasn't linked yet, by full name. */
export function linkableRepositories(
  repositories: Repository[],
  links: RepositoryLink[],
): Repository[] {
  const linked = new Set(links.map((link) => link.repository.id));
  return repositories
    .filter(
      (repository) =>
        repository.status === "available" && !linked.has(repository.id),
    )
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

/** The repositories a task can work in: the project's links, by full name. */
export function repositoryChoices(
  links: RepositoryLink[],
): { id: string; name: string }[] {
  return links
    .filter((link) => link.repository.status === "available")
    .map((link) => ({ id: link.id, name: link.repository.fullName }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
