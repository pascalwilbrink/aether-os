# laravel-feature-task

A resource template: Hephaestus's task template (`hephaestus` / `task-template`) in a plan's project, for adding a feature to its Laravel application. Its tasks ask for the feature (`{{feature}}`) and what it does (`{{details}}`), and start from the `laravel-feature` template's files (its `scaffold`), which the agent implements.

The task's own placeholders are escaped in the request template (`\{{feature}}`), so Archeion leaves them for Hephaestus.
