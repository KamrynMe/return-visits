# Return Visits

A phone web app for keeping track of return visits on a map.

- Map of the territory with your live location and a pin per person
- "Next" list: closest people first, walking minutes, what to share next, a walking route to the 5 closest
- Log and plan visits; add a planned visit to Google Calendar or Apple/Outlook (.ics)
- Data lives only on the phone (IndexedDB). Import a list from Settings; export a backup any time.

No personal data is stored in this repository.

Deploy: bump `CACHE` in `service-worker.js`, push to `main`.
