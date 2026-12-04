# CineDoze

CineDoze provides movie and TV release links from the public catalog at `cinedoze.tv`.

## Quality selection

Only releases explicitly identified as **1080p or higher** are selected. Lower and unknown-quality rows are skipped before host resolution. A resolved filename identifying a lower resolution is also rejected. This limit applies to CineDoze, not the other providers.

## TV episodes

The provider matches the requested season and explicit episode information in release rows. When available, single-episode releases are preferred over combined videos.

For example, a request for **S02E12** can match an **Epi-09-16** release. The stream is labelled:

```text
Combined episodes 9–16 · starts at beginning
```

This is one combined video, not eight independently selectable files. Playback starts at the beginning; the provider does not calculate episode timestamps or seek automatically. The displayed size describes the entire file. An episode outside the stated range does not match. Unlabelled packs and explicitly identified archives are skipped.

## Supported routes

The adapter follows supported public CineDoze download links through SaveLinks and compatible hosts, including MultiCloud, GoFile, GDFlix, GDxFiles, FilePress and Pixeldrain routes. It validates final media responses, de-duplicates repeated links and does not return a wrapper page itself as a playable stream. Not every mirror is supported, and site or host changes can interrupt extraction.

No account cookies, saved browser sessions or clearance tokens are included. A link may still expire or fail in the player after extraction. Reopen the stream list for fresh links or try another release.

For issue reports, include the title, season/episode, provider version and source-page URL. Do not share full signed media URLs or private credentials.
