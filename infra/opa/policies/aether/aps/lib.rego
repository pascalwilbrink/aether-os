# Helpers shared by the interception points' policies.
package aether.aps.lib

# A PEM private key anywhere in the text.
contains_private_key(text) if {
	regex.match(`-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----`, text)
}

# A tool no organization may call (data.aether.policy.denied_tools).
denied_tool(name) if {
	name in data.aether.policy.denied_tools
}

# A tool the run's organization may not call
# (data.aether.policy.organizations[<organization ID>].denied_tools).
denied_in_organization(name, metadata) if {
	organization_id := object.get(metadata, "organization_id", "")
	name in data.aether.policy.organizations[organization_id].denied_tools
}
