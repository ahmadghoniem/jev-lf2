# elephant-1 on Colab

elephant-1 (`baselabs/elephant-1`, open weights; Baseten's account page shows elephant-9b as elephant-1) can run
on a Colab GPU paid from the Google AI Pro plan's compute units, as a third provider next to Drex and
Baseten: `DREX_PROVIDER=colab`. It is for comparing the two on recorded asks before Baseten's free
week ends (2026-10-27), and for keeping elephant after it.

## How it runs

- The Colab CLI (`google-colab-cli`, installed with `uv tool install` in WSL Ubuntu-24.04; it is
  Linux-only) opens an L4 session. Its login is a one-time copy-and-paste code (`--auth oauth2`);
  the token is kept in WSL at `~/.config/colab-cli/token.json`.
- `scripts/colab/setup-vm.sh` runs on the VM: elephant-1's own `setup.sh` (OneJev @81ce62f plus
  `serve.patch`, the public repo `OmniJev/OneJev`) on the VM's PyTorch, falling back to torch
  2.8.0+cu128 as in their Docker image; the 18.8 GB weights go to the VM disk (`/content/elephant-1`),
  not Drive. Then OneJev's own server, `qev serve`, on 127.0.0.1:8000.
- `scripts/colab/vm.sh forward` carries an SSH port forward through the CLI's SSH bridge, so the
  server is reached at `http://localhost:8000` and is never public; it has no key. WSL passes the
  port on to Windows. `DREX_BASE_URL` points the client elsewhere if needed.
- The server answers one request at a time; the rest wait in turn.

## Steps (from WSL, in the repo)

    bash scripts/colab/vm.sh start      # then `log` until it prints "serving" (install + download)
    bash scripts/colab/vm.sh forward    # keep open while asking
    bash scripts/colab/vm.sh stop       # always, when done

`colab usage` shows the balance. An L4 costs about 1.5-2.5 compute units an hour.

## Comparing with Baseten

`scratch/colab-vs-baseten.mjs ask <provider> <out.jsonl>` replays the same sample of recorded asks
on one provider and saves each answer; `compare` reports same picks, same answer per question, how
far the action probabilities moved, and reply times. Two Baseten passes give its disagreement with
itself, the floor for the Colab comparison.
