#!/usr/bin/env bash
# elephant-1 on a Colab GPU, driven from WSL (the Colab CLI is Linux-only).
#   bash scripts/colab/vm.sh start     new session, upload setup-vm.sh, run it on the VM
#                                      (COLAB_DRIVE=1 mounts Drive first; it asks for a browser consent)
#   bash scripts/colab/vm.sh log [n]   last n lines of the VM's setup, download and server logs
#   bash scripts/colab/vm.sh wait      until setup-vm.sh has ended (serving or failed), then the log
#   bash scripts/colab/vm.sh run <file> run a local shell script on the VM
#   bash scripts/colab/vm.sh forward   localhost:8000 here -> the VM's qev serve (keep it open)
#   bash scripts/colab/vm.sh stop      release the VM; compute units stop with it
# COLAB_SESSION (default elephant) and COLAB_GPU (default L4) pick the session. GPUs: T4, L4, G4, A100, H100. docs/colab.md.
set -e
S=${COLAB_SESSION:-elephant}; GPU=${COLAB_GPU:-L4}
HERE=$(cd "$(dirname "$0")" && pwd)
SSH=(ssh -o "ProxyCommand=colab ssh --proxy-mode -s $S" -o StrictHostKeyChecking=no
  -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ServerAliveInterval=30 root@colab-runtime)
case $1 in
  start)
    colab new -s "$S" --gpu "$GPU"
    if [ "$COLAB_DRIVE" = 1 ]; then colab drivemount -s "$S" || echo "Drive not mounted"; fi
    colab upload -s "$S" "$HERE/setup-vm.sh" /content/setup-vm.sh
    "${SSH[@]}" 'nohup bash /content/setup-vm.sh > /content/setup.log 2>&1 &' ;;
  log) "${SSH[@]}" "cd /content && tail -n ${2:-20} setup.log download.log qev.log 2>/dev/null" ;;
  run) "${SSH[@]}" bash -s < "$2" ;;
  wait) "${SSH[@]}" 'while pgrep -f "[s]etup-vm.sh" >/dev/null; do sleep 15; done
         cd /content && grep -v "━━" setup.log | tail -n 25; tail -n 15 qev.log 2>/dev/null' ;;
  forward) exec "${SSH[@]}" -N -L 8000:127.0.0.1:8000 ;;
  stop) colab stop -s "$S" ;;
  *) sed -n 2,10p "$0"; exit 1 ;;
esac
