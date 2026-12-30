# Reading a trip without a connection

Open the trip on a trusted device while connected. Wait for the saved time, then visit Activities to warm the card images. The production build caches the versioned shell, recent trip overviews and viewed local images. Map tiles, external integrations, downloads and documents are outside this cache. Private browsing and storage pressure can evict data. A cold device still needs the server.

Localhost and 127.0.0.1 work on the host. A phone needs a reachable HTTPS origin with a certificate the phone trusts. A laptop's localhost address does not point to the laptop from a phone. Do not expose the no-login instance publicly.

A saved overview contains trip data including confirmations. Use a private browser profile. Cache keys include the origin, database instance and user. Signing out, changing identity or receiving an authentication rejection clears private caches. When using no-login mode, clear the site's storage in the browser to remove the offline copy. Offline mode does not queue writes. Reconnect to refresh the overview and make changes.

To check a build, use an isolated copy on a separate origin. Open a trip and a photo card. Stop the test server, reload the itinerary, check the offline banner, change month, then open a saved activity. Check that edits are disabled. Restart the server and verify the overview refreshes. After a deployment reload the tab online before leaving.
