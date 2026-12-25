# Landing page examples

Example output for the four situations on the landing page, for the prototype to use. This branch is throwaway and is not meant to be merged.

- `manifest.json`: prompt, sentiments, hero picture, AI memes, library memes and alt text for each situation. Paths are relative to this folder.
- `ai/`: the chosen AI memes, as returned by `/process`.
- `hero/`: uncaptioned templates from the app.
- `runs/`: every event from each `/process` run. `t` is seconds since the request.

**Library memes are placeholders.** The meme library database was empty, so the runs returned none. Show them as clearly marked placeholders, never as real output.

The sentiments for "My code works and I don't know why." are cleaned up: the model returned some commentary along with them. The raw reply is in `runs/works-dont-know-why.json`.
