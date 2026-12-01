# Traps and lessons (each one cost a round of fixes)
- [2026-11-30] Browser titles do not work fully from `file://`. Lesson: serve them over HTTP localhost or HTTPS.
- [2026-11-30] Offline identity tests cannot exercise Mailgun, Blob I/O, or cross-host cookies. Lesson: keep those paths unverified until the real deployment is tested.
