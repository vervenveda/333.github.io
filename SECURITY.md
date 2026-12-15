# Security and Responsible Reporting

333 Network is a public-facing project with local-first tools. Browser-local workspace status is not proof of authenticated identity, cloud synchronization, or live hosted service availability.

Please disclose potential security vulnerabilities privately to the project maintainers rather than in public issues. Do not share private data, passwords, tokens, exploit payloads, or privileged operational information in public channels.

Internal security architecture, access controls, incident procedures, and deployment configuration are intentionally excluded from public documentation.


## Public Repository Boundary

This repository contains public-facing 333 Network applications and documentation only.

Do not commit internal architecture, commissioning procedures, privileged local-service topology, signing or key-management design, operational runbooks, restricted development records, credentials, production endpoints, or private infrastructure configuration.

Repository-specific preventive rules are enforced by `tests/public-repository-guardrail.mjs` and the Public Repository Guardrail workflow. Material rejected by that guardrail belongs in the restricted development documentation repository or another authorized private system.
