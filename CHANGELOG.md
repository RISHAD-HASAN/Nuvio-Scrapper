# Changelog

## 1.0.0
- Set the final release version to 1.0.0; earlier 2.x entries below are development history.
- Match requested episodes to explicit CineDoze episode ranges, with individual episodes preferred.
- Label combined videos with their complete span and a starts-at-beginning notice; sizes describe the entire file.
- Keep CineDoze limited to 1080p and higher, and skip ambiguous unlabelled packs and archives.

## 2.2.6
- Limit CineDoze to 1080p and higher releases.
- Skip lower and unknown-quality rows before resolving download links, and reject resolved lower-quality filenames.
- Leave quality selection for the other providers unchanged.

## 2.2.5
- Add CineDoze with title/year matching and release-specific quality, language and size labels.
- Resolve supported public SaveLinks and MultiCloud routes without returning wrapper pages as streams.
- Select explicitly numbered TV release rows and skip ambiguous episode packs.

## 2.2.4
- Display known individual-file size next to the provider name for easier release comparisons.
- Preserve file-size metadata from supported media responses and local release information.
- Omit unknown sizes and avoid using Joya9TV season-container sizes for individual episodes.
- Keep resolution-first ordering and existing release tags unchanged.

## 2.2.3
- Resolve supported 10Gbps intermediate pages before returning playback links.
- Normalize Pixeldrain file URLs while preserving query parameters and rejecting failed responses.
- Verify media response headers for supported HubCloud output routes instead of trusting button labels.
- Forward resolved request headers to the player for 4KHDHub streams.
- Prevent known media and binary responses from being buffered as text during extraction.
- Refresh HDHub4u fallback-domain and manifest metadata.

## 2.2.2
- Prioritize higher-resolution Joya9TV releases.
- Resolve up to two Joya9TV releases concurrently with independent request allowances.
- Reduce redundant requests to known intermediate pages.

## 2.2.1
- Streamline the repository to 4KHDHub, HDHub4u and Joya9TV.
- Add a maintenance command for removing retired files from existing checkouts.

## 2.2.0
- Add the Joya9TV provider and supported public download routes.
- Preserve release-specific source, codec and range labels.

## 2.0.4
- Preserve raw source abbreviations without expanding service names.

## 2.0.3
- Add source-type and explicit REMUX labels.

## 2.0.2
- Improve compatibility with lightweight Nuvio runtimes and episode boundaries.
