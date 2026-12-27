# Release review guardrails

An `agent` policy set in Themis (`themis` / `policy-set`): a reviewer may
not call the tools in `deniedTools`. Its first version is checked by OPA and
published when the plan is applied, and an agent version pins it with
`{{ref "guard" "versionId"}}` (the `release-review` kit's agents do).
