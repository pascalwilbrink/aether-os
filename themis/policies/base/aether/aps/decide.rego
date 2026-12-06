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
#
# The same dispatcher answers the `model` point (Pylon, before every model
# call: data.aether.model.decision, docs/policies.md), where only allow,
# audit and deny mean anything: a version answering redact or transform
# there denies too.
#
# And the `approval` point (Hephaestus, before an execution's artifacts are
# completed: data.aether.approval.decision, docs/policies.md, Approvals):
# allow, audit or `require_approval` (Aether's own decision: the artifact is
# kept as a draft until a person approves it). A version answering anything
# else there requires approval; a pin problem still denies, which Hephaestus
# takes as requiring approval too.
#
# Among denials, one with `halt` (Aether's extension, docs/policies.md: at
# tool_call, end the run rather than return the denial to the agent) wins.
# Redactions and transformations are merged into one decision: every
# version's operations, then every version's redactions (`redactions` on a
# `transform` is Aether's extension), named by every version that asked.
package aether.aps.decide

ranks := {"allow": 0, "audit": 1, "redact": 2, "transform": 2, "deny": 3, "require_approval": 3}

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
	"halt": true,
} if {
	pinned_key
	not index[pinned_key]
}

pinned_problems contains {
	"decision": "deny",
	"reason": "The agent version's policy set version belongs to another organization.",
	"policy_id": "aether:pin",
	"halt": true,
} if {
	entry := index[pinned_key]
	entry.organization_id != object.get(metadata, "organization_id", null)
}

policy_id(key) := sprintf("themis:%s/v%d", [index[key].policy_set_id, index[key].version])

# Whether a value is an APS decision Hephaestus accepts (its OpaDecisions).
valid(d) if {
	is_object(d)
	d.decision in {"allow", "audit"}
	is_string(object.get(d, "reason", ""))
}

valid(d) if {
	is_object(d)
	d.decision == "deny"
	is_string(object.get(d, "reason", ""))
	is_boolean(object.get(d, "halt", false))
}

valid(d) if {
	is_object(d)
	d.decision == "redact"
	is_array(d.redactions)
	count(d.redactions) > 0
	every r in d.redactions {
		valid_redaction(r)
	}
}

valid(d) if {
	is_object(d)
	d.decision == "transform"
	is_array(d.transformation.operations)
	every o in d.transformation.operations {
		valid_operation(o)
	}
	redactions := object.get(d, "redactions", [])
	is_array(redactions)
	every r in redactions {
		valid_redaction(r)
	}
}

valid_redaction(r) if {
	is_object(r)
	is_string(r.field)
	r.field != ""
	r.strategy in {"mask", "remove"}
	is_string(object.get(r, "replacement", ""))
	is_string(object.get(r, "pattern", ""))
}

valid_redaction(r) if {
	is_object(r)
	is_string(r.field)
	r.field != ""
	r.strategy == "replace"
	is_string(r.pattern)
	is_string(object.get(r, "replacement", ""))
}

valid_operation(o) if {
	is_object(o)
	o.op in {"set", "prepend", "append"}
	is_string(o.field)
	o.field != ""
	"value" in object.keys(o)
}

# A decision a version may give at the point.
valid_at(point, d) if {
	not point in {"model", "approval"}
	valid(d)
}

valid_at("model", d) if {
	valid(d)
	d.decision in {"allow", "audit", "deny"}
}

named(point, d, key) := object.union(d, {"policy_id": policy_id(key)}) if {
	valid_at(point, d)
}

valid_at("approval", d) if {
	is_object(d)
	d.decision in {"allow", "audit", "require_approval"}
	is_string(object.get(d, "reason", ""))
}

named(point, d, key) := object.union(invalid(point), {"policy_id": policy_id(key)}) if {
	not valid_at(point, d)
}

invalid_reason := "The policy set answered something that isn't a decision it may give here."

invalid("approval") := {"decision": "require_approval", "reason": invalid_reason}

invalid(point) := {"decision": "deny", "reason": invalid_reason, "halt": true} if {
	point != "approval"
}

# Every applicable version's decision at the point.
set_decisions(point) := {named(point, d, key) |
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
	winner := pick(top, [d | some d in all; ranks[d.decision] == top])
}

# Among denials, a halting one; redactions and transformations merged; else
# the first (sorted, so the same every time).
pick(rank, ds) := halting[0] if {
	rank == 3
	halting := sort([d | some d in ds; object.get(d, "halt", false) == true])
	count(halting) > 0
} else := merged(ds) if {
	rank == 2
} else := sort(ds)[0]

merged(ds) := result if {
	ordered := sort(ds)
	operations := [o |
		some d in ordered
		d.decision == "transform"
		some o in d.transformation.operations
	]
	redactions := [r |
		some d in ordered
		some r in object.get(d, "redactions", [])
	]
	ids := sort({d.policy_id | some d in ds; is_string(object.get(d, "policy_id", null))})
	result := object.union(changes(operations, redactions), named_by(ids))
}

changes(operations, redactions) := {"decision": "redact", "redactions": redactions} if {
	count(operations) == 0
	count(redactions) > 0
} else := {
	"decision": "transform",
	"transformation": {"operations": operations},
	"redactions": redactions,
}

named_by(ids) := {"policy_id": concat(", ", ids)} if {
	count(ids) > 0
} else := {}
