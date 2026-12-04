# Security

## Dependencies

Local development uses a legacy parser to match the provider runtime. Its dependency tree may contain known vulnerabilities. Keep parsing inputs trusted, do not expose development tools as a public service, and review dependencies before use:

```sh
npm ci --omit=optional --ignore-scripts
npm audit --omit=optional
```

Optional dependencies are disabled in `.npmrc`. This reduces unnecessary packages but does not resolve all dependency risks. The inherited extractor also uses `crypto-js`, which is no longer actively maintained. Changes to these dependencies require runtime compatibility checks.

Development dependencies are not bundled with the standalone providers. Nuvio supplies its own runtime modules; this repository does not control their versions.

## Credentials and privacy

Provider files are public. Never add private API keys, passwords, account cookies, session tokens or signed playback URLs. The inherited providers contain a public TMDB API key; it must not be treated as a secret or a private credential store.

Requests go directly to third-party websites and media hosts. This repository does not host media or operate a streaming backend. URL validation and request limits do not establish that a remote service or file is safe.

## Reporting issues

Report ordinary bugs through the [issue tracker](https://github.com/RISHAD-HASAN/Nuvio-Scrapper/issues). Remove credentials and signed media URLs from screenshots and logs before sharing them.

Do not post sensitive security details publicly. Use GitHub private vulnerability reporting if the repository has it enabled; otherwise request a private contact method without disclosing the sensitive information.
