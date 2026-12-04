# Changelog

## 1.0.0

### Providers
- Include 4KHDHub, HDHub4u, Joya9TV and CineDoze in one installable repository.
- Offer CineDoze releases at 1080p and above; skip lower and unknown-quality rows before resolving their links.
- Match CineDoze episodes to explicit single-episode releases and combined-episode ranges, with standalone episodes preferred.
- Clearly label combined videos with their complete episode span and a starts-at-beginning notice.

### Stream information
- Show known file sizes near the provider name for easier comparison.
- Preserve release-specific source, codec and explicit colour-range tags.
- Retain source abbreviations without expanding them into guessed service names.
- Omit unknown metadata and avoid treating season-container totals as individual episode sizes.

### Link handling
- Resolve supported public intermediate pages, including SaveLinks and MultiCloud routes used by CineDoze.
- Follow HDHub4u HubDrive pack listings and map each episode-labelled pack file to its single stream, keeping archive-only pack entries out of results.
- Resolve HubCDN links from base64 or direct `reurl` values, attach the real filename and size from a HEAD request, and fall back to the release label for quality when the resolved URL has no resolution.
- Speed up HDHub4u pack resolution by fetching HubDrive pack files in parallel and resolving their HubCloud streams concurrently instead of one file at a time.
- Reduce overall fetch time across all providers: 4KHDHub resolves Hblinks pack links concurrently, HDHub4u resolves HubCloud download buttons concurrently, and CineDoze/Joya9TV resolve candidate hosts in parallel with adjusted request budgets.
- Add host-specific CineDoze adapters for GoFile, GDFlix, GDxFiles, MultiCloud, FilePress and Pixeldrain, with final media-response validation.
- Handle supported Pixeldrain and 10Gbps routes with media-response checks and preserved playback headers.
- Bound extraction requests and avoid buffering known media responses as page text.

Availability depends on third-party sources and hosts. Successful extraction does not guarantee playback on every Nuvio client.
