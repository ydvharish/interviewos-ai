# Google sign-in

Google sign-in is optional. Create a Google Cloud OAuth web application and register the exact externally visible callback URL ending in `/api/auth/google/callback`. Configure the consent screen and any test users required by your Google project.

| Server environment variable | Value |
|---|---|
| APP_ORIGIN | The origin the user opens, such as https://interview.example.org or http://localhost:8000 |
| GOOGLE_CLIENT_ID | Web application client ID |
| GOOGLE_CLIENT_SECRET | Web application secret, supplied through the server environment |

Visit `/api/auth/google` on the configured origin. The service issues a ten-minute single-use state, pairs it with an HttpOnly cookie and adds a PKCE S256 challenge. It exchanges the returned code server-side, obtains verified Google user information and creates a local HttpOnly session. Google subject IDs identify returning users. A previously registered password account with the same email must use its existing login method. Access and refresh tokens from Google are not persisted.

Local registration is enabled for loopback origins. Its email value is a local account identifier. It sends no verification or password-reset emails. Non-loopback APP_ORIGIN disables public email/password registration. An operator can enable distinct usernames without email by setting INTERVIEWOS_PUBLIC_USERNAMES=1 on an HTTPS origin. Username accounts cannot acquire a Google identity by choosing a matching display name. Existing local users can sign in and change their password using their current password. Keep a backup of the local data directory before changing deployment settings.

The test suite validates state handling and local account creation using synthetic provider responses. A real Google project and consent flow are required to verify live Google login.

[Google web server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server) · [Google OpenID Connect reference](https://developers.google.com/identity/openid-connect/reference)
