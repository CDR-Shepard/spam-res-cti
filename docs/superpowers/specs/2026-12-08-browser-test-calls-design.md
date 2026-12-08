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
