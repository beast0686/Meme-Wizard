# Meme Wizard redesign: interactive prototype

**Throwaway.** It answers one question: do the decisions on the map
[Frontend Design: Meme Wizard Creative Studio](https://github.com/beast0686/Meme-Wizard/issues/1) work together on a real page?
Do not merge this branch. Rebuild from it.

    python3 prototype/serve.py          # http://localhost:8000/
    python3 prototype/serve.py --lan    # also reachable from a phone on the same network

Python 3.9 or later, nothing to install, no internet needed. It never calls Gemini, Imgflip or MongoDB.

## The yellow bar

It is not part of the design. It chooses what the **next** run does: normal, 30 library memes, very slow, empty library,
no AI memes, nothing at all, server error, dropped connection, broken memes. It also sets the speed, makes copying fail,
and shows which events have arrived.

- AI memes are the four recorded runs. A prompt you type yourself plays back the "My code works" memes.
- Library memes are placeholders, because the library database is empty.

## Where things are

| Path | Becomes |
|---|---|
| `templates/landing.html`, `templates/index.html` | the same files in the app |
| `static/style.css` | tokens first, then both pages |
| `static/caption.js` | fits and stretches the prompt caption |
| `static/field.js` | the prompt field, shared by both pages |
| `static/landing.js`, `static/workspace.js` | one per page |
| `static/fonts/` | Anybody and Schibsted Grotesk, SIL Open Font License |
| `static/prototype/`, `serve.py` | nothing. Delete, with the lines marked PROTOTYPE ONLY in the templates |

The page scripts use a plain `EventSource('/process?prompt=...')`, as they would against `app.py`.
