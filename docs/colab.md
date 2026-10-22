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
- On an L4 (22 GB usable) the server runs with `--head-dtype bfloat16`: the weights take 19.65 GB
  and qev's default fp32 LM head needs 3.8 GB more, which ran out of memory (2026-10-22). The rest
  of the model is unchanged; Baseten's head dtype is not known. `QEV_ARGS` overrides the flags.
  `--quantize fp8` does not fit either: it loads the bf16 weights first and runs out of memory
  while converting them. With so little memory left qev also drops its CUDA graphs and runs eagerly.
- causal-conv1d compiles against the VM's PyTorch (a few minutes, a 207 MB wheel). With Google Drive
  mounted at /content/drive (`colab drivemount`, which asks for a browser consent each session),
  setup-vm.sh keeps the wheel under `MyDrive/colab-cache/elephant-1/<torch>-<python>/` and the next
  session installs it from there.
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

## Result (2026-10-22, L4, bf16 head)

The same 300 asks from 11 runs (`scratch/colab-vs-baseten/`), one at a time:

| | reply ms median / p90 | same pick as the game | same pick as Baseten | action probabilities moved (TVD) |
|---|---|---|---|---|
| Baseten, second pass | 516 / 2297 | 97% | 98% (v the first pass) | 0.015 |
| Colab L4 | 1312 / 1716 | 78% | 78% | 0.153 |

- The Colab answers move in one direction: `wait -> close_distance` is the most common change
  (16), and its probabilities are flatter (mean top probability 0.56 against Baseten's 0.66).
  Averaging over option orders (`?debias=4`) brought back 9 of 40 changed picks and doubled the
  reply time, so it is not the cause. The bf16 head and a different checkpoint behind Baseten's
  `elephant-9b-latest` are both still open; an A100 with the default fp32 head would separate them.
- Network: a rejected empty POST takes about 370 ms to Colab (through the CLI's SSH bridge; the
  VM was in Singapore) and about 170 ms to Baseten, from Alexandria. The server itself answers
  that POST in 2 ms (`x-qev-server-time-ms`).
- Setup to serving took about 20 minutes; the session used about 1 CU of the 2.2 spent that day.

## Result (2026-10-22, A100 40 GB, default fp32 head, CUDA graphs on)

| | reply ms median / p90 | same pick as Baseten | same pick as the L4 | TVD v L4 |
|---|---|---|---|---|
| Colab A100 | 728 / 1010 | 77% | 97% | 0.007 |

- The A100 answers almost exactly as the L4 did, so the bf16 head was not the cause. The gap to
  Baseten comes from what Baseten serves: OneJev @81ce62f with the public elephant-1 weights
  answers differently from `baseten-elephant-9b-latest`.
- About 360 ms of the 728 ms median is the network round trip to Colab; the A100 is steadier than
  Baseten (p90 1010 against 2297) but slower at the median (728 against 516).
- Measured CU rates: A100 5.3/hr, L4 1.54, G4 (RTX PRO 6000 Blackwell, 96 GB) about 8.9, T4 about
  1.07 (15 GB, too small for the 18.8 GB weights). H100 is not on the plan; TPUs cannot run qev.
