# Browser test calls (Lead Specialist)

**Why.** Tuning Alex (the inbound agent, on Retell) meant editing the live agent, dialing its number, and repeating. The owner wants everyone on the team to try a voice and a prompt in the browser, and to keep every attempt (recording, transcript, notes) in one place.

**What.** A "Test calls" page under Inbound calls, for everyone signed in:

- Voice: the live agent's voice, or one of the 31 Voice picker voices (the person's starred ones first).
- Prompt: starts as the live agent's prompt; edits apply to that call only.
- Start / End / Mute. The call runs through the browser's microphone.
- Each call is saved with who ran it, the voice, the exact prompt, the recording, the transcript and the caller's notes. A person sees their own; admins can see everyone's.

**Not in scope.** Changing the live agent or its number; live transcript during the call (Retell's stream would need the key in the browser); scoring calls.

## Approaches

1. **Retell web call (chosen).** The test runs on the same platform real callers reach, so the result matches. Retell allows a per-call voice and returns the recording and transcript.
2. **The app's own engine (OpenAI Realtime through Twilio "Talk in browser").** Already in the repo, but it is not what answers the inbound number, has no per-call voice, and records nothing. A test there would not predict the real agent.

## How

- `RETELL_API_KEY` and `RETELL_AGENT_ID` on outreach-api. Without them the page says calls are not set up.
- The key never reaches the browser. Retell's browser library is given a `fetch` that sends its one create-call request to `POST /api/test-calls/:id/web-call`; the server builds the real request from the saved row and ignores the browser's body.
- Retell cannot override a prompt per call. An edited prompt is saved as a new Retell LLM (a copy of the live one with only `general_prompt` changed), remembered by hash in `outreach_retell_llms`, and the call's `agent_override.agent.response_engine` points at it.
- A chosen voice is imported from ElevenLabs' library into Retell the first time (`search-community-voice` → `add-community-voice`) and remembered in `outreach_retell_voices`.
- Results are fetched from Retell (`get-call`) when the call is read; the page polls a just-ended call until its recording arrives. No webhook.
- Only our own call id goes to Retell as metadata; nothing about the person.

## Calls made without asking the owner

- Notes are the caller's own; an admin reads them but does not edit them.
- Lists show the 50 most recent calls.
- A person can start at most 12 calls a minute.
- Leaving the page mid-call hangs up.

## 2026-12-09: laid out like Retell's agent page, with a live transcript

The owner asked for the page to be structured like Retell's own agent page, with the transcript showing while the
person talks.

- Two columns: the voice picker and a large prompt editor on the left; a "Test call" panel on the right with
  Run test, the live transcript, Mute and End call. Saved calls stay below.
- Live transcript: a browser call made with `createWebCall()` carries sound only (the SDK README says so; the first
  real call confirmed it). The words come from Retell's monitor WebSocket, which carries the API key, so the server
  listens to it per running call (`retell/live-transcript.ts`) and the page asks `GET /api/test-calls/:id/live`
  about once a second. The key never reaches the browser.
- Left out on purpose: Retell's settings column and its chat test. No cost wording anywhere.
- Considered: a three-column copy of Retell's page including settings (team members only change voice and prompt,
  and those settings stay in Retell), and keeping the single column with a transcript under the buttons (does not
  match what was asked for).

## 2026-12-09: the whole app restyled after Retell's dashboard (step 1 and 2 of 3)

The owner asked for every page to follow the structure of Retell's dashboard, and for voices to be chosen by ear.

- Frame: grey canvas shared by the sidebar, one white page panel filling the rest. Pages are laid out up to 1120px
  from the left unless their root has `data-page="wide"`. Nav groups: Build, Outbound, Workspace; the workspace
  block sits under the wordmark. Light tokens moved to cool greys; the lime mark and the name stay ours.
- Shared parts: `ui/dialog.tsx` (centred dialog and right-edge side panel), the existing `ui/table.tsx`.
- Test calls: `VoiceDialog` (search, All/Starred, a play button per voice, applied on "Use this voice");
  saved calls as a table whose rows open a side panel with the recording, notes, transcript and prompt.
- Step 3 (not done): move Campaigns, Needs review, Preview a call, Agent prompts, Team, Settings and the
  Dashboard onto the same parts.
- Considered: one big change for all pages (more that can break in a single push), and restyling Test calls
  alone (leaves the app in two styles).

## 2026-12-09: saved setups, versions and ratings

- A **setup** is a prompt and a voice kept under a name, private to its owner (`outreach_test_setups`, migration 0066). The setup row is the working copy: the page sends what is typed about 0.7 s after the typing stops (`PATCH /api/test-setups/:id`), and again when the tab is closed.
- **Save version** keeps a numbered copy (`outreach_test_setup_versions`). **Use this version** copies an old one back into the working copy; nothing is ever removed from the history. `matches` on a setup is the saved version the working copy equals word for word (null = unsaved changes).
- A test call records `setup_id` and `setup_version` (null = it ran on unsaved changes). With no setup chosen the page works as before: the box holds the live agent's prompt and nothing typed is kept.
- A call can be rated good, meh or bad by its caller (`outreach_test_calls.rating`), and the list filters by rating and by setup over the calls already listed.
- A save that fails is kept and sent with the next one; "Save version" and "Use this version" refuse to run while typing has not reached the server, so a version never holds text other than what the editor shows.
- Not done: sharing a setup with someone else, comparing two versions side by side, filtering beyond the 50 most recent calls.
