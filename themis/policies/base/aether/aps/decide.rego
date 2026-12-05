# The dispatcher (themis/CLAUDE.md, Decisions): a run's decision at a point
# is the strictest of the base policies' and those of every policy set
# version that applies to it:
#
# - the published versions of its organization's sets
#   (data.aether.scopes.organizations[<organization ID>]),
# - the published versions of its project's sets
#   (data.aether.scopes.projects[<project ID>]),
# - the version its agent version pins (metadata.policy_set_version_id),
#   which must be one of its organization's.
#
# Each version lives at data.aether.sets[<key>] (its rules and params; Themis
# moved it there from `policy` when it built the bundle), and its index
# entry at data.aether.index[<key>]. deny > redact, transform > audit >
# allow; a version answering anything but an APS decision denies. A point a
# version doesn't define has no say.
package aether.aps.decide

ranks := {"allow": 0, "audit": 1, "redact": 2, "transform": 2, "deny": 3}

metadata := object.get(input, "metadata", {})

# Never all of data.aether: that would evaluate every set's rules.
default scopes := {}

scopes := data.aether.scopes

default index := {}

index := data.aether.index

# The keys of the versions that apply.
applicable contains key if {
	organization_id := object.get(metadata, "organization_id", null)
	is_string(organization_id)
	some key in object.get(object.get(scopes, "organizations", {}), organization_id, [])
}

applicable contains key if {
	project_id := object.get(metadata, "project_id", null)
	is_string(project_id)
	some key in object.get(object.get(scopes, "projects", {}), project_id, [])
}

applicable contains pinned_key if {
	index[pinned_key].organization_id == object.get(metadata, "organization_id", null)
}

pinned_key := concat("", ["v_", replace(id, "-", "")]) if {
	id := object.get(metadata, "policy_set_version_id", null)
	is_string(id)
}

# A pin this OPA doesn't know (not yet pulled, or not a version at all), or
# another organization's: denied rather than run without its policies.
pinned_problems contains {
	"decision": "deny",
	"reason": "The agent version's policy set version isn't known.",
	"policy_id": "aether:pin",
} if {
	pinned_key
	not index[pinned_key]
}

pinned_problems contains {
	"decision": "deny",
	"reason": "The agent version's policy set version belongs to another organization.",
	"policy_id": "aether:pin",
} if {
	entry := index[pinned_key]
	entry.organization_id != object.get(metadata, "organization_id", null)
}

policy_id(key) := sprintf("themis:%s/v%d", [index[key].policy_set_id, index[key].version])

# Whether a value is an APS decision Hephaestus accepts.
valid(d) if {
	is_object(d)
	d.decision in {"allow", "audit", "deny"}
	is_string(object.get(d, "reason", ""))
}

valid(d) if {
	is_object(d)
	d.decision == "redact"
	is_array(d.redactions)
}

valid(d) if {
	is_object(d)
	d.decision == "transform"
	"transformation" in object.keys(d)
}

named(d, key) := object.union(d, {"policy_id": policy_id(key)}) if {
	valid(d)
}

named(d, key) := {
	"decision": "deny",
	"reason": "The policy set answered something that isn't an APS decision.",
	"policy_id": policy_id(key),
} if {
	not valid(d)
}

# Every applicable version's decision at the point.
set_decisions(point) := {named(d, key) |
	some key in applicable
	d := data.aether.sets[key][point].decision
}

# The strictest of the base decision, the sets' and the pin's problems;
# a plain allow when nothing objects.
combine(point, base) := {"decision": "allow"} if {
	strictest(point, base).decision == "allow"
} else := strictest(point, base)

strictest(point, base) := winner if {
	all := (set_decisions(point) | pinned_problems) | {base}
	top := max({ranks[d.decision] | some d in all})
	winners := sort([d | some d in all; ranks[d.decision] == top])
	winner := winners[0]
}
