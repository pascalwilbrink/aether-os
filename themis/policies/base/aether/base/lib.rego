# Helpers shared by the base policies.
package aether.base.lib

# A PEM private key anywhere in the text.
contains_private_key(text) if {
	regex.match(`-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----`, text)
}

# A tool no run may call (data.aether.policy.denied_tools).
denied_tool(name) if {
	name in data.aether.policy.denied_tools
}

# A model no call may use (data.aether.policy.denied_models: `provider/model`,
# or `provider/*` for all of a provider's).
denied_model(provider, _) if {
	concat("/", [provider, "*"]) in data.aether.policy.denied_models
}

denied_model(provider, model) if {
	concat("/", [provider, model]) in data.aether.policy.denied_models
}
