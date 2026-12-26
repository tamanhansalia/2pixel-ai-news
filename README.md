# 2Pixel AI News

Posts AI news to the 2PixelSpace Discord `#🆕┃updates` channel, straight from the source (no AI summaries).

- **AI lab news / model launches:** OpenAI, Anthropic, Google DeepMind, Google AI, Mistral, Hugging Face
- **AI agent releases:** Claude Code, OpenAI Codex, Gemini CLI, Cursor, GitHub Copilot (pre-releases skipped)
- **Terms & policy changes:** OpenAI, Anthropic and Google policy pages (posts the changed text)
- **AI news:** The Verge AI, TLDR AI, Ben's Bites

Runs every 15 minutes on GitHub Actions. `state.json` remembers what was already posted.
The first run only records existing items, so the channel isn't flooded.

## Settings (repo → Settings → Secrets and variables → Actions)
- Secret `DISCORD_WEBHOOK_URL`: webhook of `#🆕┃updates`
- Variable `DISCORD_ROLE_ID`: the `AI News` role to ping (one ping per run)
- Variable `DISCORD_AVATAR_URL` (optional): overrides the default `2PixelSpace` bot icon (`https://www.2pixelspace.com/social-avatar.png`)

## Add or remove a source
Edit `sources.mjs`. Test locally:

```sh
DRY_RUN=1 STATE_FILE=/tmp/state.json node bot.mjs   # first run seeds
DRY_RUN=1 STATE_FILE=/tmp/state.json node bot.mjs   # later runs print new posts
```
