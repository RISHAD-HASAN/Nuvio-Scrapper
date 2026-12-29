# Changelog

## 1.1.2

- HDHub4u finds episodes of seasons that are split over several pages, such as "VOL 1 [E01-04]", and reads "EP-08" and `<h2>` episode headings.

## 1.1.1

- HDHub4u reads the resolution of HubCdn files from the Hblinks heading above them. They showed as "Unknown", which also let 480p and 720p files past the 1080p limit.

## 1.1.0

- Results arrive much sooner in every provider. Nuvio waits for every timer to run out before it shows results, cancelled ones included, so a 15-second request limit cost 15 seconds each time. Limits now run in short steps.
- Only 1080p and above is listed. Lower files are skipped before their pages are opened. Files without a stated quality stay.
- Up to 16 requests run side by side instead of 6.
- HDHub4u opens each HubCloud page once, skips buttons that only lead to Telegram or an app, and checks files while other pages load.
- 4KHDHub hides dead links too, matches whole words in titles ("Her" no longer finds "Brother"), and no longer takes episode 100 for episode 10.
- Add MovieLinkBD.
- Remove Joya9TV and CineDoze.

## 1.0.1

- HDHub4u lists only the requested episode's links. Nuvio returns inner HTML from `$.html(el)`, so the scan never stopped and took every later episode too.
- HDHub4u hides links that are deleted, over their download limit, unreachable or only a web page. It reads two bytes of each file, because hosts refuse HEAD for working files.
- HDHub4u matches pack files named like `S01E02` by episode instead of by list order, and keeps pack links that were already resolved.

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
- Align the plugin manifest with the Nuvio plugin ecosystem schema by adding `resources`, `supportsExternalPlayer` and visitor-facing `notes` to every scraper entry.
- Reduce fetch latency by bypassing frontend countdown waits: HDHub4u and 4KHDHub now follow HubCloud 10Gbps redirects via lightweight HEAD-based resolvers (decoding `link=` from Location headers) instead of full content-type validation, CineDoze GDxFiles tries the completion URL directly before polling status, and CineDoze GoFile runs account creation and token fetch in parallel.
- Cut 4KHDHub extraction time further by skipping HEAD resolution for direct R2, ZipDisk, FSL and Pixeldrain mirrors (only 10Gbps mirrors redirect), reducing the Gallerist movie flow from ~6s to ~2s.
- Improve 4KHDHub search title matching to accept card titles that start with or contain the search title, so site-appended descriptors (e.g. "Marvel Phase 3", "Full Movie") no longer cause false rejections.
- Add host-specific CineDoze adapters for GoFile, GDFlix, GDxFiles, MultiCloud, FilePress and Pixeldrain, with final media-response validation.
- Handle supported Pixeldrain and 10Gbps routes with media-response checks and preserved playback headers.
- Bound extraction requests and avoid buffering known media responses as page text.

Availability depends on third-party sources and hosts. Successful extraction does not guarantee playback on every Nuvio client.
