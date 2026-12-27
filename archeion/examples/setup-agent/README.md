# setup-agent

A template for one Agora agent: the agent that runs a plan's setup task when
the starter kit names none of its own. A plan asks for it as its
`setupAgent` (`template:setup-agent@^1`, on a model of the platform's
catalogue); Atlas's onboarding does when the first project starts from a kit
that writes files.

It works in a sandbox with the package registries (`networkAccess:
restricted`), Hephaestus's default image unless `sandboxImage` names another
it allows (a PHP image for Laravel, say).
