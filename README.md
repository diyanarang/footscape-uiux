# Footscape

Footscape is a React/Vite football community app with a separate Express REST API and a SQLite database. The existing interface and routes remain in place. Accounts, communities, membership roles, and community invitation settings are stored by the backend. Match bookings and live match data remain demo-only frontend features for now.

## Platform Admin

Platform Admin is a separate global role stored on the existing account. Community owner/admin membership does not grant this role. The API checks the role from SQLite for every `/api/platform-admin` request; frontend state only controls whether the navigation link is shown.

To promote an existing account, first create that account through the normal signup flow. Then run this from the project root:

```powershell
cd E:\footscape_uiux\backend
npm run promote-admin -- your.email@example.com
```

The command only promotes a matching account and does not create a user or password. Sign out and back in so the frontend refreshes the account role. Open `/platform-admin` to access the portal. The portal includes platform totals, searchable communities and users, community details and confirmed deletion, plus read-only match oversight. User suspension is not included.

To remove Platform Admin access from an existing account, run:

```powershell
cd E:\footscape_uiux\backend
npm run demote-admin -- existing-account@email.com
```

Demotion changes only the platform-admin flag. It preserves the account and all community roles, and refuses to demote the last Platform Admin. Sign out and back in after changing the role.

## Run the app

Use two terminals from `E:\footscape_uiux`.

**Terminal 1 — API**

```powershell
cd backend
npm install
npm run dev
```

**Terminal 2 — React frontend**

```powershell
cd E:\footscape_uiux
npm install
npm run dev
```

Vite proxies `/api` requests to `http://localhost:4000`. The API can also be started on its own with `npm start --prefix backend`. Set its port and allowed frontend origin in `backend/.env`. `backend/.env.example` lists the available settings. A real `backend/.env` is local-only and excluded from version control.

The database file is `backend/data/footscape.sqlite`. The API creates its tables and applies additive column migrations at startup. `npm run init-db --prefix backend` initializes it explicitly. `GET http://localhost:4000/api/health` returns the health response.

## Main API routes

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Check that the API is running |
| `POST /api/auth/register` | Create an account and start a session |
| `POST /api/auth/login` | Verify credentials and start a session |
| `POST /api/auth/logout` | Revoke the current session |
| `GET /api/auth/me` | Get the authenticated account |
| `PATCH /api/auth/me` | Update player profile fields |
| `GET /api/communities` | Discover public communities and your private communities |
| `POST /api/communities` | Create a community; creator becomes its owner |
| `GET /api/communities/:id-or-slug` | Read a community the user can access |
| `PATCH /api/communities/:id` | Update community settings |
| `DELETE /api/communities/:id` | Delete a community (owner only) |
| `GET /api/communities/:id/members` | List accessible community members |
| `GET /api/communities/:id/membership` | Read the signed-in user's role |
| `POST /api/communities/:id/join` | Join a public community or accept an invite |
| `POST /api/communities/:id/leave` | Leave a community (owners are protected) |
| `PATCH /api/communities/:id/members/:userId/role` | Owner promotes/demotes a member |
| `DELETE /api/communities/:id/members/:userId` | Owner/admin removes an eligible member |
| `GET /api/communities/:id/invitation` | Read invitation details as a manager |
| `PATCH /api/communities/:id/invitation` | Change invite code and settings as a manager |
| `GET /api/communities/invite/:code` | Preview a valid invitation |
| `GET /api/matches` | Discover persistent community matches visible to your account |
| `POST /api/matches` | Publish a community match as a community owner/admin |
| `GET /api/matches/:id` | Read a match and your latest participation request |
| `POST /api/matches/:id/join-requests` | Request a place in an upcoming match |
| `GET /api/matches/:id/join-requests` | Read the player queue as its organiser or community manager |
| `PATCH /api/matches/:id/join-requests/:requestId` | Accept or reject a pending request |
| `DELETE /api/matches/:id/join-requests/:requestId` | Cancel your own pending request |
| `GET /api/matches/my-matches` | List your pending, accepted, and rejected requests |

Protected routes expect `Authorization: Bearer <token>`. Inputs are validated by the API. Error responses use a JSON `error` field and meaningful HTTP status codes.

## How the backend fits together

- **Node.js** runs JavaScript outside the browser. It can listen for requests, read environment settings, and work with the local database.
- **Express** receives HTTP requests and sends responses. The route modules define what each URL does.
- A **REST API** uses URLs to identify resources and HTTP methods to describe the action. `GET` reads, `POST` creates or starts an action, `PATCH` updates selected fields, and `DELETE` removes a resource. For example, `POST /join` creates a membership and `DELETE /members/:userId` removes an eligible member.
- **Middleware** runs between receiving a request and its route. JSON parsing, CORS, token authentication, and shared error handling are middleware here.
- **SQLite** stores tables in one local database file. `users` stores accounts, `communities` stores community details, and `community_memberships` joins the two with a per-community role. Its foreign keys and unique `(community_id, user_id)` key protect those relationships.
- **Authentication** checks who sent a request: the API verifies a signed, expiring token and checks that its session still exists. **Authorization** checks what that user may do. The API reads roles from SQLite on every protected community action; it never trusts a role supplied by React.
- An owner is assigned automatically when creating a community. Only that community's owner can promote/demote members or delete it. An admin can manage the community they belong to and normal members, but cannot change roles or affect owners/other admins. A rejoining member receives the regular `member` role.
- Open communities are discoverable and allow authenticated players to join directly. Private communities are hidden from non-members and require a valid invitation code/link; the server checks invite status, expiry, and use limits. Invite previews do not return member profiles. New and regenerated invite codes use 128 random bits.
- Match creation happens in a community's management area. Each published match stores its organiser, date/time, venue, skill level, capacity, and INR participation fee. Players must belong to the community before requesting a place. Requests remain `pending` until a same-community organiser/admin accepts or rejects them. Only `accepted` requests consume capacity; the backend serializes approvals and refuses an acceptance once full. Rejected and cancelled records are retained.

### What happens when Join Community is clicked

1. React checks the community's role data returned by the API and opens a confirmation dialog.
2. Cancel closes the dialog without making a request.
3. Confirm sends `POST /api/communities/:id/join` with the saved session token.
4. Express authentication identifies the user. The route checks the community, invitation rules, and existing membership.
5. SQLite inserts a unique membership with role `member`. If any check fails, the API sends an error and React keeps the current role.
6. React updates from the successful response and refreshes the community list. Leaving follows the same pattern with `POST /leave`; the owner is blocked by the API.

### What happens when someone requests a match

1. The match detail page displays its fee, venue, organiser, capacity, and the fact that organiser approval is required.
2. The player confirms the request. React sends `POST /api/matches/:id/join-requests` with the session token.
3. Express verifies the account, community membership, match state, duplicate status, and current capacity before inserting a `pending` row.
4. The organiser or an owner/admin from that same community reviews the queue. Accepting runs a database transaction that checks capacity again before changing the status to `accepted`.
5. The player sees the updated status on the match page and in **My Match Requests** under Bookings. Fees are informational only; no payment is processed.

## Existing browser demo data

The app keeps the existing `fs-communities` localStorage value unchanged as a backup. Seeded example communities are not silently copied into the database. When an account signs in, locally created communities whose saved `ownerEmail` matches that account are offered a one-time automatic migration into SQLite. Communities with a duplicate slug are skipped, and the original browser data is retained. Use the same email as the saved owner account to migrate those records. Other demo-only data such as bookings and live match fixtures remains in localStorage.

## Test the API

```powershell
npm test --prefix backend
```

The API test uses a dedicated SQLite file and checks health, registration/login, duplicate emails, unauthenticated protection, community ownership, private invitations, joins/leaves, role changes, cross-community restrictions, owner protection, session revocation, match-request persistence, organizer authorization, private match visibility, retained cancellation/rejection states, and capacity enforcement under concurrent approvals. It does not alter the app's normal database.

The frontend production build can be checked with:

```powershell
npm run build
```

## Current limits

Match participation approval now applies to community matches published from the management area. The older sample fixture listings and legacy live-match timelines remain demo-only; their legacy join control has been replaced with a link to the request-based match listings. Live score tracking, goal/assist stats, venue data, and sample booking history remain demo-only. Fees are never collected. There is no password reset, email verification, ownership transfer, or production deployment configuration yet.
