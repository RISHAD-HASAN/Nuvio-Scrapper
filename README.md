# Nuvio Scrapper

Movie and TV providers for Nuvio, with clear release information and separate quality choices.

**4KHDHub · HDHub4u · Joya9TV · CineDoze**

[Installation](#installation) · [Providers](#providers) · [Stream information](#stream-information) · [Report an issue](https://github.com/RISHAD-HASAN/Nuvio-Scrapper/issues)

## Installation

Add this repository URL in Nuvio:

```text
https://raw.githubusercontent.com/RISHAD-HASAN/Nuvio-Scrapper/main/manifest.json
```

1. Open **Settings → Plugins / Local Scrapers** in a compatible Nuvio client.
2. Add the URL above and install the repository.
3. Enable the providers you want to use.
4. Open a movie or episode to browse available releases.

Menu names may vary between Nuvio versions. These JavaScript providers belong in the **Plugins / Local Scrapers** section, not Stremio-style Addons. No server or local Node.js installation is needed to use them.

If the same provider is installed from another repository, enable only one copy to avoid duplicate results.

## Providers

| Provider | Content | Quality selection |
|---|---|---|
| **4KHDHub** | Movies and TV | Available releases, including 4K where offered |
| **HDHub4u** | Movies and TV | Available releases with source, codec and range details, including labelled episode files from 4K packs |
| **Joya9TV** | Movies and TV | Bengali and other available titles; higher resolutions processed first |
| **CineDoze** | Movies and TV | **1080p and above only**, including explicitly numbered combined episodes |

Availability depends on the source website and its linked hosts. Not every title, resolution or mirror will produce a playable result.

### CineDoze episode ranges

Some TV releases combine several episodes into one video. The provider matches the requested episode to the stated range and labels the result clearly:

```text
Combined episodes 9–16 · starts at beginning
```

This opens the complete video from the beginning, not at an episode-specific timestamp. The displayed size is the size of the whole file. Standalone episode releases are preferred when available; unlabelled packs and explicitly identified archives are skipped.

## Stream information

Stream names show the information available for each release:

- **Resolution:** such as 1080p or 2160p.
- **File size:** shown when supplied by the host or release metadata.
- **Source:** distinct WEB-DL, WEBRip, BluRay and explicit REMUX labels.
- **Video codec:** such as H.264, H.265 or AV1.
- **Colour range:** HDR, Dolby Vision or SDR only when explicitly identified.

Source abbreviations such as `NF`, `AMZN`, `MA` and `CRAVE` remain as written. Missing information is left out rather than guessed: 4K, HEVC and 10-bit alone do not establish HDR.

Metadata stays tied to the individual release rather than a mixed-quality page heading. File sizes are not quality scores, and a season-container total is not treated as an individual episode size. Nuvio may apply its own display and sorting preferences.

## Updates

Refresh the repository in Nuvio’s plugin settings to retrieve published changes. Reopen a title’s stream list to request fresh links when a host URL has expired.

If an update does not appear, restart Nuvio. If necessary, remove and re-add this plugin repository; clearing all app data should not be needed.

## Troubleshooting

| Problem | What to check |
|---|---|
| No results | Confirm the provider is enabled, check source-site access, and try another title. |
| Missing resolution | A release may be listed on the website while its host is unavailable or unsupported. CineDoze intentionally excludes anything below 1080p. |
| Stream will not play | Reopen the stream list for a fresh URL, or try another release or host. |
| Wrong episode | Check whether the result is labelled as a combined video, then report the title, season and episode if the match is incorrect. |

Links may expire, hosts may restrict access, and playback compatibility varies by client and player. Finding a media link does not guarantee it will remain available.

Provider guides: [Joya9TV](docs/JOYA9TV.md) · [CineDoze](docs/CINEDOZE.md).

## Reporting an issue

[Open an issue](https://github.com/RISHAD-HASAN/Nuvio-Scrapper/issues) and include:

- Provider name and version.
- Movie title and year, or series title, season and episode.
- Nuvio version and operating system.
- A brief description of the problem and the source-page URL, if available.

Remove passwords, API keys, cookies and signed playback URLs from screenshots or logs before sharing them. See [SECURITY.md](SECURITY.md) for security guidance.

## Development

Source files live in `src/`; Nuvio loads the generated standalone files in `providers/`.

See the [development guide](docs/DEVELOPMENT.md) for setup and build instructions, the [publishing guide](docs/PUBLISHING.md) for repository layout, and the [changelog](CHANGELOG.md) for release notes.

## Credits

This project builds on provider code from [NuvioPlugin / All-in-One-Nuvio](https://github.com/NuvioPlugin/All-in-One-Nuvio), Joya9TV layouts from [StreamX Addons](https://github.com/AeonCoreX-Lab/streamx-addons), CineDoze host-extractor techniques from [CNCVerse-Cloud-Stream-Extension](https://github.com/ToonTamilIndia/CNCVerse-Cloud-Stream-Extension) and [Sootio](https://github.com/sooti/sootio-stremio-addon), and domain references from [Phisher’s registry](https://github.com/phisher98/TVVVV).

Source attribution and licensing limitations are documented in [NOTICE.md](NOTICE.md).

## Disclaimer

Nuvio Scrapper is an independent community project and is not affiliated with Nuvio or the listed websites. It contains provider code, not hosted media. Third-party availability and access conditions can change without notice. Use it only to access content you are authorized to view, in accordance with applicable laws and service terms.
